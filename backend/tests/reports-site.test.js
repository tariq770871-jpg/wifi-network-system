/** اختبارات التزام التقارير بالشبكة المختارة — مثل الداشبورد تماماً. */
const request = require('supertest');
const jwt = require('jsonwebtoken');
const { app } = require('../src/app');
const config = require('../src/shared/config');
const { query } = require('../src/shared/db');

const countOf = (rows, status) => Number(rows?.find((r) => r.status === status)?.count || 0);

describe('التقارير حسب الشبكة المختارة', () => {
    let adminToken;
    let techId;
    let siteA;
    let siteB;
    let ticketA;
    let ticketB;

    beforeAll(async () => {
        const admins = await query("SELECT id FROM users WHERE role = 'admin' ORDER BY id LIMIT 1");
        adminToken = jwt.sign({ userId: admins.rows[0].id }, config.jwt.secret, { expiresIn: '1h' });
        const techs = await query("SELECT id FROM users WHERE role = 'technician' ORDER BY id LIMIT 1");
        techId = techs.rows[0].id;

        const a = await query(
            "INSERT INTO sites (name) VALUES ($1) RETURNING id",
            [`ReportSiteA-${Date.now()}`]
        );
        const b = await query(
            "INSERT INTO sites (name) VALUES ($1) RETURNING id",
            [`ReportSiteB-${Date.now()}`]
        );
        siteA = a.rows[0].id;
        siteB = b.rows[0].id;

        ticketA = await query(
            `INSERT INTO tickets (title, customer_name, description, priority, status, created_by, assigned_to, site_id)
             VALUES ($1, $2, $3, 'low', 'completed', $4, $5, $6) RETURNING id`,
            ['تذكرة شبكة أ', 'عميل أ', 'اختبار التقرير', admins.rows[0].id, techId, siteA]
        );
        ticketB = await query(
            `INSERT INTO tickets (title, customer_name, description, priority, status, created_by, assigned_to, site_id)
             VALUES ($1, $2, $3, 'low', 'pending', $4, $5, $6) RETURNING id`,
            ['تذكرة شبكة ب', 'عميل ب', 'اختبار التقرير', admins.rows[0].id, techId, siteB]
        );
    });

    afterAll(async () => {
        const ids = [ticketA?.rows?.[0]?.id, ticketB?.rows?.[0]?.id].filter(Boolean);
        if (ids.length) await query('DELETE FROM tickets WHERE id = ANY($1::int[])', [ids]).catch(() => {});
        const sites = [siteA, siteB].filter(Boolean);
        if (sites.length) await query('DELETE FROM sites WHERE id = ANY($1::int[])', [sites]).catch(() => {});
    });

    test('عدادات الداشبورد المستخدمة في التقارير تُحصر بالشبكة', async () => {
        const a = await request(app)
            .get(`/api/reports/dashboard?site_id=${siteA}`)
            .set('Authorization', `Bearer ${adminToken}`);
        expect(a.status).toBe(200);
        expect(countOf(a.body.data.tickets, 'completed')).toBe(1);
        expect(countOf(a.body.data.tickets, 'pending')).toBe(0);

        const b = await request(app)
            .get(`/api/reports/dashboard?site_id=${siteB}`)
            .set('Authorization', `Bearer ${adminToken}`);
        expect(b.status).toBe(200);
        expect(countOf(b.body.data.tickets, 'pending')).toBe(1);
        expect(countOf(b.body.data.tickets, 'completed')).toBe(0);

        const all = await request(app)
            .get('/api/reports/dashboard')
            .set('Authorization', `Bearer ${adminToken}`);
        expect(countOf(all.body.data.tickets, 'completed')).toBeGreaterThanOrEqual(1);
        expect(countOf(all.body.data.tickets, 'pending')).toBeGreaterThanOrEqual(1);
    });

    test('أداء الفني يُحصر بالشبكة أيضاً', async () => {
        const a = await request(app)
            .get(`/api/reports/technicians?site_id=${siteA}`)
            .set('Authorization', `Bearer ${adminToken}`);
        expect(a.status).toBe(200);
        const techA = a.body.data.find((t) => t.id === techId);
        expect(Number(techA.completed)).toBe(1);
        expect(Number(techA.pending)).toBe(0);

        const b = await request(app)
            .get(`/api/reports/technicians?site_id=${siteB}`)
            .set('Authorization', `Bearer ${adminToken}`);
        const techB = b.body.data.find((t) => t.id === techId);
        expect(Number(techB.completed)).toBe(0);
        expect(Number(techB.pending)).toBe(1);
    });
});
