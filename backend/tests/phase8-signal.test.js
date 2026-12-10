const { query } = require('../src/shared/db');
const { createAuthenticatedUser } = require('./helpers/auth');
const signalService = require('../src/modules/signal/signal.service');
const { _jobs } = require('../src/shared/services/scheduler.service');

/**
 * المرحلة 8 (بند 57) — كشف تدهور إشارة SSID عبر الزمن
 * (تنبيه ضعف الإشارة المطلق مؤجّل بقرار المالك — لا يُختبر هنا)
 */
describe('Signal degradation detection', () => {
    test('getDegradedSsids flags an SSID whose weekly average dropped >=10dB, not a stable one', async () => {
        const user = await createAuthenticatedUser({ role: 'technician', prefix: 'sigdeg' });
        const stamp = Date.now();
        const degradedSsid = `DEG-${stamp}`;
        const stableSsid = `STABLE-${stamp}`;
        try {
            const insert = (ssid, dbm, daysAgo) => query(
                `INSERT INTO signal_readings (user_id, lat, lng, signal_dbm, ssid, timestamp)
                 VALUES ($1, 15.0, 44.0, $2, $3, NOW() - ($4::int * INTERVAL '1 day'))`,
                [user.id, dbm, ssid, daysAgo]
            );
            for (let i = 0; i < 5; i++) await insert(degradedSsid, -50, 8 + i);
            for (let i = 0; i < 5; i++) await insert(degradedSsid, -75, 1);
            for (let i = 0; i < 5; i++) await insert(stableSsid, -55, 8 + i);
            for (let i = 0; i < 5; i++) await insert(stableSsid, -56, 1);

            const rows = await signalService.getDegradedSsids();
            const hit = rows.find((r) => r.ssid === degradedSsid);
            expect(hit).toBeTruthy();
            expect(Number(hit.drop_db)).toBeGreaterThanOrEqual(10);
            expect(rows.some((r) => r.ssid === stableSsid)).toBe(false);

            // مهمة المجدول تعمل دون رمي (الإشعار نفسه يخضع لدورة الليل/dedupe)
            await expect(_jobs.signalDegradationJob()).resolves.toBeUndefined();
        } finally {
            await query('DELETE FROM signal_readings WHERE ssid = ANY($1)', [[degradedSsid, stableSsid]]).catch(() => {});
            await query('DELETE FROM notification_log WHERE dedupe_key LIKE $1', [`signal-degraded:${degradedSsid}:%`]).catch(() => {});
        }
    }, 30000);
});
