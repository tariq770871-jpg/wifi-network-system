const request = require('supertest');
const express = require('express');
const { ipKeyGenerator } = require('express-rate-limit');
const { app } = require('../src/app');
const { createAuthenticatedUser } = require('./helpers/auth');
const { createLoginLimiter, loginKey } = require('../src/shared/middleware/login-rate-limit');

/**
 * اختبارات تحصين الوصول العام (Tailscale Funnel)
 * - /api-docs للمدير فقط
 * - CORS: رفض الأصول العامة الغريبة مع السماح بـ localhost/LAN
 * - عدم تسريب stack traces افتراضياً
 * - حد محاولات الدخول
 */
describe('Public access hardening', () => {
    describe('/api-docs — admin only', () => {
        test('browser without a session is redirected to the app', async () => {
            const res = await request(app)
                .get('/api-docs/')
                .set('Accept', 'text/html');
            expect(res.status).toBe(302);
            expect(res.headers.location).toBe('/');
        });

        test('API client without a token gets 401', async () => {
            const res = await request(app)
                .get('/api-docs/')
                .set('Accept', 'application/json');
            expect(res.status).toBe(401);
        });

        test('non-admin gets 403', async () => {
            const { token } = await createAuthenticatedUser({ role: 'technician', prefix: 'docs403' });
            const res = await request(app)
                .get('/api-docs/')
                .set('Authorization', `Bearer ${token}`);
            expect(res.status).toBe(403);
        });

        test('admin gets 200 (Swagger UI)', async () => {
            const { token } = await createAuthenticatedUser({ role: 'admin', prefix: 'docs200' });
            const res = await request(app)
                .get('/api-docs/')
                .set('Authorization', `Bearer ${token}`);
            expect(res.status).toBe(200);
            expect(res.text).toMatch(/swagger/i);
        });
    });

    describe('CORS allowlist', () => {
        test('rejects an unknown public origin (no CORS header)', async () => {
            const res = await request(app)
                .get('/health')
                .set('Origin', 'https://evil.example');
            expect(res.headers['access-control-allow-origin']).toBeUndefined();
        });

        test('allows a localhost dev origin', async () => {
            const res = await request(app)
                .get('/health')
                .set('Origin', 'http://localhost:5173');
            expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
        });

        test('allows a private LAN origin (multi-device access)', async () => {
            const res = await request(app)
                .get('/health')
                .set('Origin', 'http://192.168.1.50:3000');
            expect(res.headers['access-control-allow-origin']).toBe('http://192.168.1.50:3000');
        });
    });

    describe('error stack exposure', () => {
        function runErrorHandler() {
            const errorHandler = require('../src/shared/middleware/errorHandler');
            const res = {
                statusCode: 0,
                body: null,
                status(code) { this.statusCode = code; return this; },
                json(payload) { this.body = payload; return this; },
            };
            const req = { id: 'test-req', method: 'GET', originalUrl: '/boom', t: (k) => k };
            errorHandler(new Error('boom'), req, res, () => {});
            return res;
        }

        test('stack is hidden by default (local prod runs NODE_ENV=development)', () => {
            const res = runErrorHandler();
            expect(res.statusCode).toBe(500);
            expect(res.body.stack).toBeUndefined();
        });

        test('stack appears only with explicit EXPOSE_ERROR_STACK=true in development', () => {
            const prevEnv = process.env.NODE_ENV;
            const prevFlag = process.env.EXPOSE_ERROR_STACK;
            process.env.NODE_ENV = 'development';
            process.env.EXPOSE_ERROR_STACK = 'true';
            try {
                const res = runErrorHandler();
                expect(res.body.stack).toBeDefined();
            } finally {
                process.env.NODE_ENV = prevEnv;
                process.env.EXPOSE_ERROR_STACK = prevFlag;
            }
        });
    });

    describe('login rate limit', () => {
        test('key combines username and IP (prevents one user locking out everyone)', () => {
            const key = loginKey({ ip: '1.2.3.4', body: { username: '  Admin ' } });
            expect(key).toBe(`${ipKeyGenerator('1.2.3.4')}:admin`);
        });

        test('blocks after the configured number of failed attempts', async () => {
            const isolated = express();
            isolated.use(express.json());
            isolated.post('/login', createLoginLimiter({ max: 2 }), (req, res) => {
                res.status(401).json({ success: false });
            });

            const username = `brute_${Date.now()}`;
            const attempt = () => request(isolated).post('/login').send({ username, password: 'wrong' });

            expect((await attempt()).status).toBe(401);
            expect((await attempt()).status).toBe(401);
            expect((await attempt()).status).toBe(429);
        });

        test('successful logins do not count toward the failure limit', async () => {
            const isolated = express();
            isolated.use(express.json());
            isolated.post('/login', createLoginLimiter({ max: 1 }), (req, res) => {
                res.status(200).json({ success: true });
            });

            const username = `ok_${Date.now()}`;
            for (let i = 0; i < 5; i += 1) {
                const res = await request(isolated).post('/login').send({ username, password: 'right' });
                expect(res.status).toBe(200);
            }
        });
    });
});
