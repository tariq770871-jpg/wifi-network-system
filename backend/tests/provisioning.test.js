/** اختبارات مطابقة الأجهزة المضافة مع MikroTik Neighbors والتفعيل المؤجل */
/* global jest */
const request = require('supertest');
const { app } = require('../src/app');
const { query } = require('../src/shared/db');
const provisioning = require('../src/modules/devices/provisioning.service');
const discovery = require('../src/modules/devices/discovery.service');
const mikrotik = require('../src/modules/devices/mikrotik.service');
const { createAuthenticatedUser } = require('./helpers/auth');

describe('Device provisioning ↔ Neighbors', () => {
    let adminToken;
    let adminId;
    const suffix = String(Date.now()).slice(-8);
    const macImmediate = `AA:BB:CC:${suffix.slice(0, 2)}:${suffix.slice(2, 4)}:${suffix.slice(4, 6)}`.toUpperCase();
    const macDeferred = `AA:BB:CC:${suffix.slice(2, 4)}:${suffix.slice(4, 6)}:${suffix.slice(6, 8)}`.toUpperCase();
    const numberImmediate = `PROV-${suffix}`;
    const identityImmediate = numberImmediate;
    const numberDeferred = `PEND-${suffix}`;
    const numberMerged = `MERGE-${suffix}`;
    const numberCycle = `CYC-${suffix}`;
    const numberNoClass = `EXT-NONE-${suffix}`;
    const numberFalse = `EXT-FALSE-${suffix}`;
    const numberExternal = `EXT-OUT-${suffix}`;
    const macCycle = `AA:BB:CC:${suffix.slice(4, 6)}:${suffix.slice(6, 8)}:${suffix.slice(0, 2)}`.toUpperCase();
    const identityCycle = `ID-${suffix}`;
    const ipImmediate = `10.25.${Number(suffix.slice(0, 2)) % 250}.11`;

    beforeAll(async () => {
        const user = await createAuthenticatedUser({ role: 'admin', prefix: 'prov' });
        adminToken = user.token;
        adminId = user.id;
    });

    afterAll(async () => {
        await query('DELETE FROM neighbor_observations WHERE mac = ANY($1::text[])', [[macImmediate, macDeferred, macCycle]]);
        await query('DELETE FROM devices WHERE device_number = ANY($1::text[])', [[numberImmediate, numberDeferred, numberMerged, numberCycle, numberNoClass, numberFalse, numberExternal]]);
        if (adminId) await query('DELETE FROM users WHERE id = $1', [adminId]);
    });

    const postDevice = (payload) => request(app)
        .post('/api/devices')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(payload);

    test('مطابقة فورية بالهوية تُدمج البيانات الفنية وتحفظ بيانات النموذج المبسّط', async () => {
        await query(
            `INSERT INTO neighbor_observations (mac, ip_address, neighbor_identity, hostname, interface_name, discovered_from, last_seen)
             VALUES ($1,$2,$3,$4,'ether3','10.255.0.1',NOW())
             ON CONFLICT (mac) DO UPDATE SET
                 ip_address = EXCLUDED.ip_address, neighbor_identity = EXCLUDED.neighbor_identity,
                 hostname = EXCLUDED.hostname, last_seen = NOW()`,
            [macImmediate, ipImmediate, identityImmediate, identityImmediate]
        );

        const created = await postDevice({
            device_number: numberImmediate,
            visible_network_number: 'NET-77',
            customer_name: 'عميل رباعي للاختبار',
            customer_phone: '0551234567',
            model: 'hAP ac²',
            location_address: 'حي الاختبار — شارع الشمس',
            notes: 'أضيف من النموذج المبسّط',
            // IP/المسار/الشبكة/التصنيف الخارجي كلها اختيارية ولم تُرسل
        });
        expect(created.status).toBe(201);
        const device = created.body.data;
        expect(device.neighbor_matched_now).toBe(true);
        expect(device.status).toBe('online');
        expect(device.hostname).toBe(identityImmediate);
        expect(device.discovery_source).toBe('neighbor');
        expect(device.is_pre_provisioned).toBe(false);
        expect(device.neighbor_matched_at).not.toBeNull();
        expect(device.customer_name).toBe('عميل رباعي للاختبار');
        expect(device.location_address).toBe('حي الاختبار — شارع الشمس');
        expect(device.installed_at).not.toBeNull();
        expect(device.installed_by).toBe(adminId);
        expect(device.site_id).toBeNull();
        expect(device.route_id).toBeNull();
    });

    test('جهاز لم يظهر بعد يُحفظ محضّراً مسبقاً ثم يُفعّل عند أول ظهور بلا تكرار', async () => {
        await query('DELETE FROM neighbor_observations WHERE mac = $1', [macDeferred]);
        const created = await postDevice({
            device_number: numberDeferred,
            mac_address: macDeferred,
            customer_name: 'عميل بانتظار الظهور',
            status: 'offline',
        });
        expect(created.status).toBe(201);
        const id = created.body.data.id;
        expect(created.body.data.is_pre_provisioned).toBe(true);
        expect(created.body.data.status).toBe('offline');
        expect(created.body.data.neighbor_matched_at).toBeNull();

        const entry = provisioning.normalizeEntry({
            mac: macDeferred,
            ip: '10.25.9.9',
            identity: 'DEFERRED-ID',
            hostname: 'DEFERRED-ID',
            interface: 'ether7',
            source: 'neighbor',
        }, { discovered_from: '10.255.0.9', router_site_id: null });
        await provisioning.recordObservation(entry);
        const activated = await provisioning.activatePreProvisioned(entry);
        expect(activated).not.toBeNull();
        expect(Number(activated.id)).toBe(Number(id));
        expect(activated.is_pre_provisioned).toBe(false);

        const after = await request(app)
            .get(`/api/devices/${id}`)
            .set('Authorization', `Bearer ${adminToken}`);
        expect(after.body.data.status).toBe('online');
        expect(after.body.data.neighbor_matched_at).not.toBeNull();
        expect(after.body.data.hostname).toBe('DEFERRED-ID');
        expect(after.body.data.customer_name).toBe('عميل بانتظار الظهور');

        const all = await request(app)
            .get(`/api/devices?search=${numberDeferred}&all=true`)
            .set('Authorization', `Bearer ${adminToken}`);
        expect(all.body.data.items).toHaveLength(1);
    });

    test('إضافة MAC ظاهر بالفعل تُدمج في الجهاز الموجود ولا تنشئ نسخة مكررة', async () => {
        const before = await request(app)
            .get(`/api/devices?search=${numberDeferred}&all=true`)
            .set('Authorization', `Bearer ${adminToken}`);
        const existing = before.body.data.items[0];
        expect(existing).toBeDefined();

        const created = await postDevice({
            device_number: numberMerged,
            mac_address: macDeferred,
            customer_phone: '0559998877',
            model: 'قطعة مضافة لاحقاً',
        });
        expect(created.status).toBe(201);
        expect(Number(created.body.data.id)).toBe(Number(existing.id));
        expect(created.body.data.merged_existing_device).toBe(true);
        expect(created.body.data.customer_phone).toBe('0559998877');

        const after = await request(app)
            .get(`/api/devices?search=${numberMerged}&all=true`)
            .set('Authorization', `Bearer ${adminToken}`);
        // رقم الجهاز الجديد كُتب على الجهاز نفسه، ولم يُنشأ سطر مستقل
        expect(after.body.data.items).toHaveLength(1);
        expect(Number(after.body.data.items[0].id)).toBe(Number(existing.id));
    });

    test('دورة الجلب تُفعّل الجهاز المحضّر عند أول ظهور له بلا جهاز مكرر', async () => {
        const created = await postDevice({
            device_number: numberCycle,
            mac_address: macCycle,
            customer_name: 'عميل ينتظر دورة الجلب',
            model: 'قطعة من الفني',
        });
        expect(created.status).toBe(201);
        expect(created.body.data.is_pre_provisioned).toBe(true);
        const id = created.body.data.id;

        const spy = jest.spyOn(mikrotik, 'fetchDiscoveryData').mockResolvedValue({
            entries: [{
                mac: macCycle,
                ip: '10.25.7.7',
                hostname: identityCycle,
                interface: 'ether8',
                source: 'neighbor',
            }],
            errors: [],
        });
        try {
            const cycle = await discovery.syncAllRouters('auto');
            expect(cycle.matched_count).toBeGreaterThanOrEqual(1);

            const after = await request(app)
                .get(`/api/devices/${id}`)
                .set('Authorization', `Bearer ${adminToken}`);
            expect(after.body.data.is_pre_provisioned).toBe(false);
            expect(after.body.data.status).toBe('online');
            expect(after.body.data.neighbor_matched_at).not.toBeNull();
            expect(after.body.data.hostname).toBe(identityCycle);
            expect(after.body.data.ip_address).toBe('10.25.7.7');
            expect(after.body.data.customer_name).toBe('عميل ينتظر دورة الجلب');

            const all = await request(app)
                .get(`/api/devices?search=${numberCycle}&all=true`)
                .set('Authorization', `Bearer ${adminToken}`);
            expect(all.body.data.items).toHaveLength(1);
        } finally {
            spy.mockRestore();
        }
    });

    test('التصنيف اختياري: بلا تحديد أو external فقط (لا تصنيف داخلي)', async () => {
        const none = await postDevice({ device_number: numberNoClass });
        expect(none.status).toBe(201);
        expect(none.body.data.is_external_device).toBeNull();

        const falseValue = await postDevice({ device_number: numberFalse, is_external_device: false });
        expect(falseValue.status).toBe(201);
        expect(falseValue.body.data.is_external_device).toBeNull();

        const external = await postDevice({ device_number: numberExternal, is_external_device: true });
        expect(external.status).toBe(201);
        expect(external.body.data.is_external_device).toBe(true);
    });

    test('رقم تلفون غير صالح يُرفض', async () => {
        const res = await postDevice({ device_number: `BAD-${suffix}`, customer_phone: 'abc' });
        expect(res.status).toBe(400);
    });
});
