const request = require('supertest');
const { app } = require('../src/app');
const { query } = require('../src/shared/db');
const { createAuthenticatedUser } = require('./helpers/auth');
const { computeAuditDiff } = require('../src/shared/middleware/audit-log');

/**
 * المرحلة 7 (بند 50) — فروق قبل/بعد في سجل التدقيق
 * - حقول آمنة مدرجة فقط (لا أسرار/صور/كلمات مرور في التفاصيل أبداً)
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

describe('Audit before/after diffs', () => {
    describe('computeAuditDiff (unit)', () => {
        test('reports only changed whitelisted fields; equal-after-normalize not changed', () => {
            const before = { status: 'online', name: 'old', site_id: 5, is_home_device: true };
            const submitted = { status: 'offline', site_id: '5', password: 'x', device_photo_data: 'data:image/png;base64,AAA' };
            const { after, changed } = computeAuditDiff(before, submitted, ['status', 'name', 'site_id', 'is_home_device']);
            expect(Object.keys(changed)).toEqual(['status']);
            expect(changed.status).toEqual({ before: 'online', after: 'offline' });
            expect(after).toEqual({ status: 'offline', site_id: '5' });
        });

        test('no before row -> nothing changed (create path fills after)', () => {
            const { after, changed } = computeAuditDiff(null, { name: 'new', evil: 'x' }, ['name']);
            expect(changed).toEqual({});
            expect(after).toEqual({ name: 'new' });
        });
    });

    describe('integration', () => {
        test('device update records status before->after', async () => {
            const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'diffdev' });
            const inserted = await query(
                `INSERT INTO devices (name, status) VALUES ($1, 'online') RETURNING id`,
                [`diff-dev-${Date.now()}`]
            );
            const deviceId = inserted.rows[0].id;
            try {
                const res = await request(app)
                    .put(`/api/devices/${deviceId}`)
                    .set('Authorization', `Bearer ${admin.token}`)
                    .send({ status: 'offline' });
                expect(res.status).toBe(200);

                const row = await waitForAudit('action = $1 AND entity_id = $2', ['device.update', String(deviceId)]);
                expect(row).not.toBeNull();
                expect(row.details.changed).toContain('status');
                expect(row.details.before.status).toBe('online');
                expect(row.details.after.status).toBe('offline');
            } finally {
                await query('DELETE FROM devices WHERE id = $1', [deviceId]).catch(() => {});
            }
        }, 20000);

        test('site update records location before->after', async () => {
            const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'diffsite' });
            const created = await request(app)
                .post('/api/sites')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ name: `diff-site-${Date.now()}`, location: 'loc-before' });
            expect(created.status).toBe(201);
            const siteId = created.body.data.id;
            try {
                const res = await request(app)
                    .put(`/api/sites/${siteId}`)
                    .set('Authorization', `Bearer ${admin.token}`)
                    .send({ location: 'loc-after' });
                expect(res.status).toBe(200);

                const row = await waitForAudit('action = $1 AND entity_id = $2', ['site.update', String(siteId)]);
                expect(row).not.toBeNull();
                expect(row.details.before.location).toBe('loc-before');
                expect(row.details.after.location).toBe('loc-after');
            } finally {
                await query('DELETE FROM sites WHERE id = $1', [siteId]).catch(() => {});
            }
        }, 20000);

        test('password change never leaks secrets into audit details', async () => {
            const user = await createAuthenticatedUser({ role: 'technician', prefix: 'diffpw' });
            const res = await request(app)
                .put('/api/auth/password')
                .set('Authorization', `Bearer ${user.token}`)
                .send({ current_password: 'secret123', new_password: 'secret999x' });
            expect(res.status).toBe(200);

            const row = await waitForAudit('action = $1 AND username = $2', ['auth.change_password', user.username]);
            expect(row).not.toBeNull();
            const serialized = JSON.stringify(row.details || {});
            expect(serialized).not.toContain('secret999x');
            expect(serialized).not.toContain('secret123');
        }, 20000);
    });
});
