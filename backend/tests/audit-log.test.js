const request = require('supertest');
const express = require('express');
const { app } = require('../src/app');
const { query } = require('../src/shared/db');
const { createAuthenticatedUser } = require('./helpers/auth');
const { deriveAuditTarget } = require('../src/shared/middleware/audit-log');
const { createLoginLimiter } = require('../src/shared/middleware/login-rate-limit');

/**
 * سجل التدقيق الكامل + الجلسة 72 ساعة
 * - كل عملية معدِّلة موثقة (من/متى/IP/الحالة) + الدخول نجاحاً وفشلاً وحظر المعدل
 * - GET /api/audit-logs للمدير فقط
 */
async function waitForAudit(where, params, timeoutMs = 5000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        const result = await query(
            `SELECT * FROM audit_logs WHERE ${where} ORDER BY id DESC LIMIT 1`,
            params
        );
        if (result.rows[0]) return result.rows[0];
        await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return null;
}

describe('Audit Log', () => {
    describe('deriveAuditTarget', () => {
        test('derives entity/action from method + path', () => {
            expect(deriveAuditTarget('POST', '/api/devices'))
                .toMatchObject({ action: 'device.create', entity_type: 'device', entity_id: null });
            expect(deriveAuditTarget('PUT', '/api/devices/12'))
                .toMatchObject({ action: 'device.update', entity_type: 'device', entity_id: '12' });
            expect(deriveAuditTarget('POST', '/api/devices/12/restore'))
                .toMatchObject({ action: 'device.restore', entity_id: '12' });
            expect(deriveAuditTarget('DELETE', '/api/devices/12/permanent'))
                .toMatchObject({ action: 'device.permanent_delete', entity_id: '12' });
            expect(deriveAuditTarget('PUT', '/api/devices/bulk-route'))
                .toMatchObject({ action: 'device.bulk_route', entity_id: null });
            expect(deriveAuditTarget('PUT', '/api/users/me/map-layer'))
                .toMatchObject({ action: 'user.update_map_layer', self: true });
            expect(deriveAuditTarget('PUT', '/api/auth/password'))
                .toMatchObject({ action: 'auth.change_password', entity_type: 'auth' });
            expect(deriveAuditTarget('POST', '/api/users'))
                .toMatchObject({ action: 'user.create', entity_type: 'user' });
        });
    });

    describe('GET /api/audit-logs — admin only', () => {
        test('401 without auth, 403 for technician, 200 for admin', async () => {
            const tech = await createAuthenticatedUser({ role: 'technician', prefix: 'aud403' });
            const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'aud200' });

            expect((await request(app).get('/api/audit-logs')).status).toBe(401);

            const forbidden = await request(app)
                .get('/api/audit-logs')
                .set('Authorization', `Bearer ${tech.token}`);
            expect(forbidden.status).toBe(403);

            const ok = await request(app)
                .get('/api/audit-logs?limit=2')
                .set('Authorization', `Bearer ${admin.token}`);
            expect(ok.status).toBe(200);
            expect(Array.isArray(ok.body.data.items)).toBe(true);
            expect(ok.body.data.items.length).toBeLessThanOrEqual(2);
            expect(typeof ok.body.data.total).toBe('number');
            expect(ok.body.data.total_pages).toBeGreaterThanOrEqual(1);
        });

        test('admin can fetch one entry by id and gets 404 for missing', async () => {
            const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'audid' });
            const entry = await waitForAudit('action = $1 AND username = $2', ['auth.login', admin.username]);
            expect(entry).not.toBeNull();

            const res = await request(app)
                .get(`/api/audit-logs/${entry.id}`)
                .set('Authorization', `Bearer ${admin.token}`);
            expect(res.status).toBe(200);
            expect(res.body.data.action).toBe('auth.login');

            const missing = await request(app)
                .get('/api/audit-logs/999999999')
                .set('Authorization', `Bearer ${admin.token}`);
            expect(missing.status).toBe(404);
        });

        test('filters by search + action return only matching entries', async () => {
            const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'audflt' });
            const res = await request(app)
                .get(`/api/audit-logs?search=${encodeURIComponent(admin.username)}&action=auth.login`)
                .set('Authorization', `Bearer ${admin.token}`);
            expect(res.status).toBe(200);
            expect(res.body.data.items.length).toBeGreaterThanOrEqual(1);
            for (const item of res.body.data.items) {
                expect(item.username).toBe(admin.username);
                expect(item.action).toBe('auth.login');
            }
        });
    });

    describe('capture', () => {
        test('successful login is audited with user snapshot', async () => {
            const user = await createAuthenticatedUser({ role: 'technician', prefix: 'audok' });
            const row = await waitForAudit('action = $1 AND username = $2', ['auth.login', user.username]);
            expect(row).not.toBeNull();
            expect(row.user_id).toBe(user.id);
            expect(row.role).toBe('technician');
            expect(row.method).toBe('POST');
            expect(row.status_code).toBe(200);
        });

        test('failed login is audited without the password', async () => {
            const username = `audfail_${Date.now()}`;
            const res = await request(app)
                .post('/api/auth/login')
                .send({ username, password: 'wrongpass123' });
            expect(res.status).toBe(401);

            const row = await waitForAudit('action = $1 AND username = $2', ['auth.login_failed', username]);
            expect(row).not.toBeNull();
            expect(row.user_id).toBeNull();
            expect(row.status_code).toBe(401);
            expect(JSON.stringify(row.details || {})).not.toContain('wrongpass123');
        });

        test('authenticated mutation (map-layer) is audited generically', async () => {
            const user = await createAuthenticatedUser({ role: 'technician', prefix: 'audmut' });
            const res = await request(app)
                .put('/api/users/me/map-layer')
                .set('Authorization', `Bearer ${user.token}`)
                .send({ map_layer: 'street' });
            expect(res.status).toBe(200);

            const row = await waitForAudit('action = $1 AND username = $2', ['user.update_map_layer', user.username]);
            expect(row).not.toBeNull();
            expect(row.entity_type).toBe('user');
            expect(row.method).toBe('PUT');
            expect(row.status_code).toBe(200);
            expect(row.path).toContain('/api/users/me/map-layer');
            // لا جسم طلب في السجل (كان سيحمل بيانات المستخدم)
            expect(JSON.stringify(row.details || {})).not.toContain('street');
        }, 15000);

        test('forbidden mutation (403) is audited too', async () => {
            const user = await createAuthenticatedUser({ role: 'technician', prefix: 'aud403m' });
            const res = await request(app)
                .post('/api/users')
                .set('Authorization', `Bearer ${user.token}`)
                .send({ username: `audnew_${Date.now()}`, password: 'secret123', full_name: 'Nope' });
            expect(res.status).toBe(403);

            const row = await waitForAudit('action = $1 AND username = $2', ['user.create', user.username]);
            expect(row).not.toBeNull();
            expect(row.status_code).toBe(403);
        }, 15000);

        test('rate-limited login attempts are audited (429)', async () => {
            const isolated = express();
            isolated.use(express.json());
            isolated.post('/api/auth/login', createLoginLimiter({ max: 1 }), (req, res) => {
                res.status(401).json({ success: false });
            });

            const username = `aud429_${Date.now()}`;
            const attempt = () => request(isolated)
                .post('/api/auth/login')
                .send({ username, password: 'wrong' });

            expect((await attempt()).status).toBe(401);
            expect((await attempt()).status).toBe(429);

            const row = await waitForAudit('action = $1 AND username = $2', ['auth.login_rate_limited', username]);
            expect(row).not.toBeNull();
            expect(row.status_code).toBe(429);
        });
    });
});
