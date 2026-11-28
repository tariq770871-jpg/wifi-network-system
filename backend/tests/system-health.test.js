const request = require('supertest');
const { app } = require('../src/app');
const { createAuthenticatedUser } = require('./helpers/auth');

describe('System health API — تنبيهات الإعدادات', () => {
    test('GET /api/system/health returns 401 without auth', async () => {
        const res = await request(app).get('/api/system/health');
        expect(res.status).toBe(401);
    });

    test('technician cannot read server error log', async () => {
        const { token } = await createAuthenticatedUser({ role: 'technician', prefix: 'health' });
        const res = await request(app)
            .get('/api/system/health')
            .set('Authorization', `Bearer ${token}`);
        expect(res.status).toBe(403);
    });

    test('admin gets bounded log excerpt + discovery state', async () => {
        const { token } = await createAuthenticatedUser({ role: 'admin', prefix: 'health' });
        const res = await request(app)
            .get('/api/system/health')
            .set('Authorization', `Bearer ${token}`);
        expect(res.status).toBe(200);
        expect(res.body.success).toBe(true);
        expect(res.body.data).toHaveProperty('errorLog');
        expect(res.body.data.errorLog.excerpt.length).toBeLessThanOrEqual(800);
        expect(res.body.data.discovery).toHaveProperty('interval');
        expect(typeof res.body.data.discovery.schedulerActive).toBe('boolean');
    });
});
