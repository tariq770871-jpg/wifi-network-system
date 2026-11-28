const request = require('supertest');
const { app } = require('../src/app');
const { createAuthenticatedUser } = require('./helpers/auth');
const { query } = require('../src/shared/db');

const stamp = () => Date.now() + Math.floor(Math.random() * 100000);

describe('Device ↔ Route assignment — إسناد الأجهزة إلى المسارات', () => {
    let token;
    let siteA;
    let siteB;
    let routeA;
    let routeB;
    const deviceIds = [];
    const routeIds = [];

    const device = (name, body = {}) => request(app)
        .post('/api/devices')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: `${name}_${stamp()}`, device_type: 'router', status: 'online', ...body });

    beforeAll(async () => {
        const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'devroute' });
        token = admin.token;
        const a = await query('INSERT INTO sites (name, is_active) VALUES ($1, true) RETURNING id', [`DevRouteA_${stamp()}`]);
        const b = await query('INSERT INTO sites (name, is_active) VALUES ($1, true) RETURNING id', [`DevRouteB_${stamp()}`]);
        siteA = a.rows[0].id;
        siteB = b.rows[0].id;
        for (const [site, key] of [[siteA, 'routeA'], [siteB, 'routeB']]) {
            const res = await request(app)
                .post('/api/network-routes')
                .set('Authorization', `Bearer ${token}`)
                .send({ name: `DevRoute_${key}_${stamp()}`, site_id: site, confirm_seconds: 0 });
            expect(res.status).toBe(201);
            routeIds.push(res.body.data.id);
            if (key === 'routeA') routeA = res.body.data.id; else routeB = res.body.data.id;
        }
    });

    afterAll(async () => {
        if (routeIds.length) await query('DELETE FROM network_routes WHERE id = ANY($1::int[])', [routeIds]);
        if (deviceIds.length) await query('DELETE FROM devices WHERE id = ANY($1::int[])', [deviceIds]);
        if (siteA) await query('DELETE FROM sites WHERE id = $1', [siteA]);
        if (siteB) await query('DELETE FROM sites WHERE id = $1', [siteB]);
    });

    test('إضافة جهاز بمسار تحدّد شبكته تلقائياً واسم المسار يظهر في التفاصيل', async () => {
        const res = await device('Assigned', { route_id: routeA });
        expect(res.status).toBe(201);
        expect(res.body.data.route_id).toBe(routeA);
        deviceIds.push(res.body.data.id);

        const detail = await request(app)
            .get(`/api/devices/${res.body.data.id}`)
            .set('Authorization', `Bearer ${token}`);
        expect(detail.status).toBe(200);
        expect(detail.body.data.site_id).toBe(siteA);
        expect(detail.body.data.route_name).toBeTruthy();
    });

    test('جهاز بلا مسار يظهر في فلتر none ولا يظهر في فلتر المسار', async () => {
        const res = await device('Unassigned', { site_id: siteA });
        expect(res.status).toBe(201);
        deviceIds.push(res.body.data.id);

        const unassigned = await request(app)
            .get('/api/devices?route_id=none&all=true&search=Unassigned')
            .set('Authorization', `Bearer ${token}`);
        expect(unassigned.status).toBe(200);
        expect(unassigned.body.data.items.some((d) => d.id === res.body.data.id)).toBe(true);

        const assigned = await request(app)
            .get(`/api/devices?route_id=${routeA}&all=true`)
            .set('Authorization', `Bearer ${token}`);
        expect(assigned.status).toBe(200);
        expect(assigned.body.data.items.some((d) => d.id === res.body.data.id)).toBe(false);
    });

    test('مسار من شبكة أخرى يُرفض عند إضافة الجهاز (400)', async () => {
        const res = await device('WrongSite', { site_id: siteA, route_id: routeB });
        expect(res.status).toBe(400);
    });

    test('نقل جماعي مع تغيير الشبكة تلقائياً', async () => {
        const ids = [deviceIds[0], deviceIds[1]];
        const res = await request(app)
            .put('/api/devices/bulk-route')
            .set('Authorization', `Bearer ${token}`)
            .send({ device_ids: ids, route_id: routeB });
        expect(res.status).toBe(200);
        expect(res.body.data.updated).toBe(2);

        for (const id of ids) {
            const row = await query('SELECT site_id, route_id FROM devices WHERE id = $1', [id]);
            expect(row.rows[0].route_id).toBe(routeB);
            expect(row.rows[0].site_id).toBe(siteB);
        }
    });

    test('تعديل جهاز ينقله بين المسارات ويزيل إسناده بـ null', async () => {
        const res = await request(app)
            .put(`/api/devices/${deviceIds[0]}`)
            .set('Authorization', `Bearer ${token}`)
            .send({ route_id: routeA });
        expect(res.status).toBe(200);
        expect(res.body.data.route_id).toBe(routeA);
        expect(res.body.data.site_id).toBe(siteA);

        const cleared = await request(app)
            .put(`/api/devices/${deviceIds[0]}`)
            .set('Authorization', `Bearer ${token}`)
            .send({ route_id: null });
        expect(cleared.status).toBe(200);
        expect(cleared.body.data.route_id).toBeNull();
    });

    test('النقل الجماعي للفني ممنوع (403)', async () => {
        const tech = await createAuthenticatedUser({ role: 'technician', prefix: 'devroutetech' });
        const res = await request(app)
            .put('/api/devices/bulk-route')
            .set('Authorization', `Bearer ${tech.token}`)
            .send({ device_ids: [deviceIds[0]], route_id: routeA });
        expect(res.status).toBe(403);
    });
});
