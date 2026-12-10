const { query } = require('../src/shared/db');
const { _jobs } = require('../src/shared/services/scheduler.service');

/**
 * المرحلة 8 (بند 59) — التقرير الصباحي التلقائي:
 * يُرسل مرة يومياً (dedupe عبر notification_log) مع عدّادات حقيقية،
 * والتشغيل الثاني في اليوم نفسه يُتخطّى.
 */
function localDayKey(d = new Date()) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

describe('Morning report job', () => {
    const dedupeKey = `morning-report:${localDayKey()}`;
    const prevHour = process.env.MORNING_REPORT_HOUR;

    beforeEach(async () => {
        process.env.MORNING_REPORT_HOUR = '0'; // اختبار في أي وقت من اليوم
        await query('DELETE FROM notification_log WHERE dedupe_key = $1', [dedupeKey]);
    });

    afterEach(async () => {
        if (prevHour === undefined) delete process.env.MORNING_REPORT_HOUR;
        else process.env.MORNING_REPORT_HOUR = prevHour;
        await query('DELETE FROM notification_log WHERE dedupe_key = $1', [dedupeKey]).catch(() => {});
    });

    test('sends once with real counts and payload, second run is deduped', async () => {
        const first = await _jobs.morningReportJob();
        expect(first.sent).toBe(true);
        expect(typeof first.offline).toBe('number');
        expect(typeof first.missing).toBe('number');
        expect(typeof first.stuck).toBe('number');

        const row = await query('SELECT payload FROM notification_log WHERE dedupe_key = $1', [dedupeKey]);
        expect(row.rows).toHaveLength(1);
        expect(row.rows[0].payload.message).toContain('تقرير الصباح');
        expect(row.rows[0].payload.counts).toBeTruthy();

        const second = await _jobs.morningReportJob();
        expect(second).toEqual({ skipped: 'already-sent' });
    }, 30000);
});
