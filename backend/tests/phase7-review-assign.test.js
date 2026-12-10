const request = require('supertest');
const { app } = require('../src/app');
const { query } = require('../src/shared/db');
const { createAuthenticatedUser } = require('./helpers/auth');

/**
 * المرحلة 7 (بندا 52/53) — إسناد + خروج من المراجعة بخطوة واحدة:
 * PUT /api/devices/:id/review-assign { site_id, route_id, branch_id? }
 */
describe('Review assign + exit (PUT /:id/review-assign)', () => {
    test('assigns site/route and clears in_review; mismatch route/site -> 400; technician -> 403', async () => {
        const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'rassgn' });
        const tech = await createAuthenticatedUser({ role: 'technician', prefix: 'rassgn' });
        const stamp = Date.now();

        const site1 = await query('INSERT INTO sites (name) VALUES ($1) RETURNING id', [`rassign-s1-${stamp}`]);
        const site2 = await query('INSERT INTO sites (name) VALUES ($1) RETURNING id', [`rassign-s2-${stamp}`]);
        const site1Id = site1.rows[0].id;
        const site2Id = site2.rows[0].id;
        const route = await query(
            'INSERT INTO network_routes (name, site_id) VALUES ($1, $2) RETURNING id',
            [`rassign-r-${stamp}`, site1Id]
        );
        const routeId = route.rows[0].id;
        const device = await query(
            `INSERT INTO devices (name, status, in_review) VALUES ($1, 'offline', true) RETURNING id`,
            [`rassign-dev-${stamp}`]
        );
        const deviceId = device.rows[0].id;

        try {
            const forbidden = await request(app)
                .put(`/api/devices/${deviceId}/review-assign`)
                .set('Authorization', `Bearer ${tech.token}`)
                .send({ site_id: site1Id });
            expect(forbidden.status).toBe(403);

            const mismatch = await request(app)
                .put(`/api/devices/${deviceId}/review-assign`)
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ site_id: site2Id, route_id: routeId });
            expect(mismatch.status).toBe(400);

            const ok = await request(app)
                .put(`/api/devices/${deviceId}/review-assign`)
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ site_id: site1Id, route_id: routeId });
            expect(ok.status).toBe(200);
            expect(ok.body.data.in_review).toBe(false);
            expect(Number(ok.body.data.site_id)).toBe(site1Id);
            expect(Number(ok.body.data.route_id)).toBe(routeId);

            const row = await query('SELECT in_review, site_id, route_id FROM devices WHERE id = $1', [deviceId]);
            expect(row.rows[0].in_review).toBe(false);
        } finally {
            await query('DELETE FROM devices WHERE id = $1', [deviceId]).catch(() => {});
            await query('DELETE FROM network_routes WHERE id = $1', [routeId]).catch(() => {});
            await query('DELETE FROM sites WHERE id = ANY($1)', [[site1Id, site2Id]]).catch(() => {});
        }
    }, 20000);
});
