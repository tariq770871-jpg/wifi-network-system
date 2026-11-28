/**
 * اختبارات تصنيف "جهاز منزلي" وإتمام الصيانة
 * ---------------------------------------------
 * تغطّي: خروج الجهاز المنزلي من مرشح المرشحين للصيانة مع بقائه في قائمة الأجهزة،
 * وإعادة جهاز الصيانة إلى "نشط"، والصلاحيات والتحقق من المدخلات.
 * تستخدم توقيع JWT لمستخدمين موجودين (لا تنشئ حسابات) وتنظيف أجهزتها فقط.
 */
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { app } = require('../src/app');
const config = require('../src/shared/config');
const { query } = require('../src/shared/db');

let adminToken;
let techToken;
const suffix = Date.now();
const candidateName = `HomeCand-${suffix}`;
const maintenanceName = `Maint-${suffix}`;
const createdIds = [];

async function signTokenFor(role) {
    const rows = await query('SELECT id FROM users WHERE role = $1 ORDER BY id LIMIT 1', [role]);
    return jwt.sign({ userId: rows.rows[0].id }, config.jwt.secret, { expiresIn: '1h' });
}

async function listIds(deviceFilter, search) {
    const qs = `all=true${deviceFilter ? `&device_filter=${deviceFilter}` : ''}${search ? `&search=${encodeURIComponent(search)}` : ''}`;
    const res = await request(app)
        .get(`/api/devices?${qs}`)
        .set('Authorization', `Bearer ${adminToken}`);
    expect(res.status).toBe(200);
    return res.body.data.items.map((d) => d.id);
}

beforeAll(async () => {
    adminToken = await signTokenFor('admin');
    techToken = await signTokenFor('technician');
    const candidate = await query(
        `INSERT INTO devices (name, status, offline_since) VALUES ($1, 'online', NOW()) RETURNING id`,
        [candidateName]
    );
    const maintenance = await query(
        `INSERT INTO devices (name, status, maintenance_at) VALUES ($1, 'offline', NOW()) RETURNING id`,
        [maintenanceName]
    );
    createdIds.push(candidate.rows[0].id, maintenance.rows[0].id);
});

afterAll(async () => {
    await query('DELETE FROM devices WHERE id = ANY($1)', [createdIds]);
});

