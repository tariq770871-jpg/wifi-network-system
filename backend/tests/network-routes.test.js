const request = require('supertest');
const { app } = require('../src/app');
const { createAuthenticatedUser } = require('./helpers/auth');
const { query } = require('../src/shared/db');

const stamp = () => Date.now() + Math.floor(Math.random() * 100000);
const mac = () => `AA:BB:CC:DD:EE:${Math.floor(Math.random() * 256).toString(16).padStart(2, '0').toUpperCase()}`;

describe('Network Routes API — المسارات وتأكيد الانقطاع', () => {
    let adminToken;
    let techToken;
    let siteId;
    let otherSiteId;
    let routeId;
    let deviceA;
    let deviceB;
    const routeIds = [];
    const deviceIds = [];

    const createRoute = (token, body) => request(app)
        .post('/api/network-routes')
        .set('Authorization', `Bearer ${token}`)
        .send({ name: `Route_${stamp()}`, site_id: siteId, confirm_cycles: 2, confirm_seconds: 0, ...body });

    const setDeviceStatus = async (id, status) => {
        await query('UPDATE devices SET status = $2, last_seen = NOW() WHERE id = $1', [id, status]);
    };

    const evaluate = (token, id) => request(app)
        .post('/api/network-routes/evaluate')
        .set('Authorization', `Bearer ${token}`)
        .send({ route_id: id });

    beforeAll(async () => {
        const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'routeadm' });
        const tech = await createAuthenticatedUser({ role: 'technician', prefix: 'routetech' });
        adminToken = admin.token;
        techToken = tech.token;

        const site = await query(
            'INSERT INTO sites (name, location) VALUES ($1, $2) RETURNING id',
            [`RouteTestSite_${stamp()}`, 'موقع اختبار المسارات']
        );
        siteId = site.rows[0].id;

        for (const suffix of ['A', 'B']) {
            const res = await request(app)
                .post('/api/devices')
                .set('Authorization', `Bearer ${adminToken}`)
                .send({
                    name: `RouteDevice_${suffix}_${stamp()}`,
                    device_type: 'router',
                    status: 'online',
                    site_id: siteId,
                    ip_address: `10.99.1.${suffix === 'A' ? 11 : 12}`,
                    mac_address: mac(),
                });
            expect(res.status).toBe(201);
            deviceIds.push(res.body.data.id);
        }
        [deviceA, deviceB] = deviceIds;
    });

    afterAll(async () => {
        if (routeIds.length) await query('DELETE FROM network_routes WHERE id = ANY($1::int[])', [routeIds]);
        if (deviceIds.length) await query('DELETE FROM devices WHERE id = ANY($1::int[])', [deviceIds]);
        if (otherSiteId) await query('DELETE FROM sites WHERE id = $1', [otherSiteId]);
        if (siteId) await query('DELETE FROM sites WHERE id = $1', [siteId]);
    });

    test('GET /api/network-routes returns 401 without token', async () => {
        expect((await request(app).get('/api/network-routes')).status).toBe(401);
    });

    test('POST بفني يُرفض (RBAC)', async () => {
        const res = await createRoute(techToken, {});
        expect(res.status).toBe(403);
    });

    test('إنشاء مسار بالعتبة الافتراضية 70% وعدادات التأكيد', async () => {
        const res = await createRoute(adminToken, { name: 'Route_Default_' + stamp() });
        expect(res.status).toBe(201);
        expect(Number(res.body.data.outage_threshold_pct)).toBe(70);
        expect(res.body.data.confirmation.required_hits).toBe(2);
        expect(res.body.data.status).toBe('healthy');
        routeId = res.body.data.id;
        routeIds.push(routeId);
        // الأجهزة تُنسب صراحةً إلى المسار (حقل devices.route_id)
        await query('UPDATE devices SET route_id = $1 WHERE id = ANY($2::int[])', [routeId, deviceIds]);
    });

    test('قائمة المسارات تُحصر بالشبكة، ونقل مسار إلى شبكة يُظهره في فلترها مباشرة', async () => {
        const other = await query(
            'INSERT INTO sites (name, location) VALUES ($1, $2) RETURNING id',
            [`RouteOtherSite_${stamp()}`, 'شبكة اختبار الفلتر']
        );
        otherSiteId = other.rows[0].id;

        const created = await createRoute(adminToken, {
            name: `Route_Other_${stamp()}`,
            site_id: otherSiteId,
        });
        expect(created.status).toBe(201);
        const movedRouteId = created.body.data.id;
        routeIds.push(movedRouteId);

        const listFor = async (siteIdFilter) => {
            const res = await request(app)
                .get('/api/network-routes')
                .query({ site_id: siteIdFilter })
                .set('Authorization', `Bearer ${adminToken}`);
            expect(res.status).toBe(200);
            return res.body.data.map((r) => r.id);
        };

        expect(await listFor(siteId)).toContain(routeId);
        expect(await listFor(siteId)).not.toContain(movedRouteId);
        expect(await listFor(otherSiteId)).toContain(movedRouteId);

        const moved = await request(app)
            .put(`/api/network-routes/${movedRouteId}`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ site_id: siteId });
        expect(moved.status).toBe(200);
        expect(moved.body.data.site_id).toBe(siteId);
        expect(await listFor(siteId)).toContain(movedRouteId);
        expect(await listFor(otherSiteId)).not.toContain(movedRouteId);
    });

    test('سقوط كامل: عتبة 70% + دورتان متتاليتان → تنبيه واحد يحمل اسم الشبكة والمسار والأجهزة', async () => {
        await setDeviceStatus(deviceA, 'offline');
        await setDeviceStatus(deviceB, 'offline');

        const first = await evaluate(adminToken, routeId);
        expect(first.status).toBe(200);
        expect(first.body.data.confirmed).toBe(false);
        expect(first.body.data.pending.hits).toBe(1);

        const second = await evaluate(adminToken, routeId);
        expect(second.status).toBe(200);
        expect(second.body.data.confirmed).toBe(true);
        expect(second.body.data.alert.event_type).toBe('full_outage');
        expect(second.body.data.alert.status).toBe('full_outage');
        expect(second.body.data.alert.message).toContain('سقوط مسار كامل');
        expect(second.body.data.alert.site_name).toContain('RouteTestSite');
        expect(second.body.data.alert.offline_count).toBe(2);
        expect(second.body.data.alert.offline_devices.length).toBe(2);
        expect(second.body.data.alert.offline_devices[0]).toHaveProperty('name');
        expect(second.body.data.alert.offline_devices[0]).toHaveProperty('ip');
        expect(second.body.data.alert.offline_devices[0]).toHaveProperty('mac');

        // تقييم ثالث بنفس الحالة لا يُنشئ تنبيهاً مكرراً
        const third = await evaluate(adminToken, routeId);
        expect(third.body.data.confirmed).toBe(false);
        expect(third.body.data.alert).toBeNull();
    });

    test('سجل تنبيهات المسار يعيد التنبيه المؤكد فقط', async () => {
        const res = await request(app)
            .get(`/api/network-routes/${routeId}/alerts`)
            .set('Authorization', `Bearer ${adminToken}`);
        expect(res.status).toBe(200);
        expect(res.body.data.length).toBe(1);
        expect(res.body.data[0].event_type).toBe('full_outage');
    });

    test('عودة المسار تُرسل تنبيه recovered بعد التأكيد', async () => {
        await setDeviceStatus(deviceA, 'online');
        await setDeviceStatus(deviceB, 'online');
        const first = await evaluate(adminToken, routeId);
        expect(first.status).toBe(200);
        expect(first.body.data.confirmed).toBe(false);
        const res = await evaluate(adminToken, routeId);
        expect(res.status).toBe(200);
        expect(res.body.data.confirmed).toBe(true);
        expect(res.body.data.alert.event_type).toBe('recovered');
        expect(res.body.data.alert.status).toBe('healthy');
        expect(res.body.data.alert.message).toContain('عودة المسار');
    });

    test('انقطاع جزئي تحت العتبة → partial_outage', async () => {
        await setDeviceStatus(deviceA, 'offline');
        await setDeviceStatus(deviceB, 'online');
        const first = await evaluate(adminToken, routeId);
        expect(first.body.data.candidate).toBe('partial_outage');
        expect(first.body.data.confirmed).toBe(false);
        const res = await evaluate(adminToken, routeId);
        expect(res.body.data.candidate).toBe('partial_outage');
        expect(res.body.data.alert.event_type).toBe('partial_outage');
        expect(res.body.data.alert.status).toBe('partial_outage');
        expect(res.body.data.alert.offline_count).toBe(1);
    });

    test('جهاز الارتكاز المنقطع يُسقط المسار كاملاً حتى لو كان تحت العتبة', async () => {
        await setDeviceStatus(deviceA, 'online');
        const res = await createRoute(adminToken, {
            name: 'Route_Anchor_' + stamp(),
            outage_threshold_pct: 95,
            anchor_device_id: deviceB,
        });
        expect(res.status).toBe(201);
        const anchorRouteId = res.body.data.id;
        routeIds.push(anchorRouteId);

        await setDeviceStatus(deviceB, 'offline');
        const evaluated = await evaluate(adminToken, anchorRouteId);
        expect(evaluated.body.data.candidate).toBe('full_outage');
        expect(evaluated.body.data.anchor_offline).toBe(true);
    });

    test('جهاز ارتكاز من شبكة أخرى يُرفض (400)', async () => {
        // جهاز أجنبي مهيأ ذاتياً — لا اعتماد على بيانات حزم أخرى في قاعدة مشتركة (سبب فشل CI)
        const otherSite = await query('INSERT INTO sites (name) VALUES ($1) RETURNING id', [`RouteForeignSite_${stamp()}`]);
        otherSiteId = otherSite.rows[0].id;
        const foreignDevice = await query(
            `INSERT INTO devices (name, status, mac_address, ip_address, site_id) VALUES ($1, 'online', $2, $3, $4) RETURNING id`,
            [`RouteForeignDevice_${stamp()}`, mac(), '10.99.2.99', otherSiteId]
        );
        deviceIds.push(foreignDevice.rows[0].id);
        const res = await createRoute(adminToken, { anchor_device_id: foreignDevice.rows[0].id });
        expect(res.status).toBe(400);
    });

    test('تعديل العتبة وتحديث الحقل محفوظ', async () => {
        const res = await request(app)
            .put(`/api/network-routes/${routeId}`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ outage_threshold_pct: 55, confirm_cycles: 2, confirm_seconds: 10 });
        expect(res.status).toBe(200);
        expect(Number(res.body.data.outage_threshold_pct)).toBe(55);
        expect(res.body.data.confirmation.required_hits).toBe(2);
        expect(res.body.data.confirmation.required_seconds).toBe(10);
    });

    test('عتبة خارج النطاق تُرفض (400)', async () => {
        const res = await createRoute(adminToken, { outage_threshold_pct: 150 });
        expect(res.status).toBe(400);
    });
});
