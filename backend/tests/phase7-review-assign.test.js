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

/**
 * نقل المراجعة الفردي والجماعي:
 * POST /api/devices/:id/review و PUT /api/devices/bulk-review
 * (الجماعي: طلب واحد ذرّي — عداد updated من القاعدة، تجاهل غير الموجود، فني 403)
 */
describe('Review move single + bulk (POST /:id/review, PUT /bulk-review)', () => {
    test('bulk: ينقل الكل ويخرجهم بطلب واحد، وغير الموجود لا يُفشل العملية، والفني 403، والمدخلات الفاسدة 400', async () => {
        const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'rbulk' });
        const tech = await createAuthenticatedUser({ role: 'technician', prefix: 'rbulk' });
        const stamp = Date.now();
        const ids = [];
        try {
            for (let i = 0; i < 2; i++) {
                const row = await query(
                    `INSERT INTO devices (name, status, in_review) VALUES ($1, 'offline', false) RETURNING id`,
                    [`rbulk-dev-${stamp}-${i}`]
                );
                ids.push(row.rows[0].id);
            }

            const forbidden = await request(app)
                .put('/api/devices/bulk-review')
                .set('Authorization', `Bearer ${tech.token}`)
                .send({ device_ids: ids, in_review: true });
            expect(forbidden.status).toBe(403);

            const badEmpty = await request(app)
                .put('/api/devices/bulk-review')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ device_ids: [], in_review: true });
            expect(badEmpty.status).toBe(400);

            const badFlag = await request(app)
                .put('/api/devices/bulk-review')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ device_ids: ids, in_review: 'yes' });
            expect(badFlag.status).toBe(400);

            // معرّف غير موجود ضمن القائمة لا يُفشل النقل الجماعي — updated يحسب المنقول فعلاً
            const moved = await request(app)
                .put('/api/devices/bulk-review')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ device_ids: [...ids, 999999999], in_review: true });
            expect(moved.status).toBe(200);
            expect(moved.body.data.updated).toBe(2);
            expect(moved.body.data.in_review).toBe(true);
            let rows = await query('SELECT in_review, review_moved_at FROM devices WHERE id = ANY($1)', [ids]);
            expect(rows.rows.every((r) => r.in_review === true && r.review_moved_at != null)).toBe(true);

            const out = await request(app)
                .put('/api/devices/bulk-review')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ device_ids: ids, in_review: false });
            expect(out.status).toBe(200);
            expect(out.body.data.updated).toBe(2);
            rows = await query('SELECT in_review, review_moved_at FROM devices WHERE id = ANY($1)', [ids]);
            expect(rows.rows.every((r) => r.in_review === false && r.review_moved_at == null)).toBe(true);
        } finally {
            if (ids.length) await query('DELETE FROM devices WHERE id = ANY($1)', [ids]).catch(() => {});
        }
    }, 30000);

    test('single: POST /:id/review ينقل ويخرج، وغير الموجود 404', async () => {
        const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'rsingle' });
        const stamp = Date.now();
        const row = await query(
            `INSERT INTO devices (name, status, in_review) VALUES ($1, 'offline', false) RETURNING id`,
            [`rsingle-dev-${stamp}`]
        );
        const id = row.rows[0].id;
        try {
            const on = await request(app)
                .post(`/api/devices/${id}/review`)
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ in_review: true });
            expect(on.status).toBe(200);
            expect(on.body.data.in_review).toBe(true);

            const off = await request(app)
                .post(`/api/devices/${id}/review`)
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ in_review: false });
            expect(off.status).toBe(200);
            expect(off.body.data.in_review).toBe(false);

            const missing = await request(app)
                .post('/api/devices/999999999/review')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ in_review: true });
            expect(missing.status).toBe(404);
        } finally {
            await query('DELETE FROM devices WHERE id = $1', [id]).catch(() => {});
        }
    }, 30000);
});
