/**
 * اختبارات إعداد فترة الجلب التلقائي من MikroTik
 * ------------------------------------------------
 * تغطّي: القيم المسموحة، الافتراضيات، الحفظ في app_settings،
 * إعادة جدولة المؤقت فوراً، وتوافق القيم الرقمية القديمة.
 * لا تُنشئ حسابات اختبار — تستخدم توقيع JWT لمسؤول موجود، وتُعيد القيمة الأصلية بعدها.
 */
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { app } = require('../src/app');
const config = require('../src/shared/config');
const { query } = require('../src/shared/db');
const discovery = require('../src/modules/devices/discovery.service');

const KEY = 'discovery_auto_interval_minutes';
const EXPECTED = ['off', '5s', '10s', '15s', '30s', '1m', '3m', '5m', '10m', '30m', '1h'];
let adminToken;
let originalValue;

beforeAll(async () => {
    const rows = await query('SELECT value FROM app_settings WHERE key = $1', [KEY]);
    originalValue = rows.rows.length ? rows.rows[0].value : null;
    const admins = await query("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1");
    adminToken = jwt.sign({ userId: admins.rows[0].id }, config.jwt.secret, { expiresIn: '1h' });
});

afterAll(async () => {
    discovery.stopScheduler();
    if (originalValue === null) {
        await query('DELETE FROM app_settings WHERE key = $1', [KEY]);
    } else {
        await query('UPDATE app_settings SET value = $1, updated_at = NOW() WHERE key = $2', [originalValue, KEY]);
    }
});