describe('تصنيف منزلي وإتمام الصيانة', () => {
    test('المرشح للصيانة يظهر في "طفت اليوم" قبل تعيينه منزلياً', async () => {
        const ids = await listIds('offline_today');
        expect(ids).toContain(createdIds[0]);

        const res = await request(app)
            .get(`/api/devices?search=${candidateName}&all=true`)
            .set('Authorization', `Bearer ${adminToken}`);
        expect(res.body.data.items[0].maintenance_candidate).toBe(true);
    });

    test('تعيين منزلي يحفظ التصنيف ويُزيل الجهاز من قائمة المرشحين مع بقائه في قائمة الأجهزة', async () => {
        const res = await request(app)
            .put(`/api/devices/${createdIds[0]}/home`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ is_home: true });

        expect(res.status).toBe(200);
        expect(res.body.data.is_home_device).toBe(true);
        expect(res.body.data.home_assigned_at).not.toBeNull();
        expect(await listIds('offline_today')).not.toContain(createdIds[0]);
        expect(await listIds(null, candidateName)).toContain(createdIds[0]);
    });

    test('إلغاء التصنيف المنزلي يُعيد الجهاز لقائمة المرشحين', async () => {
        const res = await request(app)
            .put(`/api/devices/${createdIds[0]}/home`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ is_home: false });

        expect(res.status).toBe(200);
        expect(res.body.data.is_home_device).toBe(false);
        expect(await listIds('offline_today')).toContain(createdIds[0]);
    });

    test('تحويل جهاز الصيانة إلى نشط يُزيله من فلتر الصيانة ويحفظ الحالة', async () => {
        expect(await listIds('maintenance_today')).toContain(createdIds[1]);

        const res = await request(app)
            .post(`/api/devices/${createdIds[1]}/resume`)
            .set('Authorization', `Bearer ${adminToken}`);

        expect(res.status).toBe(200);
        expect(res.body.data.status).toBe('online'); // عاد نشطاً بعد إتمام الصيانة
        expect(res.body.data.maintenance_at).toBeNull();
        expect(await listIds('maintenance_today')).not.toContain(createdIds[1]);
    });

    test('الصيانة تبقى في الفلتر حتى لو كان تأكيدها قديماً، وتخرج فقط بإتمام الصيانة', async () => {
        const inserted = await query(
            `INSERT INTO devices (name, status, maintenance_at)
             VALUES ($1, 'online', NOW() - INTERVAL '3 days') RETURNING id`,
            [`OldMaint-${suffix}`]
        );
        const id = inserted.rows[0].id;
        try {
            expect(await listIds('maintenance_today')).toContain(id);

            const finished = await request(app)
                .post(`/api/devices/${id}/resume`)
                .set('Authorization', `Bearer ${adminToken}`);
            expect(finished.status).toBe(200);
            expect(finished.body.data.status).toBe('online'); // الحالة النهائية نشطة
            expect(finished.body.data.maintenance_at).toBeNull();
            expect(await listIds('maintenance_today')).not.toContain(id);
        } finally {
            await query('DELETE FROM devices WHERE id = $1', [id]);
        }
    });

    test('تبويب الأجهزة المنزلية يعرض المصنّفة منزلياً بغض النظر عن حالتها', async () => {
        const setHome = await request(app)
            .put(`/api/devices/${createdIds[0]}/home`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ is_home: true });
        expect(setHome.status).toBe(200);

        expect(await listIds('home_devices')).toContain(createdIds[0]);
        expect(await listIds('home_devices', candidateName)).toContain(createdIds[0]);
        expect(await listIds('home_devices', maintenanceName)).not.toContain(createdIds[1]);

        const offline = await request(app)
            .put(`/api/devices/${createdIds[0]}`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ status: 'offline' });
        expect(offline.status).toBe(200);
        expect(await listIds('home_devices')).toContain(createdIds[0]);

        const homeCandidate = await request(app)
            .get(`/api/devices/${createdIds[0]}`)
            .set('Authorization', `Bearer ${adminToken}`);
        expect(homeCandidate.body.data.maintenance_candidate).toBe(false);

        const denied = await request(app)
            .post(`/api/devices/${createdIds[0]}/confirm-maintenance`)
            .set('Authorization', `Bearer ${adminToken}`);
        expect(denied.status).toBe(409);

        await request(app)
            .put(`/api/devices/${createdIds[0]}/home`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ is_home: false });
    });

    test('جهاز ما زال غير متصل يظهر عليه زر تأكيد الصيانة ويُقبل تأكيده', async () => {
        const inserted = await query(
            `INSERT INTO devices (name, status, offline_since) VALUES ($1, 'offline', NOW()) RETURNING id`,
            [`StillOffline-${suffix}`]
        );
        const id = inserted.rows[0].id;
        try {
            const list = await request(app)
                .get(`/api/devices?search=StillOffline-${suffix}&all=true`)
                .set('Authorization', `Bearer ${adminToken}`);
            expect(list.body.data.items[0].maintenance_candidate).toBe(true);

            const confirm = await request(app)
                .post(`/api/devices/${id}/confirm-maintenance`)
                .set('Authorization', `Bearer ${adminToken}`);
            expect(confirm.status).toBe(200);
            expect(confirm.body.data.status).toBe('offline'); // لم تلمس حالة الاتصال
            expect(confirm.body.data.maintenance_at).not.toBeNull();
        } finally {
            await query('DELETE FROM devices WHERE id = $1', [id]);
        }
    });

    test('إتمام الصيانة يعيد الجهاز نشطاً، وانقطاعه لاحقاً يعيد طلب تأكيد الصيانة/التعيين المنزلي', async () => {
        const inserted = await query(
            `INSERT INTO devices (name, status, maintenance_at) VALUES ($1, 'offline', NOW()) RETURNING id`,
            [`ResumeFlow-${suffix}`]
        );
        const id = inserted.rows[0].id;
        try {
            const resumed = await request(app)
                .post(`/api/devices/${id}/resume`)
                .set('Authorization', `Bearer ${adminToken}`);
            expect(resumed.status).toBe(200);
            expect(resumed.body.data.status).toBe('online'); // فُرِضت الحالة النشطة بعد الإصلاح
            expect(resumed.body.data.maintenance_at).toBeNull();

            // عاد للاتصال ثم انقطع من جديد → وسم انقطاع جديد
            await request(app)
                .put(`/api/devices/${id}`)
                .set('Authorization', `Bearer ${adminToken}`)
                .send({ status: 'online' });
            const off = await request(app)
                .put(`/api/devices/${id}`)
                .set('Authorization', `Bearer ${adminToken}`)
                .send({ status: 'offline' });
            expect(off.status).toBe(200);
            expect(off.body.data.offline_since).not.toBeNull();

            const search = `ResumeFlow-${suffix}`;
            const candidate = await request(app)
                .get(`/api/devices?search=${search}&all=true`)
                .set('Authorization', `Bearer ${adminToken}`);
            expect(candidate.body.data.items[0].maintenance_candidate).toBe(true);
            expect(candidate.body.data.items[0].is_home_device).toBe(false);

            const home = await request(app)
                .put(`/api/devices/${id}/home`)
                .set('Authorization', `Bearer ${adminToken}`)
                .send({ is_home: true });
            expect(home.status).toBe(200);

            const afterHome = await request(app)
                .get(`/api/devices?search=${search}&all=true`)
                .set('Authorization', `Bearer ${adminToken}`);
            expect(afterHome.body.data.items[0].is_home_device).toBe(true);
            expect(afterHome.body.data.items[0].maintenance_candidate).toBe(false);
        } finally {
            await query('DELETE FROM devices WHERE id = $1', [id]);
        }
    });

    test('تحويل غير الصيانة إلى نشط يُرفض بـ 409، والمعرف المفقود بـ 404', async () => {
        const notMaintenance = await request(app)
            .post(`/api/devices/${createdIds[0]}/resume`)
            .set('Authorization', `Bearer ${adminToken}`);
        const missing = await request(app)
            .post('/api/devices/99999999/resume')
            .set('Authorization', `Bearer ${adminToken}`);
        const missingHome = await request(app)
            .put('/api/devices/99999999/home')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ is_home: true });

        expect(notMaintenance.status).toBe(409);
        expect(missing.status).toBe(404);
        expect(missingHome.status).toBe(404);
    });

    test('الفني ممنوع من تعيين منزلي أو إتمام الصيانة، وقيمة is_home مطلوبة', async () => {
        const forbiddenHome = await request(app)
            .put(`/api/devices/${createdIds[0]}/home`)
            .set('Authorization', `Bearer ${techToken}`)
            .send({ is_home: true });
        const forbiddenResume = await request(app)
            .post(`/api/devices/${createdIds[1]}/resume`)
            .set('Authorization', `Bearer ${techToken}`);
        const invalidBody = await request(app)
            .put(`/api/devices/${createdIds[0]}/home`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({});

        expect(forbiddenHome.status).toBe(403);
        expect(forbiddenResume.status).toBe(403);
        expect(invalidBody.status).toBe(400);
    });
});
