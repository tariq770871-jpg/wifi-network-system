/**
 * اختبارات تصنيف الأجهزة بعد إزالة «داخلي»
 * ------------------------------------------
 * التصنيفات المتبقية: «خارجي» (true) أو «بدون تحديد» (null/false).
 * تغطّي: الحفظ عند الإضافة والتعديل، الفلترة، نقطة تعيين/إزالة الخارجي،
 * والصلاحيات والتحقق من المدخلات. تُنظَّف أجهزتها فقط بعد الانتهاء.
 */
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { app } = require('../src/app');
const config = require('../src/shared/config');
const { query } = require('../src/shared/db');

const suffix = Date.now();
const createdIds = [];
let adminToken;
let techToken;

async function signTokenFor(role) {
    const rows = await query('SELECT id FROM users WHERE role = $1 ORDER BY id LIMIT 1', [role]);
    return jwt.sign({ userId: rows.rows[0].id }, config.jwt.secret, { expiresIn: '1h' });
}

async function filterIds(deviceFilter) {
    const res = await request(app)
        .get(`/api/devices?all=true&device_filter=${deviceFilter}&search=External-${suffix}`)
        .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    return res.body.data.items.map((d) => d.id);
}

beforeAll(async () => {
    adminToken = await signTokenFor('admin');
    techToken = await signTokenFor('technician');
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