describe('فترة الجلب التلقائي من MikroTik', () => {
    test('GET /discovery/status يعيد الفترة الحالية وكل الخيارات', async () => {
        const res = await request(app)
            .get('/api/devices/discovery/status')
            .set('Authorization', `Bearer ${adminToken}`);

        expect(res.status).toBe(200);
        expect(EXPECTED).toContain(res.body.data.interval);
        expect(res.body.data.interval_options.map((o) => o.value)).toEqual(EXPECTED);
        expect(res.body.data.interval_options.find((o) => o.value === '1m').minutes).toBe(1);
        expect(res.body.data.interval_options.find((o) => o.value === '10s').seconds).toBe(10);
        expect(res.body.data.interval_ms).toBeGreaterThan(0);
    });

    test('قيد قاعدة البيانات يقبل كل الفترات والافتراضي 5s', async () => {
        const constraint = await query(
            `SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
              WHERE conname = 'app_settings_discovery_interval_check'`
        );
        expect(constraint.rows).toHaveLength(1);
        for (const value of EXPECTED) {
            expect(constraint.rows[0].def).toContain(`'${value}'`);
        }
    });

    test('الافتراضي 5 ثوانٍ عند عدم حفظ أي إعداد', async () => {
        await query('DELETE FROM app_settings WHERE key = $1', [KEY]);
        const value = await discovery.getAutoInterval();
        expect(value).toBe('5s');
        expect(await discovery.getAutoIntervalMs()).toBe(5000);
    });

    test('الفترات السريعة 5s و15s و30s تُحفظ وتُطبَّق', async () => {
        for (const value of ['5s', '15s', '30s']) {
            const res = await request(app)
                .put('/api/devices/discovery/settings')
                .set('Authorization', `Bearer ${adminToken}`)
                .send({ interval: value });
            expect(res.status).toBe(200);
            expect(res.body.data.interval).toBe(value);
            expect(res.body.data.interval_seconds).toBe(Number(value.replace('s', '')));
        }
        const status = await request(app)
            .get('/api/devices/discovery/status')
            .set('Authorization', `Bearer ${adminToken}`);
        expect(status.body.data.interval).toBe('30s');
        expect(status.body.data.interval_ms).toBe(30000);
        expect(status.body.data.scheduler_active).toBe(true);
    });

    test('قيمة غير مسموحة تُرفض بـ 400 ولا تغيّر الإعداد', async () => {
        const before = await query('SELECT value FROM app_settings WHERE key = $1', [KEY]);
        const res = await request(app)
            .put('/api/devices/discovery/settings')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ interval: '2m' });
        const after = await query('SELECT value FROM app_settings WHERE key = $1', [KEY]);

        expect(res.status).toBe(400);
        expect(after.rows[0].value).toBe(before.rows[0].value);
    });

    test('off يوقف الجلب التلقائي ويُحفظ في قاعدة البيانات', async () => {
        const res = await request(app)
            .put('/api/devices/discovery/settings')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ interval: 'off' });
        const stored = await query('SELECT value FROM app_settings WHERE key = $1', [KEY]);
        const status = await request(app)
            .get('/api/devices/discovery/status')
            .set('Authorization', `Bearer ${adminToken}`);

        expect(res.status).toBe(200);
        expect(res.body.data).toMatchObject({ interval: 'off', interval_minutes: 0 });
        expect(stored.rows[0].value).toBe('off');
        expect(status.body.data.interval).toBe('off');
        expect(status.body.data.scheduler_active).toBe(false);
    });

    test('3m تُطبَّق فوراً وتُحفظ وتنعكس في الحالة', async () => {
        const res = await request(app)
            .put('/api/devices/discovery/settings')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ interval: '3m' });
        const stored = await query('SELECT value FROM app_settings WHERE key = $1', [KEY]);
        const status = await request(app)
            .get('/api/devices/discovery/status')
            .set('Authorization', `Bearer ${adminToken}`);

        expect(res.status).toBe(200);
        expect(res.body.data).toMatchObject({ interval: '3m', interval_minutes: 3 });
        expect(stored.rows[0].value).toBe('3m');
        expect(status.body.data.interval_minutes).toBe(3);
        expect(status.body.data.interval).toBe('3m');
    });

    test('القيمة الرقمية القديمة (interval_minutes) تُحوَّل إلى مفتاح صالح', async () => {
        const res = await request(app)
            .put('/api/devices/discovery/settings')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ interval_minutes: 10 });
        const stored = await query('SELECT value FROM app_settings WHERE key = $1', [KEY]);

        expect(res.status).toBe(200);
        expect(res.body.data.interval).toBe('10m');
        expect(stored.rows[0].value).toBe('10m');
    });

    test('الفني لا يستطيع تغيير الفترة (403)', async () => {
        const techs = await query("SELECT id FROM users WHERE role = 'technician' ORDER BY id LIMIT 1");
        const token = jwt.sign({ userId: techs.rows[0].id }, config.jwt.secret, { expiresIn: '1h' });
        const res = await request(app)
            .put('/api/devices/discovery/settings')
            .set('Authorization', `Bearer ${token}`)
            .send({ interval: '1m' });

        expect(res.status).toBe(403);
    });

    describe('الجلب الخفيف عند الاستقرار', () => {
        const quiet = {
            routers_ok: 3,
            routers_failed: 0,
            seen_count: 498,
            new_count: 0,
            updated_count: 0,
            changed_count: 0,
            matched_count: 0,
            offline_count: 0,
            errors: [],
        };

        test('دورتان بلا تغيير تهدآن إلى 30 ثانية مع بقاء الإعداد 5s', () => {
            expect(discovery.hasAutoChanges(quiet)).toBe(false);
            expect(discovery.nextAutoDelay(5000, 0, quiet)).toBe(5000);
            expect(discovery.nextAutoDelay(5000, 1, quiet)).toBe(5000);
            expect(discovery.nextAutoDelay(5000, discovery.QUIET_CYCLES_BEFORE_BACKOFF, quiet))
                .toBe(discovery.QUIET_INTERVAL_MS);
        });

        test('أي تغيير أو خطأ يعيد الفترة السريعة فوراً', () => {
            const changes = [
                { new_count: 1 },
                { changed_count: 1 },
                { matched_count: 1 },
                { offline_count: 1 },
                { routers_failed: 1 },
                { errors: ['router timeout'] },
            ];
            for (const patch of changes) {
                const result = { ...quiet, ...patch };
                expect(discovery.hasAutoChanges(result)).toBe(true);
                expect(discovery.nextAutoDelay(5000, 9, result)).toBe(5000);
            }
        });

        test('لمسة last_seen الدورية وحدها لا تُخرج الجلب من الهدوء', () => {
            const touched = { ...quiet, updated_count: 494 };
            expect(discovery.hasAutoChanges(touched)).toBe(false);
            expect(discovery.nextAutoDelay(5000, 9, touched)).toBe(discovery.QUIET_INTERVAL_MS);
        });

        test('فترة مضبوطة أطول من 30 ثانية لا تُهدأ أكثر', () => {
            expect(discovery.nextAutoDelay(60000, 9, quiet)).toBe(60000);
        });
    });
});
