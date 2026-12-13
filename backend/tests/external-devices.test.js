/**
 * اختبارات تصنيف الأجهزة بعد إزالة «داخلي»
 * ------------------------------------------
 * التصنيفات المتبقية: «خارجي» (true) أو «بدون تحديد» (null/false).
 * تغطّي: الحفظ عند الإضافة والتعديل، الفلترة، نقطة تعيين/إزالة الخارجي،
 * والصلاحيات والتحقق من المدخلات. تُنظَّف أجهزتها فقط بعد الانتهاء.
 */
const request = require('supertest');
const { app } = require('../src/app');
const { query } = require('../src/shared/db');
const { createAuthenticatedUser } = require('./helpers/auth');

const suffix = Date.now();
const createdIds = [];
let adminToken;
let techToken;

async function filterIds(deviceFilter) {
    const res = await request(app)
        .get(`/api/devices?all=true&device_filter=${deviceFilter}&search=External-${suffix}`)
        .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    return res.body.data.items.map((d) => d.id);
}

beforeAll(async () => {
    // مستخدمون يُنشأون ذاتياً (نمط helpers/auth) حتى تعمل الحزمة منفردة وعلى قاعدة فارغة
    adminToken = (await createAuthenticatedUser({ role: 'admin', prefix: 'ext' })).token;
    techToken = (await createAuthenticatedUser({ role: 'technician', prefix: 'ext' })).token;
});

afterAll(async () => {
    if (createdIds.length) await query('DELETE FROM devices WHERE id = ANY($1)', [createdIds]);
});

