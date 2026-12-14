const request = require('supertest');
const { app } = require('../src/app');
const { query } = require('../src/shared/db');
const { createAuthenticatedUser } = require('./helpers/auth');

describe('Devices API (MikroTik integration)', () => {
    describe('Unauthenticated access', () => {
        test('GET /api/devices returns 401 without token', async () => {
            const res = await request(app).get('/api/devices');
            expect(res.status).toBe(401);
        });

        test('POST /api/devices returns 401 without token', async () => {
            const res = await request(app)
                .post('/api/devices')
                .send({ name: 'Router-1' });
            expect(res.status).toBe(401);
        });

        test('POST /api/devices/1/test returns 401 without token', async () => {
            const res = await request(app).post('/api/devices/1/test');
            expect(res.status).toBe(401);
        });

        test('GET /api/devices/1/status returns 401 without token', async () => {
            const res = await request(app).get('/api/devices/1/status');
            expect(res.status).toBe(401);
        });
    });

    describe('Authenticated as admin', () => {
        let token;

        beforeAll(async () => {
            ({ token } = await createAuthenticatedUser({ role: 'admin', prefix: 'dev' }));
        });

        test('POST /api/devices creates a MikroTik-linked device', async () => {
            const res = await request(app)
                .post('/api/devices')
                .set('Authorization', `Bearer ${token}`)
                .send({
                    name: 'Router-Main-01',
                    device_type: 'router',
                    ip_address: '192.168.88.1',
                    is_mikrotik_linked: true,
                    mikrotik_username: 'monitor',
                    mikrotik_api_port: 8728,
                    mikrotik_password: 'routerpass',
                });
            expect(res.status).toBe(201);
            expect(res.body.success).toBe(true);
            expect(res.body.data.name).toBe('Router-Main-01');
            expect(res.body.data.is_mikrotik_linked).toBe(true);
            // كلمة المرور يجب ألا تُعاد أبداً
            expect(res.body.data.mikrotik_password_encrypted).toBeUndefined();
        });

        test('POST /api/devices returns 400 when name missing', async () => {
            const res = await request(app)
                .post('/api/devices')
                .set('Authorization', `Bearer ${token}`)
                .send({ device_type: 'router' });
            expect(res.status).toBe(400);
        });

        test('POST /api/devices returns 400 for invalid IP', async () => {
            const res = await request(app)
                .post('/api/devices')
                .set('Authorization', `Bearer ${token}`)
                .send({ name: 'BadIP', ip_address: 'not-an-ip' });
            expect(res.status).toBe(400);
        });

        test('POST /api/devices returns 400 when MikroTik linked without IP', async () => {
            const res = await request(app)
                .post('/api/devices')
                .set('Authorization', `Bearer ${token}`)
                .send({ name: 'NoIP', is_mikrotik_linked: true });
            expect(res.status).toBe(400);
        });

        test('GET /api/devices lists devices paginated without passwords', async () => {
            const res = await request(app)
                .get('/api/devices?page=1&limit=10')
                .set('Authorization', `Bearer ${token}`);
            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
            expect(Array.isArray(res.body.data.items)).toBe(true);
            expect(res.body.data.pagination).toMatchObject({ page: 1, limit: 10 });
            const hasSecret = res.body.data.items.some((d) => 'mikrotik_password_encrypted' in d);
            expect(hasSecret).toBe(false);
        });

        test('GET /api/devices supports status filter', async () => {
            const res = await request(app)
                .get('/api/devices?status=offline')
                .set('Authorization', `Bearer ${token}`);
            expect(res.status).toBe(200);
            const allOffline = res.body.data.items.every((d) => d.status === 'offline');
            expect(allOffline).toBe(true);
        });

        test('GET /api/devices returns 400 for invalid query params', async () => {
            const res = await request(app)
                .get('/api/devices?status=bananas')
                .set('Authorization', `Bearer ${token}`);
            expect(res.status).toBe(400);
        });

        test('GET /api/devices/999999 returns 404', async () => {
            const res = await request(app)
                .get('/api/devices/999999')
                .set('Authorization', `Bearer ${token}`);
            expect(res.status).toBe(404);
        });

        test('POST /api/devices/:id/test reports connection failure gracefully', async () => {
            // إنشاء جهاز مرتبط بعنوان غير قابل للوصول
            const created = await request(app)
                .post('/api/devices')
                .set('Authorization', `Bearer ${token}`)
                .send({
                    name: 'Router-Unreachable',
                    ip_address: '10.255.255.1',
                    is_mikrotik_linked: true,
                    mikrotik_password: 'x',
                });
            const id = created.body?.data?.id;
            const res = await request(app)
                .post(`/api/devices/${id}/test`)
                .set('Authorization', `Bearer ${token}`);
            expect([200, 502, 504]).toContain(res.status);
            // الفشل يُعاد كاستجابة منظمة وليس انهيار
            expect(res.body).toHaveProperty('success');
        }, 30000);

        test('PUT /api/devices/:id updates device', async () => {
            const created = await request(app)
                .post('/api/devices')
                .set('Authorization', `Bearer ${token}`)
                .send({ name: 'Old-Name', device_type: 'switch' });
            const id = created.body?.data?.id;
            const res = await request(app)
                .put(`/api/devices/${id}`)
                .set('Authorization', `Bearer ${token}`)
                .send({ name: 'New-Name', status: 'online' });
            expect(res.status).toBe(200);
            expect(res.body.data.name).toBe('New-Name');
            expect(res.body.data.status).toBe('online');
        });

        test('DELETE /api/devices/:id deletes device', async () => {
            const created = await request(app)
                .post('/api/devices')
                .set('Authorization', `Bearer ${token}`)
                .send({ name: 'To-Delete' });
            const id = created.body?.data?.id;
            const res = await request(app)
                .delete(`/api/devices/${id}`)
                .set('Authorization', `Bearer ${token}`);
            expect(res.status).toBe(200);
        });

        test('GET /api/devices sort: IP رقمي وليس نصي، واسم/حقل غير مسموح يُرفض', async () => {
            const tag = Date.now();
            const rows = [
                { name: `Sort-${tag}-Z`, ip_address: '10.0.0.10' },
                { name: `Sort-${tag}-A`, ip_address: '10.0.0.2' },
                { name: `Sort-${tag}-M`, ip_address: '10.0.0.1' },
            ];
            const ids = [];
            try {
                for (const row of rows) {
                    const created = await request(app)
                        .post('/api/devices')
                        .set('Authorization', `Bearer ${token}`)
                        .send(row);
                    expect(created.status).toBe(201);
                    ids.push(created.body.data.id);
                }

                const byIpAsc = await request(app)
                    .get(`/api/devices?search=Sort-${tag}&all=true&sort_by=ip&sort_dir=asc`)
                    .set('Authorization', `Bearer ${token}`);
                expect(byIpAsc.status).toBe(200);
                expect(byIpAsc.body.data.items.map((d) => d.ip_address)).toEqual(['10.0.0.1', '10.0.0.2', '10.0.0.10']);

                const byIpDesc = await request(app)
                    .get(`/api/devices?search=Sort-${tag}&all=true&sort_by=ip&sort_dir=desc`)
                    .set('Authorization', `Bearer ${token}`);
                expect(byIpDesc.body.data.items.map((d) => d.ip_address)).toEqual(['10.0.0.10', '10.0.0.2', '10.0.0.1']);

                const byName = await request(app)
                    .get(`/api/devices?search=Sort-${tag}&all=true&sort_by=name&sort_dir=asc`)
                    .set('Authorization', `Bearer ${token}`);
                expect(byName.body.data.items.map((d) => d.name)).toEqual([
                    `Sort-${tag}-A`, `Sort-${tag}-M`, `Sort-${tag}-Z`,
                ]);

                const rejected = await request(app)
                    .get('/api/devices?sort_by=not_allowed')
                    .set('Authorization', `Bearer ${token}`);
                expect(rejected.status).toBe(400);
            } finally {
                if (ids.length) await query('DELETE FROM devices WHERE id = ANY($1)', [ids]);
            }
        });

        test('technician can add a pending device but cannot delete devices (RBAC)', async () => {
            const { token: techToken } = await createAuthenticatedUser({ role: 'technician', prefix: 'dev' });
            let createdId = null;
            try {
                const createRes = await request(app)
                    .post('/api/devices')
                    .set('Authorization', `Bearer ${techToken}`)
                    .send({ name: 'Tech-Added-For-Approval' });
                expect(createRes.status).toBe(201);
                expect(createRes.body.data.approval_status).toBe('pending');
                createdId = createRes.body.data.id;

                const deleteRes = await request(app)
                    .delete(`/api/devices/${createdId}`)
                    .set('Authorization', `Bearer ${techToken}`);
                expect(deleteRes.status).toBe(403);
            } finally {
                if (createdId) await query('DELETE FROM devices WHERE id = $1', [createdId]);
            }
        });
    });

    describe('Extended device fields (model/serial/MAC/installation/location source)', () => {
        let token;
        let techUserId;

        beforeAll(async () => {
            ({ token } = await createAuthenticatedUser({ role: 'admin', prefix: 'devx' }));
            // فني حقيقي لاختبار اسم المركّب
            const tech = await createAuthenticatedUser({ role: 'technician', prefix: 'devx' });
            const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${tech.token}`);
            techUserId = me.body?.data?.id;
        });

        test('POST creates device with full extended data + GPS location source', async () => {
            const res = await request(app)
                .post('/api/devices')
                .set('Authorization', `Bearer ${token}`)
                .send({
                    name: 'AP-Campus-North',
                    device_type: 'access_point',
                    model: 'hAP ac²',
                    manufacturer: 'MikroTik',
                    serial_number: 'HEE8-TEST-0001',
                    mac_address: 'AA:BB:CC:DD:EE:FF',
                    ip_address: '10.10.0.5',
                    location_lat: 24.7136,
                    location_lng: 46.6753,
                    coordinate_source: 'gps',
                    gps_accuracy: 8.5,
                    installed_at: '2026-09-01T00:00:00.000Z',
                    installed_by: techUserId,
                    accessories: 'شاحن وقاعدة تثبيت وبراغي',
                    cable_length_m: 35.5,
                    notes: 'تركيب مبنى الشمال',
                });
            expect(res.status).toBe(201);
            const d = res.body.data;
            expect(d.model).toBe('hAP ac²');
            expect(d.manufacturer).toBe('MikroTik');
            expect(d.serial_number).toBe('HEE8-TEST-0001');
            expect(d.mac_address).toBe('AA:BB:CC:DD:EE:FF');
            expect(d.coordinate_source).toBe('gps');
            expect(d.gps_accuracy).toBeCloseTo(8.5);
            expect(d.installed_by).toBe(techUserId);
            expect(d.accessories).toBe('شاحن وقاعدة تثبيت وبراغي');
            expect(Number(d.cable_length_m)).toBeCloseTo(35.5);

            // GET /:id يُرجع اسم الفني المركّب
            const one = await request(app)
                .get(`/api/devices/${d.id}`)
                .set('Authorization', `Bearer ${token}`);
            expect(one.status).toBe(200);
            expect(one.body.data.installed_by_name).toContain('Test technician');
        });

        test('POST returns 400 for invalid MAC address', async () => {
            const res = await request(app)
                .post('/api/devices')
                .set('Authorization', `Bearer ${token}`)
                .send({ name: 'Bad-MAC', mac_address: 'ZZ:BB:CC:DD:EE:FF' });
            expect(res.status).toBe(400);
            expect(res.body.error).toMatch(/MAC/);
        });

        test('POST returns 400 for invalid coordinate_source', async () => {
            const res = await request(app)
                .post('/api/devices')
                .set('Authorization', `Bearer ${token}`)
                .send({ name: 'Bad-Source', coordinate_source: 'telepathy' });
            expect(res.status).toBe(400);
        });

        test('POST returns 400 for invalid installed_at date', async () => {
            const res = await request(app)
                .post('/api/devices')
                .set('Authorization', `Bearer ${token}`)
                .send({ name: 'Bad-Date', installed_at: 'not-a-date' });
            expect(res.status).toBe(400);
        });

        test('coordinate_source defaults to manual without GPS accuracy, gps with it', async () => {
            const manual = await request(app)
                .post('/api/devices')
                .set('Authorization', `Bearer ${token}`)
                .send({ name: 'Src-Manual', location_lat: 24.7, location_lng: 46.6 });
            expect(manual.body.data.coordinate_source).toBe('manual');

            const gps = await request(app)
                .post('/api/devices')
                .set('Authorization', `Bearer ${token}`)
                .send({ name: 'Src-GPS', location_lat: 24.7, location_lng: 46.6, gps_accuracy: 15 });
            expect(gps.body.data.coordinate_source).toBe('gps');
        });

        test('search finds device by serial number', async () => {
            const res = await request(app)
                .get('/api/devices?search=HEE8-TEST-0001')
                .set('Authorization', `Bearer ${token}`);
            expect(res.status).toBe(200);
            expect(res.body.data.items.length).toBeGreaterThanOrEqual(1);
            expect(res.body.data.items.some((d) => d.serial_number === 'HEE8-TEST-0001')).toBe(true);
        });

        test('search finds device by MAC', async () => {
            const res = await request(app)
                .get('/api/devices?search=AA:BB:CC:DD:EE:FF')
                .set('Authorization', `Bearer ${token}`);
            expect(res.status).toBe(200);
            expect(res.body.data.items.some((d) => d.name === 'AP-Campus-North')).toBe(true);
        });

        test('coordinate_source filter returns only matching devices', async () => {
            const res = await request(app)
                .get('/api/devices?coordinate_source=gps')
                .set('Authorization', `Bearer ${token}`);
            expect(res.status).toBe(200);
            expect(res.body.data.items.length).toBeGreaterThanOrEqual(1);
            expect(res.body.data.items.every((d) => d.coordinate_source === 'gps')).toBe(true);
        });

        // FEATURE: "المركبة هذا الشهر" — الفلتر والعدّاد وبيان الداشبورد يتفقون ويحترمون الشبكة
        test('installed_this_month filter, count endpoint and dashboard field agree', async () => {
            const site = await query(
                `INSERT INTO sites (name, location, created_at) VALUES ($1, $2, NOW()) RETURNING id`,
                ['شبكة اختبار الشهرية', 'اختبار']
            );
            const siteId = site.rows[0].id;
            const nowDevice = await request(app)
                .post('/api/devices')
                .set('Authorization', `Bearer ${token}`)
                .send({ name: 'Monthly-Now', site_id: siteId, installed_at: new Date().toISOString() });
            await request(app)
                .post('/api/devices')
                .set('Authorization', `Bearer ${token}`)
                .send({ name: 'Monthly-Old', site_id: siteId, installed_at: '2020-01-15T00:00:00.000Z' });
            expect(nowDevice.status).toBe(201);

            const list = await request(app)
                .get(`/api/devices?device_filter=installed_this_month&site_id=${siteId}`)
                .set('Authorization', `Bearer ${token}`);
            expect(list.status).toBe(200);
            const names = list.body.data.items.map((d) => d.name);
            expect(names).toContain('Monthly-Now');
            expect(names).not.toContain('Monthly-Old');

            const count = await request(app)
                .get(`/api/devices/monthly-installs/count?site_id=${siteId}`)
                .set('Authorization', `Bearer ${token}`);
            expect(count.status).toBe(200);
            expect(count.body.data.count).toBe(1);

            const dashboard = await request(app)
                .get(`/api/reports/dashboard?site_id=${siteId}`)
                .set('Authorization', `Bearer ${token}`);
            expect(dashboard.status).toBe(200);
            expect(dashboard.body.data.devices.installed_this_month).toBe(1);
        });
        test('device_filter=duplicates returns devices sharing MAC/IP/serial', async () => {
            const a = await request(app).post('/api/devices').set('Authorization', `Bearer ${token}`).send({ name: 'Dup-A', mac_address: 'AA:BB:CC:11:22:33', ip_address: '10.90.0.10', serial_number: 'SN-DUP-1' });
            const b = await request(app).post('/api/devices').set('Authorization', `Bearer ${token}`).send({ name: 'Dup-B', mac_address: 'aa-bb-cc-11-22-33', ip_address: '10.90.0.11', serial_number: 'SN-DUP-2' });
            const c = await request(app).post('/api/devices').set('Authorization', `Bearer ${token}`).send({ name: 'Dup-C', mac_address: '00:11:22:33:44:55', ip_address: '10.90.0.10', serial_number: 'SN-DUP-3' });
            const d = await request(app).post('/api/devices').set('Authorization', `Bearer ${token}`).send({ name: 'Unique-D', mac_address: '00:11:22:33:44:66', ip_address: '10.90.0.99', serial_number: 'SN-UNIQ-1' });
            expect(a.status).toBe(201); expect(b.status).toBe(201); expect(c.status).toBe(201); expect(d.status).toBe(201);

            const res = await request(app)
                .get('/api/devices?device_filter=duplicates&all=true')
                .set('Authorization', `Bearer ${token}`);
            expect(res.status).toBe(200);
            const names = res.body.data.items.map((x) => x.name);
            expect(names).toContain('Dup-A');
            expect(names).toContain('Dup-B');
            expect(names).toContain('Dup-C');
            expect(names).not.toContain('Unique-D');
        });

        // FEATURE: شارة "جديد" — تُحسب من أول ظهور وتبقى 7 أيام ثم تختفي تلقائياً
        test('is_new flag is true on first appearance and false after 7 days', async () => {
            const created = await request(app)
                .post('/api/devices')
                .set('Authorization', `Bearer ${token}`)
                .send({ name: 'New-Badge-Device' });
            const id = created.body.data.id;

            const fresh = await request(app)
                .get(`/api/devices/${id}`)
                .set('Authorization', `Bearer ${token}`);
            expect(fresh.status).toBe(200);
            expect(fresh.body.data.is_new).toBe(true);
            expect(fresh.body.data.new_until).not.toBeNull();

            await query(`UPDATE devices SET neighbor_matched_at = NOW() - INTERVAL '8 days' WHERE id = $1`, [id]);
            const old = await request(app)
                .get(`/api/devices/${id}`)
                .set('Authorization', `Bearer ${token}`);
            expect(old.body.data.is_new).toBe(false);
        });

        test('PUT without installed_at keeps the original installation date', async () => {
            const created = await request(app)
                .post('/api/devices')
                .set('Authorization', `Bearer ${token}`)
                .send({ name: 'Keep-Install-Date', installed_at: '2026-08-15T00:00:00.000Z' });
            const res = await request(app)
                .put(`/api/devices/${created.body.data.id}`)
                .set('Authorization', `Bearer ${token}`)
                .send({ notes: 'صيانة عادية بدون تغيير التاريخ' });
            expect(res.status).toBe(200);
            expect(new Date(res.body.data.installed_at).toISOString().slice(0, 10)).toBe('2026-08-15');
        });

        test('PUT updates extended fields (model + installed_at + accessories/cable)', async () => {
            const created = await request(app)
                .post('/api/devices')
                .set('Authorization', `Bearer ${token}`)
                .send({ name: 'Ext-Update' });
            const id = created.body?.data?.id;
            const res = await request(app)
                .put(`/api/devices/${id}`)
                .set('Authorization', `Bearer ${token}`)
                .send({ model: 'RB4011', installed_at: '2026-08-15T00:00:00.000Z', accessories: 'شاحن إضافي', cable_length_m: 12 });
            expect(res.status).toBe(200);
            expect(res.body.data.model).toBe('RB4011');
            expect(new Date(res.body.data.installed_at).getUTCDate()).toBe(15);
            expect(res.body.data.accessories).toBe('شاحن إضافي');
            expect(Number(res.body.data.cable_length_m)).toBe(12);
        });

        test('POST/PUT return 400 for negative cable length', async () => {
            const createRes = await request(app)
                .post('/api/devices')
                .set('Authorization', `Bearer ${token}`)
                .send({ name: 'Bad-Cable', cable_length_m: -5 });
            expect(createRes.status).toBe(400);
        });

        test('list includes installed_by_name for joined installer', async () => {
            const res = await request(app)
                .get('/api/devices?search=AP-Campus-North')
                .set('Authorization', `Bearer ${token}`);
            expect(res.status).toBe(200);
            const item = res.body.data.items[0];
            expect(item.installed_by_name).toContain('Test technician');
        });
    });
});

describe('طفت اليوم ←→ الصيانة (وسم + تأكيد + فلاتر + عرض كامل)', () => {
    let token;
    let techToken;
    const suffix = Date.now();

    beforeAll(async () => {
        ({ token } = await createAuthenticatedUser({ role: 'admin', prefix: 'offtoday' }));
        ({ token: techToken } = await createAuthenticatedUser({ role: 'technician', prefix: 'offtech' }));
    });

    test('أول انقطاع يُوسم، والعودة تُبقي الوسم وتجعل الجهاز مرشحاً للصيانة', async () => {
        const created = await request(app)
            .post('/api/devices')
            .set('Authorization', `Bearer ${token}`)
            .send({ name: `OfflineToday-${suffix}`, status: 'online' });
        expect(created.status).toBe(201);
        const id = created.body.data.id;
        expect(created.body.data.offline_since).toBeNull();
        expect(created.body.data.maintenance_at).toBeNull();

        const off = await request(app)
            .put(`/api/devices/${id}`)
            .set('Authorization', `Bearer ${token}`)
            .send({ status: 'offline' });
        expect(off.status).toBe(200);
        expect(off.body.data.offline_since).not.toBeNull();

        const back = await request(app)
            .put(`/api/devices/${id}`)
            .set('Authorization', `Bearer ${token}`)
            .send({ status: 'online' });
        expect(back.status).toBe(200);
        expect(back.body.data.offline_since).toBe(off.body.data.offline_since);
        expect(back.body.data.maintenance_at).toBeNull();

        const one = await request(app)
            .get(`/api/devices/${id}`)
            .set('Authorization', `Bearer ${token}`);
        expect(one.status).toBe(200);
        expect(one.body.data.maintenance_candidate).toBe(true);

        const today = await request(app)
            .get('/api/devices?device_filter=offline_today&all=true')
            .set('Authorization', `Bearer ${token}`);
        expect(today.body.data.items.some((d) => d.id === id)).toBe(true);

        const maintenance = await request(app)
            .get('/api/devices?device_filter=maintenance_today&all=true')
            .set('Authorization', `Bearer ${token}`);
        expect(maintenance.body.data.items.some((d) => d.id === id)).toBe(false);
    });

    test('جهاز يُنشأ غير متصل يُوسم تلقائياً ويظهر عليه زر تأكيد الصيانة', async () => {
        const created = await request(app)
            .post('/api/devices')
            .set('Authorization', `Bearer ${token}`)
            .send({ name: `PlainOffline-${suffix}`, status: 'offline' });
        expect(created.status).toBe(201);
        const id = created.body.data.id;
        expect(created.body.data.offline_since).not.toBeNull();

        const one = await request(app)
            .get(`/api/devices/${id}`)
            .set('Authorization', `Bearer ${token}`);
        expect(one.body.data.maintenance_candidate).toBe(true);

        const confirmed = await request(app)
            .post(`/api/devices/${id}/confirm-maintenance`)
            .set('Authorization', `Bearer ${token}`);
        expect(confirmed.status).toBe(200);
        expect(confirmed.body.data.status).toBe('offline');
        expect(confirmed.body.data.maintenance_at).not.toBeNull();
    });

    test('تجاهل الصيانة يخفي الأزرار فقط، ويعودان عند انقطاع جديد', async () => {
        const created = await request(app)
            .post('/api/devices')
            .set('Authorization', `Bearer ${token}`)
            .send({ name: `IgnoreMaint-${suffix}`, status: 'online' });
        expect(created.status).toBe(201);
        const id = created.body.data.id;

        const off = await request(app)
            .put(`/api/devices/${id}`)
            .set('Authorization', `Bearer ${token}`)
            .send({ status: 'offline' });
        expect(off.status).toBe(200);
        const marker = off.body.data.offline_since;
        expect(marker).not.toBeNull();

        let one = await request(app)
            .get(`/api/devices/${id}`)
            .set('Authorization', `Bearer ${token}`);
        expect(one.body.data.maintenance_candidate).toBe(true);

        const ignored = await request(app)
            .post(`/api/devices/${id}/ignore-maintenance`)
            .set('Authorization', `Bearer ${token}`);
        expect(ignored.status).toBe(200);
        expect(ignored.body.data.status).toBe('offline');
        expect(ignored.body.data.maintenance_at).toBeNull();
        expect(ignored.body.data.offline_since).toBe(marker);
        expect(ignored.body.data.offline_ignored_at).not.toBeNull();

        one = await request(app)
            .get(`/api/devices/${id}`)
            .set('Authorization', `Bearer ${token}`);
        expect(one.body.data.maintenance_candidate).toBe(false);

        // التأكيد مرفوض بعد التجاهل
        const blocked = await request(app)
            .post(`/api/devices/${id}/confirm-maintenance`)
            .set('Authorization', `Bearer ${token}`);
        expect(blocked.status).toBe(409);

        // انقطاع جديد (متصل ثم غير متصل) يُعيد الأزرار
        await request(app)
            .put(`/api/devices/${id}`)
            .set('Authorization', `Bearer ${token}`)
            .send({ status: 'online' });
        const reoff = await request(app)
            .put(`/api/devices/${id}`)
            .set('Authorization', `Bearer ${token}`)
            .send({ status: 'offline' });
        expect(reoff.body.data.offline_ignored_at).toBeNull();

        one = await request(app)
            .get(`/api/devices/${id}`)
            .set('Authorization', `Bearer ${token}`);
        expect(one.body.data.maintenance_candidate).toBe(true);
    });

    test('تأكيد الصيانة: admin فقط، 409 للتكرار، 404 لجهاز غير موجود، وتحديث الفلاتر', async () => {
        const created = await request(app)
            .post('/api/devices')
            .set('Authorization', `Bearer ${token}`)
            .send({ name: `ConfirmMaint-${suffix}`, status: 'online' });
        expect(created.status).toBe(201);
        const id = created.body.data.id;
        await request(app)
            .put(`/api/devices/${id}`)
            .set('Authorization', `Bearer ${token}`)
            .send({ status: 'offline' });
        await request(app)
            .put(`/api/devices/${id}`)
            .set('Authorization', `Bearer ${token}`)
            .send({ status: 'online' });

        const denied = await request(app)
            .post(`/api/devices/${id}/confirm-maintenance`)
            .set('Authorization', `Bearer ${techToken}`);
        expect(denied.status).toBe(403);

        const missing = await request(app)
            .post('/api/devices/999999/confirm-maintenance')
            .set('Authorization', `Bearer ${token}`);
        expect(missing.status).toBe(404);

        const confirmed = await request(app)
            .post(`/api/devices/${id}/confirm-maintenance`)
            .set('Authorization', `Bearer ${token}`);
        expect(confirmed.status).toBe(200);
        // FEATURE: تأكيد الصيانة لا يلمس حالة الاتصال الحقيقية
        expect(confirmed.body.data.status).toBe('online');
        expect(confirmed.body.data.maintenance_at).not.toBeNull();
        expect(confirmed.body.data.offline_since).toBeNull();

        const one = await request(app)
            .get(`/api/devices/${id}`)
            .set('Authorization', `Bearer ${token}`);
        expect(one.body.data.maintenance_candidate).toBe(false);

        const again = await request(app)
            .post(`/api/devices/${id}/confirm-maintenance`)
            .set('Authorization', `Bearer ${token}`);
        expect(again.status).toBe(409);

        const today = await request(app)
            .get('/api/devices?device_filter=offline_today&all=true')
            .set('Authorization', `Bearer ${token}`);
        expect(today.body.data.items.some((d) => d.id === id)).toBe(false);

        const maintenance = await request(app)
            .get('/api/devices?device_filter=maintenance_today&all=true')
            .set('Authorization', `Bearer ${token}`);
        expect(maintenance.body.data.items.some((d) => d.id === id)).toBe(true);
    });

    test('?all=true يعيد كل المطابقين بلا سقف 100', async () => {
        const tag = `AllDevices-${suffix}`;
        await query(
            `INSERT INTO devices (name, status)
             SELECT $1 || '-' || g, 'offline' FROM generate_series(1, 105) g`,
            [tag]
        );
        try {
            const res = await request(app)
                .get(`/api/devices?search=${tag}&all=true`)
                .set('Authorization', `Bearer ${token}`);
            expect(res.status).toBe(200);
            expect(res.body.data.items.length).toBeGreaterThan(100);
            expect(res.body.data.items.length).toBe(res.body.data.pagination.total);
            expect(res.body.data.pagination).toMatchObject({ page: 1, pages: 1, all: true });
        } finally {
            await query('DELETE FROM devices WHERE name LIKE $1', [`${tag}-%`]);
        }
    });
});

describe('Regression — نموذج الجهاز يرسل null (علّة Invalid value)', () => {
    let token;

    beforeAll(async () => {
        ({ token } = await createAuthenticatedUser({ role: 'admin', prefix: 'nulls' }));
    });

    test('POST with coordinate_source:null + nulls (no location picked) → 201', async () => {
        const res = await request(app)
            .post('/api/devices')
            .set('Authorization', `Bearer ${token}`)
            .send({
                name: 'Null-Location-Device',
                coordinate_source: null,
                gps_accuracy: null,
                location_lat: null,
                location_lng: null,
            });
        expect(res.status).toBe(201);
        expect(res.body.data.coordinate_source).toBe('manual');
    });

    test('PUT clearing location with nulls (إزالة الموقع) → 200 and cleared', async () => {
        const created = await request(app)
            .post('/api/devices')
            .set('Authorization', `Bearer ${token}`)
            .send({ name: 'Clear-Loc', location_lat: 24.7, location_lng: 46.6, coordinate_source: 'gps', gps_accuracy: 10 });
        const id = created.body?.data?.id;
        const res = await request(app)
            .put(`/api/devices/${id}`)
            .set('Authorization', `Bearer ${token}`)
            .send({ location_lat: null, location_lng: null, coordinate_source: null, gps_accuracy: null });
        expect(res.status).toBe(200);
        expect(res.body.data.location_lat).toBeNull();
        expect(res.body.data.coordinate_source).toBeNull();
    });
});
