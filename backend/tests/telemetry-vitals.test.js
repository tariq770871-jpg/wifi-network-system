const request = require('supertest');
const { app } = require('../src/app');
const { query } = require('../src/shared/db');
const { createAuthenticatedUser } = require('./helpers/auth');

/**
 * قياسات أداء الواجهة (Web Vitals):
 * POST /api/telemetry/vitals — استقبال من أي مستخدم مسجل (upsert بنفس metric_id)
 * GET  /api/telemetry/vitals — تجميع للمشرف فقط
 */
describe('Web Vitals telemetry', () => {
    test('records a vital, upserts same metric_id, and admin summary aggregates it (excluded from audit log)', async () => {
        const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'vit' });
        const tech = await createAuthenticatedUser({ role: 'technician', prefix: 'vit' });
        const stamp = Date.now();
        const lcpId = `vit-test-${stamp}-lcp`;
        const clsId = `vit-test-${stamp}-cls`;

        try {
            const first = await request(app)
                .post('/api/telemetry/vitals')
                .set('Authorization', `Bearer ${tech.token}`)
                .send({ name: 'LCP', value: 2400, id: lcpId, page: '/devices', ts: Date.now() });
            expect(first.status).toBe(202);
            const rowId = first.body.data.id;
            expect(typeof rowId).toBe('number');

            // نفس المقياس يُبلَّغ مجدداً بقيمة أدق — يجب تحديث الصف لا إنشاء صف ثانٍ
            const second = await request(app)
                .post('/api/telemetry/vitals')
                .set('Authorization', `Bearer ${tech.token}`)
                .send({ name: 'LCP', value: 2600, id: lcpId, page: '/devices', ts: Date.now() });
            expect(second.status).toBe(202);
            expect(second.body.data.id).toBe(rowId);

            const cls = await request(app)
                .post('/api/telemetry/vitals')
                .set('Authorization', `Bearer ${tech.token}`)
                .send({ name: 'CLS', value: 50, id: clsId, page: '/devices', ts: Date.now() });
            expect(cls.status).toBe(202);

            const rows = await query(
                'SELECT metric_name, value, user_id, page FROM web_vitals WHERE metric_id = $1',
                [lcpId]
            );
            expect(rows.rows).toHaveLength(1);
            expect(rows.rows[0].value).toBe(2600);
            expect(rows.rows[0].user_id).toBe(tech.id);
            expect(rows.rows[0].page).toBe('/devices');

            // الاستثناء من سجل التدقيق: لا صف تدقيق لمسار القياسات
            await new Promise((r) => setTimeout(r, 400));
            const auditRows = await query(
                `SELECT COUNT(*)::int AS n FROM audit_logs WHERE user_id = $1 AND path = '/api/telemetry/vitals'`,
                [tech.id]
            );
            expect(auditRows.rows[0].n).toBe(0);

            // تجميع المشرف
            const res = await request(app)
                .get('/api/telemetry/vitals?days=7&name=LCP')
                .set('Authorization', `Bearer ${admin.token}`);
            expect(res.status).toBe(200);
            const data = res.body.data;
            expect(data.totals.total).toBeGreaterThanOrEqual(1);
            expect(data.totals.users).toBeGreaterThanOrEqual(1);

            const lcp = data.summary.find((s) => s.metric_name === 'LCP');
            expect(lcp.count).toBeGreaterThanOrEqual(1);
            expect(lcp.p95).toBe(2600);

            expect(data.byPage.some((r) => r.page === '/devices' && r.metric_name === 'LCP')).toBe(true);
            expect(data.recent.some((r) => r.metric_id === lcpId && r.username === tech.username)).toBe(true);
        } finally {
            await query('DELETE FROM web_vitals WHERE metric_id LIKE $1', [`vit-test-${stamp}-%`]).catch(() => {});
        }
    }, 30000);

    test('rejects unauthenticated, invalid payloads, and non-admin summary access', async () => {
        const tech = await createAuthenticatedUser({ role: 'technician', prefix: 'vit' });
        const stamp = Date.now();
        const payload = { name: 'LCP', value: 1000, id: `vit-bad-${stamp}`, page: '/devices', ts: Date.now() };

        const anon = await request(app).post('/api/telemetry/vitals').send(payload);
        expect(anon.status).toBe(401);

        const badName = await request(app)
            .post('/api/telemetry/vitals')
            .set('Authorization', `Bearer ${tech.token}`)
            .send({ ...payload, name: 'FOO' });
        expect(badName.status).toBe(400);

        const badValue = await request(app)
            .post('/api/telemetry/vitals')
            .set('Authorization', `Bearer ${tech.token}`)
            .send({ ...payload, value: -5 });
        expect(badValue.status).toBe(400);

        const badPage = await request(app)
            .post('/api/telemetry/vitals')
            .set('Authorization', `Bearer ${tech.token}`)
            .send({ ...payload, page: 'https://evil.example/x' });
        expect(badPage.status).toBe(400);

        const forbidden = await request(app)
            .get('/api/telemetry/vitals?days=7')
            .set('Authorization', `Bearer ${tech.token}`);
        expect(forbidden.status).toBe(403);

        const rows = await query('SELECT COUNT(*)::int AS n FROM web_vitals WHERE metric_id = $1', [payload.id]);
        expect(rows.rows[0].n).toBe(0);
    }, 30000);
});
