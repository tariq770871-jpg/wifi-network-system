/**
 * اختبارات قفل مزامنة الاكتشاف (Sync Lock)
 * -----------------------------------------
 * مع الفترات السريعة (5s/10s) يجب ألا تبدأ دورة جلب جديدة قبل انتهاء الدورة الحالية،
 * ويجب أن تنعكس حالة الجهاز فوراً عند ظهوره أو غيابه من Neighbors.
 * لا تُنشأ حسابات اختبار — نستخدم توقيع مسؤول موجود وننظّف الشبكة المؤقتة.
 */
/* global jest */
const jwt = require('jsonwebtoken');
const { app } = require('../src/app');
const config = require('../src/shared/config');
const { query } = require('../src/shared/db');
const discovery = require('../src/modules/devices/discovery.service');
const mikrotik = require('../src/modules/devices/mikrotik.service');

const request = require('supertest');

describe('قفل مزامنة MikroTik', () => {
    let adminToken;
    let siteId;
    let mac;
    let deviceId;
    const suffix = Date.now();

    beforeAll(async () => {
        const admins = await query("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1");
        adminToken = jwt.sign({ userId: admins.rows[0].id }, config.jwt.secret, { expiresIn: '1h' });
        const site = await request(app)
            .post('/api/sites')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({
                name: `LockTest-${suffix}`,
                mikrotik_enabled: true,
                mikrotik_host: `lock-router-${suffix}.local`,
                mikrotik_port: 8728,
                mikrotik_username: 'monitor',
                mikrotik_password: 'mock',
                mikrotik_mode: 'api',
            });
        siteId = site.body.data.id;
        mac = `AA:BB:CC:DD:${String(suffix).slice(-4, -2)}:${String(suffix).slice(-2)}`.toUpperCase();
        const device = await request(app)
            .post('/api/devices')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ name: `LockDev-${suffix}`, mac_address: mac, status: 'online' });
        deviceId = device.body.data.id;
        await query(
            `UPDATE devices SET discovery_source = 'neighbor', status = 'online', offline_since = NULL
              WHERE id = $1`,
            [deviceId]
        );
    });

    afterAll(async () => {
        discovery.stopScheduler();
        if (deviceId) await query('DELETE FROM devices WHERE id = $1', [deviceId]).catch(() => {});
        if (siteId) await query('DELETE FROM sites WHERE id = $1', [siteId]).catch(() => {});
    });

    test('دورة ثانية أثناء الدورة الأولى تُرفض بدل التداخل', async () => {
        const spy = jest.spyOn(mikrotik, 'fetchDiscoveryData').mockImplementation(() =>
            new Promise((resolve) => setTimeout(() => resolve({
                entries: [{ mac, ip: '10.55.0.6', hostname: `lock-ap-${suffix}`, interface: 'ether1', source: 'neighbor' }],
                errors: [],
            }), 300))
        );
        try {
            const first = discovery.syncAllRouters('auto');
            const second = await discovery.syncAllRouters('auto');
            expect(second).toMatchObject({ busy: true });
            const result = await first;
            expect(result.busy).toBeUndefined();
            expect(result.routers_total).toBeGreaterThan(0);
        } finally {
            spy.mockRestore();
        }
    });

    test('الغياب عن Neighbors يوقف الجهاز فوراً، والظهور يعيده فوراً', async () => {
        const spy = jest.spyOn(mikrotik, 'fetchDiscoveryData');
        try {
            // نضمن نقطة بداية واضحة: الجهاز ظاهر ومتصل قبل اختبار الغياب
            await query(
                `UPDATE devices SET status = 'online', offline_since = NULL
                  WHERE id = $1`,
                [deviceId]
            );
            spy.mockResolvedValue({ entries: [], errors: [] });
            const off = await discovery.syncAllRouters('auto');
            expect(off.offline_count).toBeGreaterThanOrEqual(1);
            let state = await query('SELECT status FROM devices WHERE id = $1', [deviceId]);
            expect(state.rows[0].status).toBe('offline');

            spy.mockResolvedValue({
                entries: [{ mac, ip: '10.55.0.7', hostname: `lock-ap-${suffix}`, interface: 'ether1', source: 'neighbor' }],
                errors: [],
            });
            await discovery.syncAllRouters('auto');
            state = await query('SELECT status, last_seen FROM devices WHERE id = $1', [deviceId]);
            expect(state.rows[0].status).toBe('online');
            expect(state.rows[0].last_seen).not.toBeNull();
        } finally {
            spy.mockRestore();
        }
    });
});
