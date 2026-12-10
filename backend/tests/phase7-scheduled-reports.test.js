const request = require('supertest');
const { app } = require('../src/app');
const { query } = require('../src/shared/db');
const { createAuthenticatedUser } = require('./helpers/auth');
const scheduledReports = require('../src/modules/reports/scheduled-reports.service');

/**
 * المرحلة 7 (بند 54) — تقارير مجدولة حقيقية server-side:
 * إنشاء/تشغيل/نتيجة محفوظة/استحقاق عبر runDueScheduledReports/تخطي المعطّل.
 */
describe('Scheduled reports (server-side)', () => {
    test('create -> run now -> stored result -> due runner -> disabled skipped -> delete', async () => {
        const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'sched' });
        const stamp = Date.now();
        let reportId = null;
        try {
            const created = await request(app)
                .post('/api/reports/scheduled')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ name: `sched-${stamp}`, sections: ['devices', 'sites'], interval_hours: 24, enabled: true });
            expect(created.status).toBe(201);
            reportId = created.body.data.id;
            expect(reportId).toBeTruthy();
            expect(created.body.data.has_result).toBe(false);
            expect(new Date(created.body.data.next_run_at).getTime()).toBeGreaterThan(Date.now());

            const listed = await request(app).get('/api/reports/scheduled').set('Authorization', `Bearer ${admin.token}`);
            expect(listed.status).toBe(200);
            expect((listed.body.data || []).some((r) => r.id === reportId)).toBe(true);

            const run = await request(app)
                .post(`/api/reports/scheduled/${reportId}/run`)
                .set('Authorization', `Bearer ${admin.token}`)
                .send({});
            expect(run.status).toBe(200);
            expect(run.body.data.ok).toBe(true);

            const result = await request(app)
                .get(`/api/reports/scheduled/${reportId}/result`)
                .set('Authorization', `Bearer ${admin.token}`);
            expect(result.status).toBe(200);
            expect(result.body.data.result.generated_at).toBeTruthy();
            expect(result.body.data.result.sections.devices).toBeTruthy();
            expect(result.body.data.result.sections.sites).toBeTruthy();

            // جعل المستحق الآن ثم تشغيل المجدول الداخلي
            await query(
                `UPDATE scheduled_reports SET next_run_at = NOW() - INTERVAL '1 minute', last_run_at = NULL, last_result = NULL WHERE id = $1`,
                [reportId]
            );
            const due = await scheduledReports.runDueScheduledReports();
            expect(due.ran).toBeGreaterThanOrEqual(1);

            const row = await query('SELECT last_status, next_run_at, last_result FROM scheduled_reports WHERE id = $1', [reportId]);
            expect(row.rows[0].last_status).toBe('success');
            expect(row.rows[0].last_result).toBeTruthy();
            expect(new Date(row.rows[0].next_run_at).getTime()).toBeGreaterThan(Date.now());

            // المعطّل يتخطّاه المجدول حتى لو حان موعده
            await query(
                `UPDATE scheduled_reports SET enabled = false, next_run_at = NOW() - INTERVAL '1 minute', last_run_at = NULL WHERE id = $1`,
                [reportId]
            );
            await scheduledReports.runDueScheduledReports();
            const skipped = await query('SELECT last_run_at FROM scheduled_reports WHERE id = $1', [reportId]);
            expect(skipped.rows[0].last_run_at).toBeNull();
        } finally {
            if (reportId) {
                await request(app)
                    .delete(`/api/reports/scheduled/${reportId}`)
                    .set('Authorization', `Bearer ${admin.token}`)
                    .catch(() => {});
                await query('DELETE FROM scheduled_reports WHERE id = $1', [reportId]).catch(() => {});
            }
        }
    }, 30000);

    test('validation: empty sections 400, bad interval 400, technician 403, unauthenticated 401', async () => {
        const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'schedv' });
        const tech = await createAuthenticatedUser({ role: 'technician', prefix: 'schedv' });

        expect((await request(app).get('/api/reports/scheduled')).status).toBe(401);

        const emptySections = await request(app)
            .post('/api/reports/scheduled')
            .set('Authorization', `Bearer ${admin.token}`)
            .send({ name: 'bad-sections', sections: [] });
        expect(emptySections.status).toBe(400);

        const badInterval = await request(app)
            .post('/api/reports/scheduled')
            .set('Authorization', `Bearer ${admin.token}`)
            .send({ name: 'bad-interval', sections: ['devices'], interval_hours: 0 });
        expect(badInterval.status).toBe(400);

        const forbidden = await request(app)
            .post('/api/reports/scheduled')
            .set('Authorization', `Bearer ${tech.token}`)
            .send({ name: 'tech-report', sections: ['devices'] });
        expect(forbidden.status).toBe(403);
    }, 30000);
});
