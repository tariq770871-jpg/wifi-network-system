const request = require('supertest');
const { app } = require('../src/app');
const config = require('../src/shared/config');
const { createAuthenticatedUser } = require('./helpers/auth');

/**
 * المرحلة 4 — بيئة الإنتاج الآمنة
 * - SSL قاعدة البيانات منفصل عن NODE_ENV (المحلي بلا SSL، السحابي بsslmode)
 * - كوكي الجلسة Secure حسب بروتوكول الطلب الفعلي (HTTPS نعم / LAN HTTP لا)
 * - /health يبلّغ حالة المخطط الفعلية (current/behind) بجانب حالة إقلاع migrations
 * - سقف المواقع 500 (limit=200 لم يعد مرفوضاً)
 */
describe('Phase 4 production env safety', () => {
    describe('dbSslEnabled (decoupled from NODE_ENV)', () => {
        test('local postgres without sslmode -> no SSL', () => {
            expect(config.dbSslEnabled('postgresql://wifi:wifi@localhost:5432/wifi_network', undefined)).toBe(false);
            expect(config.dbSslEnabled('postgresql://wifi:wifi@localhost:5432/wifi_network', 'false')).toBe(false);
        });

        test('explicit DB_SSL=true -> SSL', () => {
            expect(config.dbSslEnabled('postgresql://wifi:wifi@localhost:5432/wifi_network', 'true')).toBe(true);
        });

        test('sslmode=require in URL -> SSL (cloud)', () => {
            expect(config.dbSslEnabled('postgresql://user:pass@ep-xxx.neon.tech/db?sslmode=require', undefined)).toBe(true);
            expect(config.dbSslEnabled('postgres://user:pass@host/db?SSLMode=REQUIRE', undefined)).toBe(true);
        });

        test('live config does not force SSL for the local test database', () => {
            expect(config.database.ssl).toBe(false);
        });
    });

    describe('session cookie Secure flag follows request protocol', () => {
        test('HTTPS (X-Forwarded-Proto) -> Secure cookie', async () => {
            const { username } = await createAuthenticatedUser({ role: 'technician', prefix: 'ckhttps' });
            const res = await request(app)
                .post('/api/auth/login')
                .set('X-Forwarded-Proto', 'https')
                .send({ username, password: 'secret123' });
            expect(res.status).toBe(200);
            const joined = (res.headers['set-cookie'] || []).join('; ');
            expect(joined).toContain('; Secure');
        });

        test('plain HTTP (LAN) -> cookie without Secure (not broken)', async () => {
            const { username } = await createAuthenticatedUser({ role: 'technician', prefix: 'ckhttp' });
            const res = await request(app)
                .post('/api/auth/login')
                .send({ username, password: 'secret123' });
            expect(res.status).toBe(200);
            const joined = (res.headers['set-cookie'] || []).join('; ');
            expect(joined).not.toContain('; Secure');
            expect(joined).toContain('HttpOnly');
        });
    });

    describe('/health schema reporting', () => {
        test('reports schema=current on a migrated database', async () => {
            const res = await request(app).get('/health');
            expect(res.status).toBe(200);
            expect(res.body.schema).toBe('current');
            expect(res.body.migration).toBeDefined();
        });
    });

    describe('sites pagination limit', () => {
        test('limit=200 is accepted (not 400)', async () => {
            const { token } = await createAuthenticatedUser({ role: 'admin', prefix: 'sites200' });
            const res = await request(app)
                .get('/api/sites?page=1&limit=200')
                .set('Authorization', `Bearer ${token}`);
            expect(res.status).toBe(200);
        });

        test('limit=501 is still rejected', async () => {
            const { token } = await createAuthenticatedUser({ role: 'admin', prefix: 'sites501' });
            const res = await request(app)
                .get('/api/sites?page=1&limit=501')
                .set('Authorization', `Bearer ${token}`);
            expect(res.status).toBe(400);
        });
    });
});