describe('تصنيف الجهاز: خارجي أو بدون تحديد (بلا داخلي)', () => {
    test('الجهاز الخارجي يُحفظ مباشرة عند الإضافة', async () => {
        const res = await request(app)
            .post('/api/devices')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ name: `External-${suffix}-A`, is_external_device: true });
        expect(res.status).toBe(201);
        expect(res.body.data.is_external_device).toBe(true);
        createdIds.push(res.body.data.id);

        const stored = await query('SELECT is_external_device FROM devices WHERE id = $1', [res.body.data.id]);
        expect(stored.rows[0].is_external_device).toBe(true);
    });

    test('غياب التصنيف أو false يُحفظان بلا تحديد، ولا يظهران في فلتر خارجي', async () => {
        const none = await request(app)
            .post('/api/devices')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ name: `External-${suffix}-B` });
        expect(none.status).toBe(201);
        expect(none.body.data.is_external_device).toBeNull();
        createdIds.push(none.body.data.id);

        const falseValue = await request(app)
            .post('/api/devices')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ name: `External-${suffix}-C`, is_external_device: false });
        expect(falseValue.status).toBe(201);
        expect(falseValue.body.data.is_external_device).toBeNull();
        createdIds.push(falseValue.body.data.id);

        expect(await filterIds('external_devices')).toContain(createdIds[0]);
        expect(await filterIds('external_devices')).not.toContain(createdIds[1]);
        expect(await filterIds('external_devices')).not.toContain(createdIds[2]);
    });

    test('فلتر internal_devices لم يعد موجوداً', async () => {
        const res = await request(app)
            .get('/api/devices?device_filter=internal_devices')
            .set('Authorization', `Bearer ${adminToken}`);
        expect(res.status).toBe(400);
    });

    test('نقطة التصنيف تُعيّن خارجياً ثم تُزيله إلى «بدون تحديد»', async () => {
        const toExternal = await request(app)
            .put(`/api/devices/${createdIds[1]}/external`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ is_external: true });
        expect(toExternal.status).toBe(200);
        expect(toExternal.body.data.is_external_device).toBe(true);
        expect(toExternal.body.data.external_assigned_at).not.toBeNull();
        expect(toExternal.body.data.external_assigned_by).not.toBeNull();

        const removed = await request(app)
            .put(`/api/devices/${createdIds[1]}/external`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ is_external: false });
        expect(removed.status).toBe(200);
        expect(removed.body.data.is_external_device).toBeNull();
        expect(removed.body.data.external_assigned_at).toBeNull();
        expect(removed.body.data.external_assigned_by).toBeNull();
        expect(await filterIds('external_devices')).not.toContain(createdIds[1]);
    });

    test('تعديل الجهاز يحفظ التصنيف الخارجي ويزيله عند false', async () => {
        const external = await request(app)
            .put(`/api/devices/${createdIds[0]}`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ is_external_device: true, notes: 'تصنيف خارجي بعد التعديل' });
        expect(external.status).toBe(200);
        expect(external.body.data.is_external_device).toBe(true);
        expect(await filterIds('external_devices')).toContain(createdIds[0]);

        const cleared = await request(app)
            .put(`/api/devices/${createdIds[0]}`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ is_external_device: false });
        expect(cleared.status).toBe(200);
        expect(cleared.body.data.is_external_device).toBeNull();
        expect(cleared.body.data.external_assigned_at).toBeNull();
        expect(cleared.body.data.external_assigned_by).toBeNull();
    });

    const TINY_IMG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';

    test('إنشاء جهاز خارجي مع بيانات عميل يُصفّرها ولا يحفظ صورة الهوية', async () => {
        const res = await request(app)
            .post('/api/devices')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({
                name: `External-${suffix}-D`, is_external_device: true,
                customer_name: 'عميل لا يجب أن يُحفظ', customer_phone: '0999999999',
                customer_id_photo_data: TINY_IMG,
            });
        expect(res.status).toBe(201);
        expect(res.body.data.is_external_device).toBe(true);
        expect(res.body.data.customer_name).toBeNull();
        expect(res.body.data.customer_phone).toBeNull();
        createdIds.push(res.body.data.id);

        const stored = await query('SELECT customer_name, customer_phone, customer_id_photo_data FROM devices WHERE id = $1', [res.body.data.id]);
        expect(stored.rows[0].customer_name).toBeNull();
        expect(stored.rows[0].customer_phone).toBeNull();
        expect(stored.rows[0].customer_id_photo_data).toBeNull();
    });

    test('تحويل جهاز بعميل إلى خارجي (تعديل أو نقطة التعيين) يُصفّر بيانات العميل والهوية', async () => {
        const created = await request(app)
            .post('/api/devices')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({
                name: `External-${suffix}-E`,
                customer_name: 'عميل قبل التحويل', customer_phone: '0111111111',
                customer_id_photo_data: TINY_IMG,
            });
        expect(created.status).toBe(201);
        createdIds.push(created.body.data.id);
        const id = created.body.data.id;

        // تحويل عبر التعديل الكامل — حتى لو أُرسلت بيانات عميل مع الطلب تُصفَّر
        const converted = await request(app)
            .put(`/api/devices/${id}`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({
                is_external_device: true,
                customer_name: 'لا يجب أن يبقى', customer_phone: '0222222222',
                customer_id_photo_data: TINY_IMG,
            });
        expect(converted.status).toBe(200);
        expect(converted.body.data.is_external_device).toBe(true);
        let stored = await query('SELECT customer_name, customer_phone, customer_id_photo_data FROM devices WHERE id = $1', [id]);
        expect(stored.rows[0].customer_name).toBeNull();
        expect(stored.rows[0].customer_phone).toBeNull();
        expect(stored.rows[0].customer_id_photo_data).toBeNull();

        // إعادة العميل بعد إلغاء الخارجي، ثم التعيين السريع عبر نقطة /external يُصفّر مجدداً
        const restored = await request(app)
            .put(`/api/devices/${id}`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ is_external_device: false, customer_name: 'عميل مؤقت', customer_phone: '0333333333' });
        expect(restored.status).toBe(200);
        const quick = await request(app)
            .put(`/api/devices/${id}/external`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ is_external: true });
        expect(quick.status).toBe(200);
        expect(quick.body.data.is_external_device).toBe(true);
        stored = await query('SELECT customer_name, customer_phone, customer_id_photo_data FROM devices WHERE id = $1', [id]);
        expect(stored.rows[0].customer_name).toBeNull();
        expect(stored.rows[0].customer_phone).toBeNull();
        expect(stored.rows[0].customer_id_photo_data).toBeNull();
    });

    test('القيمة غير الصالحة تُرفض والفني لا يستطيع التغيير', async () => {
        const bad = await request(app)
            .put(`/api/devices/${createdIds[0]}/external`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ is_external: 'yes' });
        expect(bad.status).toBe(400);

        const forbidden = await request(app)
            .put(`/api/devices/${createdIds[0]}/external`)
            .set('Authorization', `Bearer ${techToken}`)
            .send({ is_external: true });
        expect(forbidden.status).toBe(403);
    });
});
