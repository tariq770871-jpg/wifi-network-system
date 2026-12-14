const request = require('supertest');
const { app } = require('../src/app');
const { query } = require('../src/shared/db');
const {
    startSchedulers, stopSchedulers, getSchedulerHeartbeat, recordJobRun, recordJobRunAt, _jobs,
} = require('../src/shared/services/scheduler.service');

/**
 * نبض المجدولات في /health (بند 42):
 * - كل مهمة مسجلة بفاصلها المتوقع وآخر تشغيل ومدته
 * - السكون يُكشف بعد تجاوز دورتين (+30 ثانية سماحية إقلاع)
 * - المنبّه يطلق مرة واحدة يومياً لكل مهمة (dedupe)
 */
describe('Scheduler heartbeat in /health', () => {
    test('/health exposes schedulers array and stale flags follow the 2-cycle rule', async () => {
        // عزل الاختبار: مفتاح التنبيه اليومي قد يكون موجوداً من تشغيل سابق لنفس اليوم
        await query("DELETE FROM notification_log WHERE dedupe_key LIKE 'scheduler-stale:%'").catch(() => {});
        const health = await request(app).get('/health');
        expect(health.status).toBe(200);
        expect(Array.isArray(health.body.schedulers)).toBe(true);
        expect(typeof health.body.schedulerStale).toBe('boolean');

        const prevDiscovery = process.env.SCHEDULER_DISCOVERY_SYNC_ENABLED;
        process.env.SCHEDULER_DISCOVERY_SYNC_ENABLED = 'false';
        try {
            startSchedulers();
            const hb = getSchedulerHeartbeat();
            const names = hb.map((e) => e.name);
            expect(names).toContain('disconnect-check');
            expect(names).toContain('ops-alerts');
            expect(names).toContain('scheduled-reports');
            expect(names).toContain('discovery-sync');
            for (const e of hb) {
                expect(e.expectedIntervalSeconds).toBeGreaterThan(0);
                expect(typeof e.stale).toBe('boolean');
            }

            // تشغيل حديث يسجل المدة ويوقف صفة السكون عن المهمة
            recordJobRun('disconnect-check', 42);
            const disc = getSchedulerHeartbeat().find((e) => e.name === 'disconnect-check');
            expect(disc.lastDurationMs).toBe(42);
            expect(disc.runs).toBeGreaterThanOrEqual(1);
            expect(disc.stale).toBe(false);

            // تشغيل قديم لمهمة المزامنة يجعلها ساكنة ويطلق المنبّه مرة واحدة
            recordJobRunAt('discovery-sync', new Date(Date.now() - 3600 * 1000).toISOString());
            const discSync = getSchedulerHeartbeat().find((e) => e.name === 'discovery-sync');
            expect(discSync.stale).toBe(true);

            const first = await _jobs.schedulerWatchdogJob();
            expect(first.stale).toContain('discovery-sync');
            expect(first.alerted).toContain('discovery-sync');

            const second = await _jobs.schedulerWatchdogJob();
            expect(second.alerted).not.toContain('discovery-sync');
        } finally {
            stopSchedulers();
            if (prevDiscovery === undefined) delete process.env.SCHEDULER_DISCOVERY_SYNC_ENABLED;
            else process.env.SCHEDULER_DISCOVERY_SYNC_ENABLED = prevDiscovery;
            await query("DELETE FROM notification_log WHERE dedupe_key LIKE 'scheduler-stale:%'").catch(() => {});
        }
    }, 60000);
});
