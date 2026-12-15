const request = require('supertest');
const crypto = require('crypto');
const { app } = require('../src/app');
const { query } = require('../src/shared/db');

/**
 * استقبال النيبرز بالدفع من الراوتر (بديل الوصول عن بُعد للروترات غير القابلة للوصول واردًا):
 * - توكن مستقل لكل راوتر (مجزّأ SHA-256 في sites.discovery_push_token_hash) ومقترن بهويته
 * - رفض القوائم الناقصة (complete/count) ورفض الدفعات القديمة (sent_at ضد الإعادة)
 * - نفس منطق السحب: مطابقة بالـ MAC، تصنيف حسب الهوية، تعليم الغائبين منقطعين
 */
describe('Discovery push ingest (router -> system)', () => {
    const TOKEN = 'push-test-token-for-one-router';
    const HOST = 'push-router-test.local';
    const MAC_NANO = 'AA:BB:CC:DD:EE:11';
    const MAC_REGULAR = 'AA:BB:CC:DD:EE:12';
    const MAC_OWN = 'AA:BB:CC:DD:EE:99';
    let siteId;

    const payload = (sentAt, neighbors, extra = {}) => ({
        router_host: HOST,
        complete: true,
        count: neighbors.length,
        sent_at: sentAt,
        own_macs: [MAC_OWN],
        neighbors,
        ...extra,
    });
    const nanoEntry = { mac_address: MAC_NANO, ip_address: '10.0.0.5', identity: 'NanoStation M5', interface: 'ether1' };
    const regularEntry = { mac_address: MAC_REGULAR, ip_address: '10.0.0.6', identity: 'customer-ap-6', interface: 'ether1' };

    beforeAll(async () => {
        const hash = crypto.createHash('sha256').update(TOKEN).digest('hex');
        const site = await query(
            `INSERT INTO sites (name, mikrotik_enabled, mikrotik_host, discovery_push_token_hash)
             VALUES ($1, true, $2, $3) RETURNING id`,
            [`PushRouterTest-${Date.now()}`, HOST, hash]
        );
        siteId = site.rows[0].id;
    });

    afterAll(async () => {
        await query('DELETE FROM devices WHERE mac_address IN ($1,$2,$3)', [MAC_NANO, MAC_REGULAR, MAC_OWN]).catch(() => {});
        if (siteId) {
            await query('DELETE FROM app_settings WHERE key = $1', [`discovery_push_last_${siteId}`]).catch(() => {});
            await query('DELETE FROM sites WHERE id = $1', [siteId]).catch(() => {});
        }
    }, 30000);

    test('wrong per-router token is rejected (401) without changes', async () => {
        const res = await request(app)
            .post('/api/devices/discovery/push')
            .set('x-discovery-token', 'wrong-token')
            .send(payload('2026-12-15T09:00:00.000Z', [nanoEntry]));
        expect(res.status).toBe(401);
        const found = await query('SELECT id FROM devices WHERE mac_address = $1', [MAC_NANO]);
        expect(found.rowCount).toBe(0);
    });

    test('valid push creates devices classified by identity and stamps router source', async () => {
        const res = await request(app)
            .post('/api/devices/discovery/push')
            .set('x-discovery-token', TOKEN)
            .send(payload('2026-12-15T10:00:00.000Z', [
                nanoEntry,
                regularEntry,
                { mac_address: MAC_OWN, ip_address: '10.0.0.1', identity: 'self', interface: 'ether1' },
            ]));
        expect(res.status).toBe(200);
        expect(res.body.data.seen_count).toBe(2);
        expect(res.body.data.new_count).toBe(2);

        const nano = await query('SELECT device_type, status, discovered_from, site_id FROM devices WHERE mac_address = $1', [MAC_NANO]);
        expect(nano.rows[0].device_type).toBe('antenna');
        expect(nano.rows[0].status).toBe('online');
        expect(nano.rows[0].discovered_from).toBe(HOST);
        expect(Number(nano.rows[0].site_id)).toBe(siteId);

        const regular = await query('SELECT device_type FROM devices WHERE mac_address = $1', [MAC_REGULAR]);
        expect(regular.rows[0].device_type).toBe('access_point');
    });

    test('replayed old snapshot is rejected (409) and incomplete count is rejected (400)', async () => {
        const replay = await request(app)
            .post('/api/devices/discovery/push')
            .set('x-discovery-token', TOKEN)
            .send(payload('2026-12-15T10:00:00.000Z', [nanoEntry, regularEntry]));
        expect(replay.status).toBe(409);

        const incomplete = await request(app)
            .post('/api/devices/discovery/push')
            .set('x-discovery-token', TOKEN)
            .send(payload('2026-12-15T10:05:00.000Z', [nanoEntry], { count: 99 }));
        expect(incomplete.status).toBe(400);
    });

    test('later snapshot without a device marks only that device offline', async () => {
        const res = await request(app)
            .post('/api/devices/discovery/push')
            .set('x-discovery-token', TOKEN)
            .send(payload('2026-12-15T10:10:00.000Z', [regularEntry]));
        expect(res.status).toBe(200);
        expect(res.body.data.offline_count).toBeGreaterThanOrEqual(1);
        const nano = await query('SELECT status FROM devices WHERE mac_address = $1', [MAC_NANO]);
        expect(nano.rows[0].status).toBe('offline');
        const regular = await query('SELECT status FROM devices WHERE mac_address = $1', [MAC_REGULAR]);
        expect(regular.rows[0].status).toBe('online');
    });

    test('unknown router host is rejected', async () => {
        const res = await request(app)
            .post('/api/devices/discovery/push')
            .set('x-discovery-token', TOKEN)
            .send(payload('2026-12-15T10:20:00.000Z', [regularEntry], { router_host: 'unknown-router.local' }));
        expect(res.status).toBe(400);
    });
});
