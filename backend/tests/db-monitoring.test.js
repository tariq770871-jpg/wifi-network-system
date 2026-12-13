const request = require('supertest');
const { app } = require('../src/app');
const { query, pool } = require('../src/shared/db');
const { analyzeTables } = require('../src/shared/db/analyze');
const { ensurePgStatStatements } = require('../src/shared/db/migrate');
const { _jobs } = require('../src/shared/services/scheduler.service');
const { createAuthenticatedUser } = require('./helpers/auth');

/**
 * مراقبة قاعدة البيانات (البند 4):
 * - صحة النظام تتضمن database دائماً (حتى لو pg_stat_statements غير متاح)
 * - analyzeTables تعمل على جداول القائمة البيضاء فقط ولا ترمي أبداً
 * - مهمة التحليل اليومية تعمل مرة واحدة يومياً (dedupe)
 */
describe('DB monitoring (pg_stat_statements state + VACUUM ANALYZE)', () => {
    test('system health always includes database state; technician forbidden', async () => {
        const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'dbmon' });
        const tech = await createAuthenticatedUser({ role: 'technician', prefix: 'dbmon' });

        const res = await request(app)
            .get('/api/system/health')
            .set('Authorization', `Bearer ${admin.token}`);
        expect(res.status).toBe(200);
        const db = res.body.data.database;
        expect(db).toBeTruthy();
        expect(typeof db.sizeBytes).toBe('number');
        expect(db.sizeBytes).toBeGreaterThan(0);
        expect(typeof db.pgStatStatements.available).toBe('boolean');
        expect(Array.isArray(db.slowQueries)).toBe(true);
        expect(Array.isArray(db.tables)).toBe(true);
        expect(db.tables.some((t) => t.table === 'devices')).toBe(true);
        if (!db.pgStatStatements.available) {
            // غياب التحميل المسبق ≠ خطأ: الحالة تُبلَّغ ولا يفشل الطلب
            expect(typeof db.pgStatStatements.error).toBe('string');
        }

        const forbidden = await request(app)
            .get('/api/system/health')
            .set('Authorization', `Bearer ${tech.token}`);
        expect(forbidden.status).toBe(403);
    }, 30000);

    test('analyzeTables runs on whitelisted tables and rejects everything else without throwing', async () => {
        const ok = await analyzeTables(['devices', 'web_vitals']);
        expect(ok.analyzed).toEqual(['devices', 'web_vitals']);

        const rejected = await analyzeTables(['users; DROP TABLE users', 'no_such_table']);
        expect(rejected.analyzed).toEqual([]);

        // الجدول المستهدف بالحقن ما زال سليماً
        const users = await query('SELECT COUNT(*)::int AS n FROM users');
        expect(users.rows[0].n).toBeGreaterThanOrEqual(0);

        const client = await pool.connect();
        try {
            const ensured = await ensurePgStatStatements(client);
            expect(typeof ensured).toBe('boolean');
        } finally {
            client.release();
        }
    }, 30000);

    test('daily analyze job runs once per day (dedupe)', async () => {
        const prevHour = process.env.DB_ANALYZE_HOUR;
        process.env.DB_ANALYZE_HOUR = '0';
        try {
            // عزل الاختبار: مفتاح التكرار اليومي مخزّن في القاعدة وقد تكون حزمة سابقة شغّلت المهمة اليوم
            await query("DELETE FROM notification_log WHERE dedupe_key LIKE 'db-analyze:%'").catch(() => {});
            const first = await _jobs.dbAnalyzeJob();
            expect(first.analyzed).toContain('devices');
            expect(first.analyzed).toContain('tickets');
            const second = await _jobs.dbAnalyzeJob();
            expect(second.skipped).toBe('already-done');
        } finally {
            if (prevHour === undefined) delete process.env.DB_ANALYZE_HOUR;
            else process.env.DB_ANALYZE_HOUR = prevHour;
            await query("DELETE FROM notification_log WHERE dedupe_key LIKE 'db-analyze:%'").catch(() => {});
        }
    }, 60000);
});
