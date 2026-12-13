const request = require('supertest');
const { app } = require('../src/app');
const { createAuthenticatedUser } = require('./helpers/auth');
const { query } = require('../src/shared/db');

const stamp = () => Date.now() + Math.floor(Math.random() * 100000);

describe('Map Points API', () => {
    describe('Unauthenticated access', () => {
        test('GET /api/map-points returns 401', async () => {
            const res = await request(app).get('/api/map-points');
            expect(res.status).toBe(401);
        });

        test('POST /api/map-points returns 401', async () => {
            const res = await request(app)
                .post('/api/map-points')
                .send({ name: 'test', location_lat: 24.7, location_lng: 46.6 });
            expect(res.status).toBe(401);
        });
    });

    describe('اقتراحات الإحداثيات — كل المقترحات معلّقة حتى الاعتماد', () => {
        let adminToken;
        let techToken;
        let deviceId;
        const pointIds = [];

        const createSuggestion = (token, lat, lng) => request(app)
            .post('/api/map-points')
            .set('Authorization', `Bearer ${token}`)
            .send({ device_id: deviceId, location_lat: lat, location_lng: lng, note: `suggest-${stamp()}` });

        beforeAll(async () => {
            const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'mapadm' });
            const tech = await createAuthenticatedUser({ role: 'technician', prefix: 'maptech' });
            adminToken = admin.token;
            techToken = tech.token;

            const device = await request(app)
                .post('/api/devices')
                .set('Authorization', `Bearer ${adminToken}`)
                .send({ name: `MapSuggestDevice_${stamp()}`, device_type: 'router', status: 'offline' });
            expect(device.status).toBe(201);
            deviceId = device.body.data.id;
        });

        afterAll(async () => {
            if (pointIds.length) {
                await query('DELETE FROM map_points WHERE id = ANY($1::int[])', [pointIds]);
            }
            if (deviceId) {
                await query('DELETE FROM devices WHERE id = $1', [deviceId]);
            }
        });

        test('اقتراح الفني لجهاز يُحفظ pending ولا يغيّر إحداثية الجهاز', async () => {
            const res = await createSuggestion(techToken, 24.7101, 46.6101);
            expect(res.status).toBe(200);
            expect(res.body.data.status).toBe('pending');
            expect(res.body.data.device_id).toBe(deviceId);
            expect(res.body.data.name).toBeTruthy(); // اسم الجهاز يُورَّث تلقائياً
            pointIds.push(res.body.data.id);

            const device = await request(app)
                .get(`/api/devices/${deviceId}`)
                .set('Authorization', `Bearer ${adminToken}`);
            expect(device.body.data.location_lat).toBeNull();
        });

        test('قائمة النقاط تعيد device_site_id لفلترة الشبكة الفعالة (حتى لو site_id فارغ)', async () => {
            const scopedSiteName = `MapScopeSite_${stamp()}`;
            const siteRes = await query('INSERT INTO sites (name) VALUES ($1) RETURNING id', [scopedSiteName]);
            const scopedSiteId = siteRes.rows[0].id;
            let scopedDeviceId = null;
            let scopedPointId = null;
            try {
                const devRes = await request(app)
                    .post('/api/devices')
                    .set('Authorization', `Bearer ${adminToken}`)
                    .send({ name: `MapScopeDevice_${stamp()}`, device_type: 'router', status: 'offline', site_id: scopedSiteId });
                expect(devRes.status).toBe(201);
                scopedDeviceId = devRes.body.data.id;

                const sug = await request(app)
                    .post('/api/map-points')
                    .set('Authorization', `Bearer ${techToken}`)
                    .send({ device_id: scopedDeviceId, location_lat: 24.7303, location_lng: 46.6303 });
                expect(sug.status).toBe(200);
                scopedPointId = sug.body.data.id;

                // محاكاة نقطة قديمة بلا site_id مباشر — الشبكة الفعالة من جهازها
                await query('UPDATE map_points SET site_id = NULL WHERE id = $1', [scopedPointId]);

                const list = await request(app)
                    .get(`/api/map-points?device_id=${scopedDeviceId}&limit=100`)
                    .set('Authorization', `Bearer ${adminToken}`);
                expect(list.status).toBe(200);
                const row = (list.body.data.items || []).find((p) => p.id === scopedPointId);
                expect(row).toBeTruthy();
                expect(row.site_id).toBeNull();
                expect(row.device_site_id).toBe(scopedSiteId);
                expect(row.site_name).toBe(scopedSiteName);
            } finally {
                if (scopedPointId) await query('DELETE FROM map_points WHERE id = $1', [scopedPointId]).catch(() => {});
                if (scopedDeviceId) await query('DELETE FROM devices WHERE id = $1', [scopedDeviceId]).catch(() => {});
                await query('DELETE FROM sites WHERE id = $1', [scopedSiteId]).catch(() => {});
            }
        });

        test('اقتراح المدير نفسه يبقى pending — لا اعتماد تلقائي لأي دور', async () => {
            const res = await createSuggestion(adminToken, 24.7202, 46.6202);
            expect(res.status).toBe(200);
            expect(res.body.data.status).toBe('pending');
            pointIds.push(res.body.data.id);
        });

        test('الفني لا يستطيع اعتماد مقترح (403)', async () => {
            const res = await request(app)
                .post(`/api/map-points/${pointIds[0]}/review`)
                .set('Authorization', `Bearer ${techToken}`)
                .send({ status: 'approved' });
            expect(res.status).toBe(403);
        });

        test('الاعتماد يُثبّت الإحداثية رسمياً على الجهاز', async () => {
            const res = await request(app)
                .post(`/api/map-points/${pointIds[0]}/review`)
                .set('Authorization', `Bearer ${adminToken}`)
                .send({ status: 'approved' });
            expect(res.status).toBe(200);
            expect(res.body.data.status).toBe('approved');
            expect(res.body.message).toMatch(/رسمية/);

            const device = await request(app)
                .get(`/api/devices/${deviceId}`)
                .set('Authorization', `Bearer ${adminToken}`);
            expect(device.body.data.location_lat).toBeCloseTo(24.7101);
            expect(device.body.data.location_lng).toBeCloseTo(46.6101);
            expect(device.body.data.coordinate_source).toBe('suggestion');
        });

        test('الرفض لا يغيّر إحداثية الجهاز المعتمدة', async () => {
            const before = await request(app)
                .get(`/api/devices/${deviceId}`)
                .set('Authorization', `Bearer ${adminToken}`);

            const res = await request(app)
                .post(`/api/map-points/${pointIds[1]}/review`)
                .set('Authorization', `Bearer ${adminToken}`)
                .send({ status: 'rejected' });
            expect(res.status).toBe(200);
            expect(res.body.data.status).toBe('rejected');

            const after = await request(app)
                .get(`/api/devices/${deviceId}`)
                .set('Authorization', `Bearer ${adminToken}`);
            expect(after.body.data.location_lat).toBeCloseTo(before.body.data.location_lat);
            expect(after.body.data.coordinate_source).toBe('suggestion');
        });

        test('فلتر device_id يعيد مقترحات الجهاز فقط', async () => {
            const res = await request(app)
                .get(`/api/map-points?device_id=${deviceId}`)
                .set('Authorization', `Bearer ${adminToken}`);
            expect(res.status).toBe(200);
            expect(res.body.data.items.length).toBe(2);
            expect(res.body.data.items.every((p) => p.device_id === deviceId)).toBe(true);
        });
    });

    describe('تعديل وحذف الإحداثية', () => {
        let adminToken;
        let techToken;
        let deviceId;
        const pointIds = [];

        const createSuggestion = (token, lat, lng) => request(app)
            .post('/api/map-points')
            .set('Authorization', `Bearer ${token}`)
            .send({ device_id: deviceId, location_lat: lat, location_lng: lng });

        beforeAll(async () => {
            const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'mapeditadm' });
            const tech = await createAuthenticatedUser({ role: 'technician', prefix: 'mapedittech' });
            adminToken = admin.token;
            techToken = tech.token;
            const device = await request(app)
                .post('/api/devices')
                .set('Authorization', `Bearer ${adminToken}`)
                .send({ name: `MapEditDevice_${stamp()}`, device_type: 'router', status: 'offline' });
            expect(device.status).toBe(201);
            deviceId = device.body.data.id;
        });

        afterAll(async () => {
            if (pointIds.length) await query('DELETE FROM map_points WHERE id = ANY($1::int[])', [pointIds]);
            if (deviceId) await query('DELETE FROM devices WHERE id = $1', [deviceId]);
        });

        test('الفني يعدّل مقترحه المعلّق تبقى معلّقة ولا تلمّس إحداثية الجهاز', async () => {
            const created = await createSuggestion(techToken, 24.7401, 46.6401);
            expect(created.status).toBe(200);
            const id = created.body.data.id;
            pointIds.push(id);

            const res = await request(app)
                .put(`/api/map-points/${id}`)
                .set('Authorization', `Bearer ${techToken}`)
                .send({ location_lat: 24.7502, location_lng: 46.6502 });
            expect(res.status).toBe(200);
            expect(res.body.data.status).toBe('pending');
            expect(res.body.data.location_lat).toBeCloseTo(24.7502);

            const device = await request(app)
                .get(`/api/devices/${deviceId}`)
                .set('Authorization', `Bearer ${adminToken}`);
            expect(device.body.data.location_lat).toBeNull();
        });

        test('الفني لا يعدّل مقترحاً لغيره (403)', async () => {
            const created = await createSuggestion(adminToken, 24.7603, 46.6603);
            expect(created.status).toBe(200);
            pointIds.push(created.body.data.id);

            const res = await request(app)
                .put(`/api/map-points/${created.body.data.id}`)
                .set('Authorization', `Bearer ${techToken}`)
                .send({ location_lat: 24.9999, location_lng: 46.9999 });
            expect(res.status).toBe(403);
        });

        test('الفني لا يحذف مقترحاً لغيره (403)، والمدير يحذفه (200)', async () => {
            const id = pointIds[1];
            const blocked = await request(app)
                .delete(`/api/map-points/${id}`)
                .set('Authorization', `Bearer ${techToken}`);
            expect(blocked.status).toBe(403);

            const removed = await request(app)
                .delete(`/api/map-points/${id}`)
                .set('Authorization', `Bearer ${adminToken}`);
            expect(removed.status).toBe(200);

            const after = await request(app)
                .get(`/api/map-points/${id}`)
                .set('Authorization', `Bearer ${adminToken}`);
            expect(after.status).toBe(404);
        });
    });

    describe('اختيار الشبكة عند رفع جهاز أو اقتراح إحداثية', () => {
        let adminToken;
        let techToken;
        let siteAId;
        let siteBId;
        let siteBName;
        let deviceId;
        const pointIds = [];

        beforeAll(async () => {
            const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'mapsiteadm' });
            const tech = await createAuthenticatedUser({ role: 'technician', prefix: 'mapsitetech' });
            adminToken = admin.token;
            techToken = tech.token;

            const siteA = await query(
                'INSERT INTO sites (name, is_active) VALUES ($1, true) RETURNING id',
                [`MapSiteA_${stamp()}`]
            );
            const siteB = await query(
                'INSERT INTO sites (name, is_active) VALUES ($1, true) RETURNING id, name',
                [`MapSiteB_${stamp()}`]
            );
            siteAId = siteA.rows[0].id;
            siteBId = siteB.rows[0].id;
            siteBName = siteB.rows[0].name;
        });

        afterAll(async () => {
            if (pointIds.length) await query('DELETE FROM map_points WHERE id = ANY($1::int[])', [pointIds]);
            if (deviceId) await query('DELETE FROM devices WHERE id = $1', [deviceId]);
            if (siteAId) await query('DELETE FROM sites WHERE id = $1', [siteAId]);
            if (siteBId) await query('DELETE FROM sites WHERE id = $1', [siteBId]);
        });

        test('رفع جهاز من الخريطة يحفظ الشبكة المختارة', async () => {
            const res = await request(app)
                .post('/api/devices')
                .set('Authorization', `Bearer ${adminToken}`)
                .send({
                    name: `MapSiteDevice_${stamp()}`,
                    device_type: 'router',
                    status: 'offline',
                    site_id: siteAId,
                    coordinate_source: 'manual',
                });
            expect(res.status).toBe(201);
            expect(res.body.data.site_id).toBe(siteAId);
            deviceId = res.body.data.id;
        });

        test('اقتراح الإحداثية يحفظ الشبكة حتى لو اختلفت عن شبكة الجهاز', async () => {
            const res = await request(app)
                .post('/api/map-points')
                .set('Authorization', `Bearer ${techToken}`)
                .send({
                    device_id: deviceId,
                    site_id: siteBId,
                    location_lat: 24.7804,
                    location_lng: 46.6804,
                    note: `site-suggest-${stamp()}`,
                });
            expect(res.status).toBe(200);
            expect(res.body.data.status).toBe('pending');
            expect(res.body.data.site_id).toBe(siteBId);
            pointIds.push(res.body.data.id);

            const found = await request(app)
                .get(`/api/map-points/${res.body.data.id}`)
                .set('Authorization', `Bearer ${adminToken}`);
            expect(found.body.data.site_name).toBe(siteBName);
        });

        test('اعتماد المقترح ينقل الجهاز إلى الشبكة المختارة مع الإحداثية', async () => {
            const res = await request(app)
                .post(`/api/map-points/${pointIds[0]}/review`)
                .set('Authorization', `Bearer ${adminToken}`)
                .send({ status: 'approved' });
            expect(res.status).toBe(200);

            const device = await request(app)
                .get(`/api/devices/${deviceId}`)
                .set('Authorization', `Bearer ${adminToken}`);
            expect(device.body.data.site_id).toBe(siteBId);
            expect(device.body.data.location_lat).toBeCloseTo(24.7804);
            expect(device.body.data.coordinate_source).toBe('suggestion');
        });

        test('فلتر site_id يعيد المقترح في الشبكة المختارة فقط', async () => {
            const inB = await request(app)
                .get(`/api/map-points?site_id=${siteBId}&device_id=${deviceId}`)
                .set('Authorization', `Bearer ${adminToken}`);
            expect(inB.status).toBe(200);
            expect(inB.body.data.items.some((p) => p.id === pointIds[0])).toBe(true);

            const inA = await request(app)
                .get(`/api/map-points?site_id=${siteAId}&device_id=${deviceId}`)
                .set('Authorization', `Bearer ${adminToken}`);
            expect(inA.status).toBe(200);
            expect(inA.body.data.items.some((p) => p.id === pointIds[0])).toBe(false);
        });
    });
});
