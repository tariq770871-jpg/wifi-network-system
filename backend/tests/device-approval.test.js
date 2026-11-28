/** اختبارات موافقة المدير/الدعم على الأجهزة التي يضيفها الفني */
const request = require('supertest');
const { app } = require('../src/app');
const { query } = require('../src/shared/db');
const provisioning = require('../src/modules/devices/provisioning.service');
const { createAuthenticatedUser } = require('./helpers/auth');

describe('Device approval workflow', () => {
    let adminToken;
    let supportToken;
    let techToken;
    let supportId;
    let techId;
    const ids = [];
    const suffix = String(Date.now()).slice(-8);
    const prefix = `APPR-${suffix}`;
    const numberPending = `${prefix}-PENDING`;
    const numberRejected = `${prefix}-REJECT`;
    const numberAdmin = `${prefix}-ADMIN`;
    const macPending = `BB:CC:DD:${suffix.slice(0, 2)}:${suffix.slice(2, 4)}:${suffix.slice(4, 6)}`.toUpperCase();

    beforeAll(async () => {
        const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'appradm' });
        const support = await createAuthenticatedUser({ role: 'support', prefix: 'apprsup' });
        const tech = await createAuthenticatedUser({ role: 'technician', prefix: 'apprtech' });
        adminToken = admin.token;
        supportToken = support.token;
        supportId = support.id;
        techToken = tech.token;
        techId = tech.id;
    });

    afterAll(async () => {
        await query('DELETE FROM neighbor_observations WHERE mac = $1', [macPending]);
        if (ids.length) await query('DELETE FROM devices WHERE id = ANY($1::int[])', [ids]);
        for (const id of [techId, supportId]) {
            if (id) await query('DELETE FROM users WHERE id = $1', [id]).catch(() => {});
        }
        // حساب المدير يُحذف أيضاً إن كان منشأً داخل الاختبار
        if (adminToken) {
            const row = await query('SELECT id FROM users WHERE username LIKE $1 ORDER BY id DESC LIMIT 1', ['appradm_%']);
            if (row.rows[0]) await query('DELETE FROM users WHERE id = $1', [row.rows[0].id]).catch(() => {});
        }
    });

    const postAs = (token, payload) => request(app)
        .post('/api/devices')
        .set('Authorization', `Bearer ${token}`)
        .send(payload);

    test('الفني يستطيع إضافة جهاز ويظهر فوراً بشارة انتظار', async () => {
        const res = await postAs(techToken, {
            device_number: numberPending,
            mac_address: macPending,
            customer_name: 'عميل طلبه فني',
            status: 'offline',
        });
        expect(res.status).toBe(201);
        ids.push(res.body.data.id);
        expect(res.body.data.approval_status).toBe('pending');
        expect(res.body.data.approval_requested_at).not.toBeNull();
        expect(res.body.data.created_by).toBe(techId);
        expect(res.body.data.status).toBe('offline');
        expect(res.body.data.is_pre_provisioned).toBe(true);

        const detail = await request(app)
            .get(`/api/devices/${res.body.data.id}`)
            .set('Authorization', `Bearer ${adminToken}`);
        expect(detail.status).toBe(200);
        expect(detail.body.data.approval_status).toBe('pending');
    });

    test('فلتر وعدّاد المعلّقين يظهران الجهاز للمدير/الدعم', async () => {
        const list = await request(app)
            .get(`/api/devices?all=true&device_filter=pending_approval&search=${numberPending}`)
            .set('Authorization', `Bearer ${adminToken}`);
        expect(list.status).toBe(200);
        expect(list.body.data.items).toHaveLength(1);
        expect(list.body.data.items[0].approval_status).toBe('pending');

        const count = await request(app)
            .get('/api/devices/pending-approval/count')
            .set('Authorization', `Bearer ${supportToken}`);
        expect(count.status).toBe(200);
        expect(count.body.data.count).toBeGreaterThanOrEqual(1);
    });

    test('الفني لا يستطيع الموافقة أو الرفض على جهازه', async () => {
        const id = ids[0];
        const approve = await request(app)
            .post(`/api/devices/${id}/approve`)
            .set('Authorization', `Bearer ${techToken}`);
        expect(approve.status).toBe(403);
        const reject = await request(app)
            .post(`/api/devices/${id}/reject`)
            .set('Authorization', `Bearer ${techToken}`);
        expect(reject.status).toBe(403);
    });

    test('الجهاز المعلّق لا يُفعّل من Neighbors قبل الموافقة، ويُفعّل بعدها', async () => {
        const id = ids[0];
        const entry = provisioning.normalizeEntry({
            mac: macPending,
            ip: '10.26.8.8',
            identity: 'APPR-PENDING',
            hostname: 'APPR-PENDING',
            interface: 'ether9',
            source: 'neighbor',
        }, { discovered_from: '10.255.0.1', router_site_id: null });
        await provisioning.recordObservation(entry);

        const blocked = await provisioning.activatePreProvisioned(entry);
        expect(blocked).toBeNull();
        const before = await request(app)
            .get(`/api/devices/${id}`)
            .set('Authorization', `Bearer ${adminToken}`);
        expect(before.body.data.status).toBe('offline');
        expect(before.body.data.is_pre_provisioned).toBe(true);

        const approve = await request(app)
            .post(`/api/devices/${id}/approve`)
            .set('Authorization', `Bearer ${supportToken}`);
        expect(approve.status).toBe(200);
        expect(approve.body.data.approval_status).toBe('approved');
        expect(approve.body.data.approved_by).toBe(supportId);
        expect(approve.body.data.approved_at).not.toBeNull();

        const activated = await provisioning.activatePreProvisioned(entry);
        expect(activated).not.toBeNull();
        expect(Number(activated.id)).toBe(Number(id));
        const after = await request(app)
            .get(`/api/devices/${id}`)
            .set('Authorization', `Bearer ${adminToken}`);
        expect(after.body.data.status).toBe('online');
        expect(after.body.data.is_pre_provisioned).toBe(false);
    });

    test('رفض المدير يحذف الجهاز المعلّق، والموافقة المكررة تُرفض', async () => {
        const created = await postAs(techToken, { device_number: numberRejected, status: 'offline' });
        expect(created.status).toBe(201);
        const id = created.body.data.id;
        ids.push(id);

        const rejected = await request(app)
            .post(`/api/devices/${id}/reject`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ reason: 'بيانات غير صحيحة' });
        expect(rejected.status).toBe(200);
        const gone = await request(app)
            .get(`/api/devices/${id}`)
            .set('Authorization', `Bearer ${adminToken}`);
        expect(gone.status).toBe(404);

        const again = await request(app)
            .post(`/api/devices/${ids[0]}/approve`)
            .set('Authorization', `Bearer ${supportToken}`);
        expect(again.status).toBe(409);
    });

    test('جهاز يضيفه المدير يبقى موافقاً عليه مباشرة', async () => {
        const res = await postAs(adminToken, { device_number: numberAdmin, status: 'offline' });
        expect(res.status).toBe(201);
        ids.push(res.body.data.id);
        expect(res.body.data.approval_status).toBe('approved');
        expect(res.body.data.approval_requested_at).toBeNull();
    });
});
