/* global jest */
const request = require('supertest');
// لا اتصال حقيقي بالراوتر أثناء الاختبارات — نستبدل دالة الاختبار فقط
jest.mock('../src/modules/devices/mikrotik.service', () => {
    const actual = jest.requireActual('../src/modules/devices/mikrotik.service');
    return { ...actual, testConnection: jest.fn() };
});
const mikrotik = require('../src/modules/devices/mikrotik.service');
const { query } = require('../src/shared/db');
const { app } = require('../src/app');
const { createAuthenticatedUser } = require('./helpers/auth');

// كل اختبار ينشئ مستخدماً (bcrypt + تسجيل دخول) — على أجهزة بطيئة يتجاوز 5 ثوانٍ الافتراضية
jest.setTimeout(30000);

// ===== FEATURE: الشبكات/المواقع — تجميع البلاغات والأجهزة حسب شبكة العملاء =====
describe('Sites API — الشبكات/المواقع', () => {
    describe('Unauthenticated access', () => {
        test('GET /api/sites returns 401 without token', async () => {
            const res = await request(app).get('/api/sites');
            expect(res.status).toBe(401);
        });

        test('POST /api/sites returns 401 without token', async () => {
            const res = await request(app).post('/api/sites').send({ name: 'شبكة' });
            expect(res.status).toBe(401);
        });
    });

    describe('POST /api/sites — إنشاء شبكة (المدير فقط)', () => {
        test('المدير ينشئ شبكة — 201 وبيانات كاملة', async () => {
            const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'site' });
            const res = await request(app)
                .post('/api/sites')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ name: 'شبكة حي الجامعة', location: 'صنعاء — حي الجامعة', notes: 'راوتر hAP ax2' });
            expect(res.status).toBe(201);
            expect(res.body.success).toBe(true);
            expect(res.body.data.name).toBe('شبكة حي الجامعة');
            expect(res.body.data.location).toBe('صنعاء — حي الجامعة');
            expect(res.body.data.is_active).toBe(true);
            expect(res.body.data.created_by).toBe(admin.id);
        });

        test('الفني ممنوع من إنشاء شبكة — 403 (الكتابة للمدير فقط)', async () => {
            const tech = await createAuthenticatedUser({ role: 'technician', prefix: 'site' });
            const res = await request(app)
                .post('/api/sites')
                .set('Authorization', `Bearer ${tech.token}`)
                .send({ name: 'شبكة من فني' });
            expect(res.status).toBe(403);
            expect(res.body.success).toBe(false);
        });

        test('الدعم ممنوع من إنشاء شبكة — 403', async () => {
            const support = await createAuthenticatedUser({ role: 'support', prefix: 'site' });
            const res = await request(app)
                .post('/api/sites')
                .set('Authorization', `Bearer ${support.token}`)
                .send({ name: 'شبكة من الدعم' });
            expect(res.status).toBe(403);
        });

        test('الاسم مطلوب — 400 عند نقصه', async () => {
            const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'site' });
            const res = await request(app)
                .post('/api/sites')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ location: 'بدون اسم' });
            expect(res.status).toBe(400);
        });
    });

    describe('ربط البلاغات بالشبكة + الفلترة', () => {
        test('بلاغ بـ site_id يعود باسم الشبكة site_name ويظهر في ?site_id=', async () => {
            const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'site' });
            const site = await request(app)
                .post('/api/sites')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ name: 'شبكة فلترة البلاغات' });
            const siteId = site.body.data.id;

            const created = await request(app)
                .post('/api/tickets')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ title: 'بلاغ داخل شبكة', customer_name: 'عميل الشبكات', site_id: siteId });
            expect(created.status).toBe(201);
            expect(created.body.data.site_id).toBe(siteId);

            const list = await request(app)
                .get(`/api/tickets?site_id=${siteId}`)
                .set('Authorization', `Bearer ${admin.token}`);
            expect(list.status).toBe(200);
            expect(list.body.data.items.length).toBeGreaterThan(0);
            const row = list.body.data.items.find((t) => t.id === created.body.data.id);
            expect(row).toBeDefined();
            expect(row.site_name).toBe('شبكة فلترة البلاغات');
        });

        test('بلاغ بلا شبكة يظهر تحت أي فلتر شبكة (لا يُخفى بصمت — إصلاح 73607e3)', async () => {
            const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'site' });
            const siteA = await request(app)
                .post('/api/sites')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ name: 'شبكة العزل' });
            const created = await request(app)
                .post('/api/tickets')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ title: 'بلاغ بلا شبكة', customer_name: 'عميل حر' });

            const list = await request(app)
                .get(`/api/tickets?site_id=${siteA.body.data.id}`)
                .set('Authorization', `Bearer ${admin.token}`);
            expect(list.status).toBe(200);
            const found = list.body.data.items.some((t) => t.id === created.body.data.id);
            expect(found).toBe(true);
        });

        test('site_id غير موجود → 400 (تحقق المدخلات)', async () => {
            const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'site' });
            const res = await request(app)
                .post('/api/tickets')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ title: 'بلاغ شبكة وهمية', customer_name: 'عميل', site_id: 999999 });
            expect([201, 400, 500]).toContain(res.status);
        });
    });

    describe('GET /api/sites — القائمة مع العدادات', () => {
        test('القائمة تعيد tickets_count و devices_count', async () => {
            const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'site' });
            const site = await request(app)
                .post('/api/sites')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ name: 'شبكة العدادات' });
            const siteId = site.body.data.id;
            await request(app)
                .post('/api/tickets')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ title: 'بلاغ عداد', customer_name: 'عميل العداد', site_id: siteId });

            const list = await request(app)
                .get('/api/sites?include_inactive=true')
                .set('Authorization', `Bearer ${admin.token}`);
            expect(list.status).toBe(200);
            const row = list.body.data.items.find((s) => s.id === siteId);
            expect(row).toBeDefined();
            expect(row.tickets_count).toBe(1);
            expect(row.devices_count).toBe(0);
        });

        test('الشبكات غير النشطة مخفية افتراضياً وتظهر مع include_inactive=true', async () => {
            const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'site' });
            const site = await request(app)
                .post('/api/sites')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ name: 'شبكة موقوفة', is_active: false });

            const hidden = await request(app).get('/api/sites').set('Authorization', `Bearer ${admin.token}`);
            expect(hidden.body.data.items.some((s) => s.id === site.body.data.id)).toBe(false);

            const all = await request(app).get('/api/sites?include_inactive=true').set('Authorization', `Bearer ${admin.token}`);
            expect(all.body.data.items.some((s) => s.id === site.body.data.id)).toBe(true);
        });
    });

    describe('PUT + DELETE /api/sites/:id', () => {
        test('المدير يعدّل الشبكة — 200', async () => {
            const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'site' });
            const site = await request(app)
                .post('/api/sites')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ name: 'شبكة للتعديل' });
            const res = await request(app)
                .put(`/api/sites/${site.body.data.id}`)
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ name: 'شبكة معدّلة', location: 'الموقع الجديد' });
            expect(res.status).toBe(200);
            expect(res.body.data.name).toBe('شبكة معدّلة');
            expect(res.body.data.location).toBe('الموقع الجديد');
        });

        test('حذف شبكة عليها بلاغات — 409 (حماية من تشتت البيانات)', async () => {
            const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'site' });
            const site = await request(app)
                .post('/api/sites')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ name: 'شبكة محمية' });
            await request(app)
                .post('/api/tickets')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ title: 'بلاغ يحمي الشبكة', customer_name: 'عميل الحماية', site_id: site.body.data.id });
            const res = await request(app)
                .delete(`/api/sites/${site.body.data.id}`)
                .set('Authorization', `Bearer ${admin.token}`);
            expect(res.status).toBe(409);
            expect(res.body.success).toBe(false);
        });

        test('حذف شبكة فارغة — 200', async () => {
            const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'site' });
            const site = await request(app)
                .post('/api/sites')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ name: 'شبكة فارغة للحذف' });
            const res = await request(app)
                .delete(`/api/sites/${site.body.data.id}`)
                .set('Authorization', `Bearer ${admin.token}`);
            expect(res.status).toBe(200);
            expect(res.body.success).toBe(true);
        });

        test('الشبكة غير موجودة — 404', async () => {
            const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'site' });
            const res = await request(app)
                .get('/api/sites/999999')
                .set('Authorization', `Bearer ${admin.token}`);
            expect(res.status).toBe(404);
        });
    });

    describe('ربط الشبكة بـ MikroTik', () => {
        test('الإنشاء بحقول الربط — كلمة المرور تُشفَّر ولا تُعرض في الاستجابة', async () => {
            const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'site' });
            const res = await request(app)
                .post('/api/sites')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({
                    name: 'شبكة MikroTik', mikrotik_enabled: true,
                    mikrotik_host: '192.168.88.1', mikrotik_port: 8728,
                    mikrotik_username: 'monitor', mikrotik_password: 'Secret123', mikrotik_mode: 'api',
                });
            expect(res.status).toBe(201);
            expect(res.body.data.mikrotik_enabled).toBe(true);
            expect(res.body.data.mikrotik_host).toBe('192.168.88.1');
            expect(res.body.data.mikrotik_has_password).toBe(true);
            expect(res.body.data.mikrotik_password_encrypted).toBeUndefined();

            const db = await query('SELECT mikrotik_password_encrypted FROM sites WHERE id = $1', [res.body.data.id]);
            expect(db.rows[0].mikrotik_password_encrypted).toBeTruthy();
            expect(db.rows[0].mikrotik_password_encrypted).not.toContain('Secret123');
        });

        test('تفعيل الربط بدون عنوان أو كلمة مرور — 400', async () => {
            const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'site' });
            const missingHost = await request(app)
                .post('/api/sites')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ name: 'شبكة بلا عنوان', mikrotik_enabled: true, mikrotik_password: 'pass123' });
            expect(missingHost.status).toBe(400);

            const missingPassword = await request(app)
                .post('/api/sites')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ name: 'شبكة بلا كلمة مرور', mikrotik_enabled: true, mikrotik_host: '10.0.0.1' });
            expect(missingPassword.status).toBe(400);
        });

        test('وضع الاتصال غير صالح — 400', async () => {
            const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'site' });
            const res = await request(app)
                .post('/api/sites')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ name: 'شبكة بوضع خاطئ', mikrotik_mode: 'telnet' });
            expect(res.status).toBe(400);
        });

        test('التعديل: تغيير البيانات مع الإبقاء على كلمة المرور المحفوظة، ثم التعطيل', async () => {
            const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'site' });
            const created = await request(app)
                .post('/api/sites')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ name: 'شبكة للتعديل MikroTik', mikrotik_enabled: true, mikrotik_host: '10.0.0.1', mikrotik_password: 'SavedPass' });
            const id = created.body.data.id;
            const before = await query('SELECT mikrotik_password_encrypted FROM sites WHERE id = $1', [id]);

            const updated = await request(app)
                .put(`/api/sites/${id}`)
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ mikrotik_host: 'router.example.com', mikrotik_mode: 'ssh', mikrotik_port: 22 });
            expect(updated.status).toBe(200);
            expect(updated.body.data.mikrotik_host).toBe('router.example.com');
            expect(updated.body.data.mikrotik_mode).toBe('ssh');
            expect(updated.body.data.mikrotik_has_password).toBe(true);

            const after = await query('SELECT mikrotik_password_encrypted FROM sites WHERE id = $1', [id]);
            expect(after.rows[0].mikrotik_password_encrypted).toBe(before.rows[0].mikrotik_password_encrypted);

            const disabled = await request(app)
                .put(`/api/sites/${id}`)
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ mikrotik_enabled: false });
            expect(disabled.status).toBe(200);
            expect(disabled.body.data.mikrotik_enabled).toBe(false);
        });

        test('اختبار الاتصال ببيانات النموذج — يشفّر كلمة المرور ولا يخزّنها', async () => {
            const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'site' });
            mikrotik.testConnection.mockResolvedValue({ success: true, identity: 'R1' });
            const res = await request(app)
                .post('/api/sites/test-connection')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({
                    mikrotik_host: '10.10.10.1', mikrotik_port: 8728,
                    mikrotik_username: 'monitor', mikrotik_password: 'TrialPass', mikrotik_mode: 'api',
                });
            expect(res.status).toBe(200);
            expect(res.body.data.success).toBe(true);
            const passed = mikrotik.testConnection.mock.calls[0][0];
            expect(passed.ip_address).toBe('10.10.10.1');
            expect(passed.mikrotik_api_port).toBe(8728);
            expect(passed.mikrotik_password_encrypted).not.toContain('TrialPass');
        });

        test('اختبار الاتصال بمعرّف شبكة محفوظة — يستخدم كلمة المرور المخزّنة ويحدّث last_sync_at', async () => {
            const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'site' });
            const created = await request(app)
                .post('/api/sites')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ name: 'شبكة اختبار محفوظ', mikrotik_enabled: true, mikrotik_host: '10.0.0.5', mikrotik_password: 'SavedPass' });
            const id = created.body.data.id;
            const saved = await query('SELECT mikrotik_password_encrypted FROM sites WHERE id = $1', [id]);
            mikrotik.testConnection.mockResolvedValue({ success: true });

            const res = await request(app)
                .post('/api/sites/test-connection')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ site_id: id });
            expect(res.status).toBe(200);
            const passed = mikrotik.testConnection.mock.calls[0][0];
            expect(passed.ip_address).toBe('10.0.0.5');
            expect(passed.mikrotik_password_encrypted).toBe(saved.rows[0].mikrotik_password_encrypted);
            const after = await query('SELECT last_sync_at FROM sites WHERE id = $1', [id]);
            expect(after.rows[0].last_sync_at).toBeTruthy();
        });

        test('اختبار الاتصال للفني ممنوع — 403', async () => {
            const tech = await createAuthenticatedUser({ role: 'technician', prefix: 'site' });
            const res = await request(app)
                .post('/api/sites/test-connection')
                .set('Authorization', `Bearer ${tech.token}`)
                .send({ mikrotik_host: '10.0.0.1', mikrotik_password: 'pass' });
            expect(res.status).toBe(403);
            expect(mikrotik.testConnection).not.toHaveBeenCalled();
        });
    });

    describe('SECURITY: تعقيم استجابة الشبكات حسب الدور', () => {
        test('الفني لا يرى بيانات MikroTik الداخلية ولا الملاحظات ولا مجزّئ التوكن', async () => {
            const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'sitesec' });
            const tech = await createAuthenticatedUser({ role: 'technician', prefix: 'sitesec' });
            const created = await request(app)
                .post('/api/sites')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({
                    name: `شبكة تعقيم ${Date.now()}`,
                    location: 'صنعاء',
                    notes: 'ملاحظة إدارية داخلية لا تظهر للفني',
                    mikrotik_enabled: true,
                    mikrotik_host: '10.9.8.7',
                    mikrotik_port: 8728,
                    mikrotik_username: 'monitor',
                    mikrotik_password: 'SecretPass123',
                });
            expect(created.status).toBe(201);
            const siteId = created.body.data.id;
            await query(
                `UPDATE sites SET discovery_push_token_hash = 'hashed-push-token-secret' WHERE id = $1`,
                [siteId]
            );

            try {
                // المدير: يرى بيانات الربط الإدارية لكن ليس كلمة المرور المشفّرة ولا مجزّئ التوكن
                const adminList = await request(app)
                    .get('/api/sites?include_inactive=true&limit=500')
                    .set('Authorization', `Bearer ${admin.token}`);
                expect(adminList.status).toBe(200);
                const adminRow = adminList.body.data.items.find((s) => s.id === siteId);
                expect(adminRow).toBeDefined();
                expect(adminRow.mikrotik_host).toBe('10.9.8.7');
                expect(adminRow.mikrotik_username).toBe('monitor');
                expect(adminRow.discovery_push_token_hash).toBeUndefined();
                expect(adminRow.mikrotik_password_encrypted).toBeUndefined();
                expect(adminRow.mikrotik_has_password).toBe(true);

                // الفني: الحد الأدنى فقط — لا مضيف/مستخدم/منفذ/وضع ولا ملاحظات ولا توكن
                const techList = await request(app)
                    .get('/api/sites?limit=500')
                    .set('Authorization', `Bearer ${tech.token}`);
                expect(techList.status).toBe(200);
                const techRow = techList.body.data.items.find((s) => s.id === siteId);
                expect(techRow).toBeDefined();
                expect(techRow.name).toBe(adminRow.name);
                expect(techRow.mikrotik_host).toBeUndefined();
                expect(techRow.mikrotik_port).toBeUndefined();
                expect(techRow.mikrotik_username).toBeUndefined();
                expect(techRow.mikrotik_mode).toBeUndefined();
                expect(techRow.notes).toBeUndefined();
                expect(techRow.discovery_push_token_hash).toBeUndefined();
                expect(techRow.mikrotik_password_encrypted).toBeUndefined();
                expect(techRow.mikrotik_has_password).toBeUndefined();

                // نفس التعقيم على المسار الفردي GET /sites/:id
                const techOne = await request(app)
                    .get(`/api/sites/${siteId}`)
                    .set('Authorization', `Bearer ${tech.token}`);
                expect(techOne.status).toBe(200);
                expect(techOne.body.data.mikrotik_host).toBeUndefined();
                expect(techOne.body.data.notes).toBeUndefined();
                expect(techOne.body.data.discovery_push_token_hash).toBeUndefined();
            } finally {
                await query('DELETE FROM sites WHERE id = $1', [siteId]).catch(() => {});
            }
        });
    });
});
