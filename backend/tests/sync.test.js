/**
 * اختبارات مزامنة التبويبات (Task 16)
 * ------------------------------------
 * يغطي الشكوى الأساسية: "أحفظ جهاز ولا يظهر" — كل مساحة عرض
 * (تبويب الأجهزة / الخريطة / الداشبورد) يجب أن تعكس نفس البيانات.
 */
/* global jest */
const request = require('supertest');
const { app } = require('../src/app');
const { query } = require('../src/shared/db');
const mikrotik = require('../src/modules/devices/mikrotik.service');
const { createAuthenticatedUser } = require('./helpers/auth');

describe('Cross-tab sync: Devices ↔ Map ↔ Dashboard', () => {
    let adminToken;
    let techToken;
    const suffix = Date.now();

    beforeAll(async () => {
        ({ token: adminToken } = await createAuthenticatedUser({ role: 'admin', prefix: 'sync' }));
        ({ token: techToken } = await createAuthenticatedUser({ role: 'technician', prefix: 'synct' }));
    });

    describe('فلتر has_location (الأجهزة على الخريطة)', () => {
        test('يعيد فقط الأجهزة ذات الإحداثيات ويستبعد غير المواقعية', async () => {
            // جهاز بموقع GPS
            const withLoc = await request(app)
                .post('/api/devices')
                .set('Authorization', `Bearer ${adminToken}`)
                .send({
                    name: `SyncGPS-${suffix}`,
                    location_lat: 24.7136,
                    location_lng: 46.6753,
                    coordinate_source: 'gps',
                    gps_accuracy: 12,
                });
            expect(withLoc.status).toBe(201);

            // جهاز بلا موقع
            const noLoc = await request(app)
                .post('/api/devices')
                .set('Authorization', `Bearer ${adminToken}`)
                .send({ name: `SyncNoLoc-${suffix}` });
            expect(noLoc.status).toBe(201);

            const res = await request(app)
                .get('/api/devices?has_location=true&limit=500')
                .set('Authorization', `Bearer ${adminToken}`);
            expect(res.status).toBe(200);
            const items = res.body.data.items;
            // كل عنصر معاد يجب أن يحمل إحداثيات
            for (const d of items) {
                expect(d.location_lat).not.toBeNull();
                expect(d.location_lng).not.toBeNull();
            }
            // كلاهما موجودان في القائمة الكاملة (البحث باللاحقة الفريدة لهذا التشغيل)
            const all = await request(app)
                .get(`/api/devices?search=${suffix}`)
                .set('Authorization', `Bearer ${adminToken}`);
            expect(all.status).toBe(200);
            const names = all.body.data.items.map(d => d.name);
            expect(names).toContain(`SyncGPS-${suffix}`);
            expect(names).toContain(`SyncNoLoc-${suffix}`);
        });

        test('limit=500 مقبول لطلبات الخريطة (كان الحد 100)', async () => {
            const res = await request(app)
                .get('/api/devices?has_location=true&limit=500')
                .set('Authorization', `Bearer ${techToken}`);
            expect(res.status).toBe(200);
        });

        test('limit فوق 500 مقبول (سقف الأجهزة أُزيل)', async () => {
            const res = await request(app)
                .get('/api/devices?limit=501')
                .set('Authorization', `Bearer ${adminToken}`);
            expect(res.status).toBe(200);
            expect(res.body.data.pagination.limit).toBe(501);
        });

        test('الفني يقرأ الأجهزة المواقعية (عرض الخريطة لكل الأدوار)', async () => {
            const res = await request(app)
                .get('/api/devices?has_location=true')
                .set('Authorization', `Bearer ${techToken}`);
            expect(res.status).toBe(200);
            expect(Array.isArray(res.body.data.items)).toBe(true);
        });
    });

    describe('الداشبورد يعكس الأجهزة والنقاط (مزامنة العدادات)', () => {
        test('إضافة جهاز بموقع ترفع عدادات devices في /reports/dashboard', async () => {
            const before = await request(app)
                .get('/api/reports/dashboard')
                .set('Authorization', `Bearer ${adminToken}`);
            expect(before.status).toBe(200);
            const beforeTotal = before.body.data.devices?.total ?? 0;
            const beforeWithLoc = before.body.data.devices?.with_location ?? 0;

            await request(app)
                .post('/api/devices')
                .set('Authorization', `Bearer ${adminToken}`)
                .send({
                    name: `DashDevice-${suffix}`,
                    device_type: 'router',
                    location_lat: 24.8,
                    location_lng: 46.7,
                    coordinate_source: 'manual',
                    status: 'online',
                });

            const after = await request(app)
                .get('/api/reports/dashboard')
                .set('Authorization', `Bearer ${adminToken}`);
            expect(after.body.data.devices.total).toBe(beforeTotal + 1);
            expect(after.body.data.devices.with_location).toBe(beforeWithLoc + 1);
            expect(after.body.data.devices.online).toBeGreaterThanOrEqual(1);
        });

        test('إضافة نقطة ترفع pending، واعتمادها ينقل العدّاد إلى approved', async () => {
            const before = await request(app)
                .get('/api/reports/dashboard')
                .set('Authorization', `Bearer ${adminToken}`);
            const pendBefore = before.body.data.map_points?.find(m => m.status === 'pending')?.count || 0;
            const apprBefore = before.body.data.map_points?.find(m => m.status === 'approved')?.count || 0;

            // الفني يضيف نقطة من الخريطة
            const created = await request(app)
                .post('/api/map-points')
                .set('Authorization', `Bearer ${techToken}`)
                .send({
                    name: `SyncPoint-${suffix}`,
                    location_lat: 24.75,
                    location_lng: 46.72,
                    note: 'من تدفق الخريطة',
                });
            expect(created.status).toBe(200); // الخادم يعيد 200 الافتراضي عند إنشاء النقاط (سلوك قائم)
            const pointId = created.body.data.id;

            const mid = await request(app)
                .get('/api/reports/dashboard')
                .set('Authorization', `Bearer ${adminToken}`);
            const pendMid = mid.body.data.map_points?.find(m => m.status === 'pending')?.count || 0;
            expect(pendMid).toBe(pendBefore + 1);

            // المدير يعتمد → pending يعود، approved يرتفع
            const reviewed = await request(app)
                .post(`/api/map-points/${pointId}/review`)
                .set('Authorization', `Bearer ${adminToken}`)
                .send({ status: 'approved' });
            expect(reviewed.status).toBe(200);

            const after = await request(app)
                .get('/api/reports/dashboard')
                .set('Authorization', `Bearer ${adminToken}`);
            const pendAfter = after.body.data.map_points?.find(m => m.status === 'pending')?.count || 0;
            const apprAfter = after.body.data.map_points?.find(m => m.status === 'approved')?.count || 0;
            expect(pendAfter).toBe(pendBefore);
            expect(apprAfter).toBe(apprBefore + 1);
        });

        test('النقطة المعتمدة تبقى نقطة خريطة ولا تتحول لجهاز (فصل واضح للمفاهيم)', async () => {
            const res = await request(app)
                .get(`/api/devices?search=SyncPoint-${suffix}`)
                .set('Authorization', `Bearer ${adminToken}`);
            expect(res.status).toBe(200);
            expect(res.body.data.items).toHaveLength(0);
        });
    });

    describe('صلاحيات الداشبورد المصلحة', () => {
        test('الفني يصل للداشبورد (كان 403 — وهو يرى الصفحة الرئيسية)', async () => {
            const res = await request(app)
                .get('/api/reports/dashboard')
                .set('Authorization', `Bearer ${techToken}`);
            expect(res.status).toBe(200);
            expect(res.body.data.devices).toBeDefined();
            expect(res.body.data.map_points).toBeDefined();
        });

        test('بدون توكن → 401 كما هو', async () => {
            const res = await request(app).get('/api/reports/dashboard');
            expect(res.status).toBe(401);
        });

        test('أداء الفنيين التفصيلي يبقى محصوراً بالمدير/الدعم', async () => {
            const techRes = await request(app)
                .get('/api/reports/technicians')
                .set('Authorization', `Bearer ${techToken}`);
            expect(techRes.status).toBe(403);

            const adminRes = await request(app)
                .get('/api/reports/technicians')
                .set('Authorization', `Bearer ${adminToken}`);
            expect(adminRes.status).toBe(200);
        });
    });

    describe('تدفق "حفظ جهاز من الخريطة" (الشكوى الأصلية)', () => {
        test('جهاز محفوظ بإحداثيات من الخريطة يظهر في بحث تبويب الأجهزة فوراً', async () => {
            const created = await request(app)
                .post('/api/devices')
                .set('Authorization', `Bearer ${adminToken}`)
                .send({
                    name: `FromMap-${suffix}`,
                    device_type: 'access_point',
                    notes: 'أضيف من نموذج الخريطة',
                    location_lat: 24.77,
                    location_lng: 46.74,
                    coordinate_source: 'manual',
                    status: 'offline',
                });
            expect(created.status).toBe(201);

            // نفس ما يفعله تبويب الأجهزة: بحث بالاسم
            const found = await request(app)
                .get(`/api/devices?search=FromMap-${suffix}`)
                .set('Authorization', `Bearer ${adminToken}`);
            expect(found.status).toBe(200);
            expect(found.body.data.items).toHaveLength(1);
            expect(found.body.data.items[0].name).toBe(`FromMap-${suffix}`);
            expect(found.body.data.items[0].coordinate_source).toBe('manual');

            // ويظهر ضمن الأجهزة المواقعية على الخريطة
            const onMap = await request(app)
                .get('/api/devices?has_location=true&limit=500')
                .set('Authorization', `Bearer ${adminToken}`);
            const mapNames = onMap.body.data.items.map(d => d.name);
            expect(mapNames).toContain(`FromMap-${suffix}`);
        });
    });

    describe('اكتشاف MikroTik ↔ وسم "طفت اليوم"', () => {
        test('الانقطاع يُوسم، العودة تُبقي الوسم، والصيانة لا تتحول إلى offline', async () => {
            const mac = '11:22:33:44:55:66';
            // وسام الاختبار قديمة من تشغيل سابق — تُزال حتى لا يُحدَّث الجهاز الخطأ
            await query('DELETE FROM devices WHERE UPPER(mac_address) = $1', [mac]);
            const router = await request(app)
                .post('/api/devices')
                .set('Authorization', `Bearer ${adminToken}`)
                .send({
                    name: `SyncRouter-${suffix}`,
                    ip_address: '10.255.255.2',
                    is_mikrotik_linked: true,
                    mikrotik_password: 'mock',
                    status: 'online',
                });
            expect(router.status).toBe(201);

            const device = await request(app)
                .post('/api/devices')
                .set('Authorization', `Bearer ${adminToken}`)
                .send({ name: `SyncDiscovered-${suffix}`, mac_address: mac, status: 'online' });
            expect(device.status).toBe(201);
            const id = device.body.data.id;
            await query(
                `UPDATE devices SET discovery_source = 'neighbor', status = 'online', offline_since = NULL
                 WHERE id = $1`,
                [id]
            );

            const spy = jest.spyOn(mikrotik, 'fetchDiscoveryData');
            try {
                // لا ظهور → يُعلَّم الانقطاع ويُوسم اليوم
                spy.mockResolvedValue({ entries: [], errors: [] });
                const offSync = await request(app)
                    .post('/api/devices/discovery/sync')
                    .set('Authorization', `Bearer ${adminToken}`);
                expect(offSync.status).toBe(200);
                const afterOff = await request(app)
                    .get(`/api/devices/${id}`)
                    .set('Authorization', `Bearer ${adminToken}`);
                expect(afterOff.body.data.status).toBe('offline');
                expect(afterOff.body.data.offline_since).not.toBeNull();

                // ظهور مجدد → يعود للاتصال لكن الوسم باقٍ ومرشح الصيانة ظاهر
                spy.mockResolvedValue({
                    entries: [{ mac, ip: '10.10.0.9', hostname: 'sync-ap', interface: 'ether1', source: 'neighbor' }],
                    errors: [],
                });
                const backSync = await request(app)
                    .post('/api/devices/discovery/sync')
                    .set('Authorization', `Bearer ${adminToken}`);
                expect(backSync.status).toBe(200);
                const afterBack = await request(app)
                    .get(`/api/devices/${id}`)
                    .set('Authorization', `Bearer ${adminToken}`);
                expect(afterBack.body.data.status).toBe('online');
                expect(afterBack.body.data.offline_since).toBe(afterOff.body.data.offline_since);
                expect(afterBack.body.data.maintenance_candidate).toBe(true);

                // صيانة مؤكدة → المزامنة تستمر في تتبع الاتصال الحقيقي ولا تلمس وسم الصيانة
                await query(
                    `UPDATE devices SET maintenance_at = NOW(), offline_since = NULL
                     WHERE id = $1`,
                    [id]
                );
                spy.mockResolvedValue({ entries: [], errors: [] });
                const maintSync = await request(app)
                    .post('/api/devices/discovery/sync')
                    .set('Authorization', `Bearer ${adminToken}`);
                expect(maintSync.status).toBe(200);
                const afterMaint = await request(app)
                    .get(`/api/devices/${id}`)
                    .set('Authorization', `Bearer ${adminToken}`);
                expect(afterMaint.body.data.status).toBe('offline');
                expect(afterMaint.body.data.maintenance_at).not.toBeNull();
            } finally {
                spy.mockRestore();
            }
        });
    });

    describe('ربط MikroTik من إعدادات الشبكة', () => {
        test('الشبكة المفعّلة تُستخدم كمصدر للراوتر وتورّث site_id للأجهزة المكتشفة', async () => {
            const host = `site-router-${suffix}.local`;
            const mac = `AA:BB:CC:DD:${String(suffix).slice(-2)}:01`.toUpperCase();
            let siteId = null;
            const spy = jest.spyOn(mikrotik, 'fetchDiscoveryData');
            try {
                const site = await request(app)
                    .post('/api/sites')
                    .set('Authorization', `Bearer ${adminToken}`)
                    .send({
                        name: `SyncSiteRouter-${suffix}`,
                        mikrotik_enabled: true,
                        mikrotik_host: host,
                        mikrotik_port: 8728,
                        mikrotik_username: 'monitor',
                        mikrotik_password: 'mock',
                        mikrotik_mode: 'api',
                    });
                expect(site.status).toBe(201);
                siteId = site.body.data.id;

                await query('DELETE FROM devices WHERE UPPER(mac_address) = $1', [mac]);
                // بقية الراوترات لا تُعيد أجهزة حتى يُنسب الجهاز الجديد إلى شبكة الاختبار بوضوح
                spy.mockImplementation(async (router) => ({
                    entries: router.ip_address === host
                        ? [{ mac, ip: '10.12.0.5', hostname: `site-ap-${suffix}`, interface: 'ether2', source: 'neighbor' }]
                        : [],
                    errors: [],
                }));
                const sync = await request(app)
                    .post('/api/devices/discovery/sync')
                    .set('Authorization', `Bearer ${adminToken}`);
                expect(sync.status).toBe(200);
                expect(spy.mock.calls.some((c) => c[0].ip_address === host)).toBe(true);

                const list = await request(app)
                    .get(`/api/devices?search=site-ap-${suffix}&all=true`)
                    .set('Authorization', `Bearer ${adminToken}`);
                const found = list.body.data.items.find((d) => d.mac_address === mac);
                expect(found).toBeDefined();
                expect(found.site_id).toBe(siteId);
            } finally {
                spy.mockRestore();
                await query('DELETE FROM devices WHERE mac_address = $1', [mac]);
                if (siteId) await query('DELETE FROM sites WHERE id = $1', [siteId]);
            }
        });
    });
});
