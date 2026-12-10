/**
 * اختبارات إشعارات Web Push
 * -------------------------
 * تغطّي: المفتاح العام، حذف/حفظ الاشتراك في قاعدة البيانات،
 * بناء إشعار يحمل device_id ورابط الجهاز، وإرساله فعلياً عند حدث انقطاع.
 */
/* global jest */
const jwt = require('jsonwebtoken');
const request = require('supertest');
const webpush = require('web-push');
const { app } = require('../src/app');
const config = require('../src/shared/config');
const { query } = require('../src/shared/db');
const pushService = require('../src/modules/push/push.service');
const { createAuthenticatedUser } = require('./helpers/auth');

describe('إشعارات Web Push', () => {
    let adminToken;
    const endpoint = `https://push.example.test/${Date.now()}`;
    const subscription = {
        endpoint,
        keys: {
            p256dh: 'BN-test-public-key-for-web-push-tests-123456789',
            auth: 'auth-secret-1234567890',
        },
    };

    beforeAll(async () => {
        const admins = await query("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1");
        if (admins.rows.length) {
            adminToken = jwt.sign({ userId: admins.rows[0].id }, config.jwt.secret, { expiresIn: '1h' });
        } else {
            // مستقل عن ترتيب الحزم: أنشئ مدير اختبار عند غياب أي مدير (كان يعتمد على حزم سابقة)
            const created = await createAuthenticatedUser({ role: 'admin', prefix: 'pushadm' });
            adminToken = created.token;
        }
        await query('DELETE FROM push_subscriptions WHERE endpoint = $1', [endpoint]);
    });

    afterAll(async () => {
        await query('DELETE FROM push_subscriptions WHERE endpoint = $1', [endpoint]);
    });

    test('المفتاح العام متاح دون مصادقة', async () => {
        const res = await request(app).get('/api/push/public-key');
        expect(res.status).toBe(200);
        expect(res.body.data.publicKey).toBe(process.env.VAPID_PUBLIC_KEY);
    });

    test('الاشتراك يُحفظ في قاعدة البيانات ويظهر في الحالة ثم يُحذف', async () => {
        const saved = await request(app)
            .post('/api/push/subscribe')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ subscription, device_label: 'test-device' });
        expect(saved.status).toBe(200);

        const stored = await query('SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE endpoint = $1', [endpoint]);
        expect(stored.rows).toHaveLength(1);
        expect(stored.rows[0].p256dh).toBe(subscription.keys.p256dh);

        const status = await request(app)
            .get('/api/push/status')
            .set('Authorization', `Bearer ${adminToken}`);
        expect(status.body.data.count).toBeGreaterThanOrEqual(1);

        const removed = await request(app)
            .post('/api/push/unsubscribe')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ endpoint });
        expect(removed.status).toBe(200);
        const after = await query('SELECT id FROM push_subscriptions WHERE endpoint = $1', [endpoint]);
        expect(after.rows).toHaveLength(0);
    });

    test('إشعار الانقطاع يحمل معرّف الجهاز ورابطه المباشر', () => {
        const notification = pushService.buildNotification('device:offline', {
            id: 321,
            name: 'راوتر الاختبار',
            message: 'جهاز طفي (انقطع عن الاتصال): راوتر الاختبار',
        });
        expect(notification.data.device_id).toBe(321);
        expect(notification.data.url).toBe('/devices?device=321');
        expect(notification.title).toBe('تنبيه: جهاز طفي');
    });

    test('إشعار المسار يشير إلى أول جهاز طفي في المسار', () => {
        const notification = pushService.buildNotification('route:alert', {
            route_id: 7,
            status: 'full_outage',
            message: 'سقوط مسار كامل: مسار الاختبار',
            offline_devices: [{ id: 88, name: 'AP-88' }],
        });
        expect(notification.data.url).toBe('/devices?device=88');
        expect(notification.data.route_id).toBe(7);
        expect(notification.title).toBe('سقوط مسار كامل');
    });

    test('إرسال Push فعلي إلى المشتركين عند حدث انقطاع', async () => {
        const admins = await query("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1");
        await pushService.subscribe(admins.rows[0].id, subscription, 'jest');
        const spy = jest.spyOn(webpush, 'sendNotification').mockResolvedValue({});
        try {
            const sent = await pushService.sendToRoles(
                ['admin', 'support', 'technician'],
                pushService.buildNotification('device:offline', { id: 321, name: 'اختبار', message: 'طفي' })
            );
            expect(sent).toBeGreaterThanOrEqual(1);
            const payload = JSON.parse(spy.mock.calls[0][1]);
            expect(payload.data.device_id).toBe(321);
            expect(payload.data.url).toBe('/devices?device=321');
        } finally {
            spy.mockRestore();
            await query('DELETE FROM push_subscriptions WHERE endpoint = $1', [endpoint]);
        }
    });
});
