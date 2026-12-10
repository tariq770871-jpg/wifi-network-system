const request = require('supertest');
const { app } = require('../src/app');
const { query } = require('../src/shared/db');
const { createAuthenticatedUser } = require('./helpers/auth');

/**
 * Regression (Phase 9) — bulk-merge كان يفشل 500 عند وجود site_id
 * في المصدر ولقطة الـNeighbor معاً: تعيين مزدوج لعمود site_id في UPDATE واحد.
 */
describe('Bulk merge with neighbor site_id (duplicate assignment regression)', () => {
    test('merges successfully when source and neighbor entry both carry site_id', async () => {
        const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'mergefix' });
        const stamp = Date.now();
        const hex = stamp.toString(16).padStart(12, '0').slice(-12).toUpperCase();
        const pairs = hex.match(/.{2}/g);
        const macCanon = pairs.join(':');
        const macVariant = pairs.join('-').toLowerCase();

        const siteA = await query('INSERT INTO sites (name) VALUES ($1) RETURNING id', [`merge-a-${stamp}`]);
        const siteB = await query('INSERT INTO sites (name) VALUES ($1) RETURNING id', [`merge-b-${stamp}`]);
        const siteAId = siteA.rows[0].id;
        const siteBId = siteB.rows[0].id;

        await query(
            `INSERT INTO neighbor_observations (mac, ip_address, neighbor_identity, hostname, interface_name, site_id, source)
             VALUES ($1, $2, $3, $3, 'ether1', $4, 'neighbor')
             ON CONFLICT (mac) DO UPDATE SET site_id = EXCLUDED.site_id, last_seen = NOW()`,
            [macCanon, `192.0.2.${(stamp % 200) + 10}`, `merge-obs-${stamp}`, siteAId]
        );

        const source = await query(
            `INSERT INTO devices (name, status, mac_address, site_id) VALUES ($1, 'offline', $2, $3) RETURNING id`,
            [`merge-src-${stamp}`, macCanon, siteAId]
        );
        const target = await query(
            `INSERT INTO devices (name, status, mac_address, site_id) VALUES ($1, 'offline', $2, $3) RETURNING id`,
            [`merge-tgt-${stamp}`, macVariant, siteBId]
        );
        const sourceId = source.rows[0].id;
        const targetId = target.rows[0].id;

        try {
            const res = await request(app)
                .post('/api/devices/bulk-merge')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ device_ids: [sourceId, targetId] });
            expect(res.status).toBe(200);

            const gone = await query('SELECT id FROM devices WHERE id = $1', [sourceId]);
            expect(gone.rows).toHaveLength(0);
            const kept = await query('SELECT site_id FROM devices WHERE id = $1', [targetId]);
            expect(kept.rows).toHaveLength(1);
            // بيانات المصدر (الفني) تسبق لقطة الـNeighbor عند التعيين — site المصدر يفوز
            expect(Number(kept.rows[0].site_id)).toBe(siteAId);
        } finally {
            await query('DELETE FROM devices WHERE id = ANY($1)', [[sourceId, targetId]]).catch(() => {});
            await query('DELETE FROM neighbor_observations WHERE mac = $1', [macCanon]).catch(() => {});
            await query('DELETE FROM sites WHERE id = ANY($1)', [[siteAId, siteBId]]).catch(() => {});
        }
    }, 30000);
});
