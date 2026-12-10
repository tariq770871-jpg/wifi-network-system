const request = require('supertest');
const jwt = require('jsonwebtoken');
const { app } = require('../src/app');
const config = require('../src/shared/config');
const { createAuthenticatedUser } = require('./helpers/auth');

/**
 * مدة الجلسة 72 ساعة (قُلّصت من 7 أيام)
 * - JWT exp-iat = config.jwt.ttlMs
 * - كوكي "تذكرني" Max-Age مطابق لمدة الجلسة
 */
describe('Session lifetime (72h)', () => {
    test('config defaults to a 72-hour session', () => {
        expect(config.jwt.ttlHours).toBe(72);
        expect(config.jwt.expiresIn).toBe('72h');
        expect(config.jwt.ttlMs).toBe(72 * 60 * 60 * 1000);
    });

    test('issued JWT expires after the session TTL', async () => {
        const { token } = await createAuthenticatedUser({ role: 'technician', prefix: 'sess72' });
        const decoded = jwt.decode(token);
        expect(decoded.exp - decoded.iat).toBe(Math.floor(config.jwt.ttlMs / 1000));
    });

    test('remember-me cookie Max-Age matches the JWT lifetime', async () => {
        const { username } = await createAuthenticatedUser({ role: 'technician', prefix: 'sessck' });
        const res = await request(app)
            .post('/api/auth/login')
            .send({ username, password: 'secret123' });
        expect(res.status).toBe(200);
        const cookies = res.headers['set-cookie'] || [];
        const joined = cookies.join('; ');
        expect(joined).toMatch(/token=/);
        expect(joined).toContain(`Max-Age=${Math.floor(config.jwt.ttlMs / 1000)}`);
    });

    test('without remember-me the cookie is a browser-session cookie', async () => {
        const { username } = await createAuthenticatedUser({ role: 'technician', prefix: 'sessno' });
        const res = await request(app)
            .post('/api/auth/login')
            .send({ username, password: 'secret123', remember: false });
        expect(res.status).toBe(200);
        const joined = (res.headers['set-cookie'] || []).join('; ');
        expect(joined).not.toMatch(/Max-Age/i);
    });
});
