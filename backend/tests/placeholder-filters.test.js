const request = require('supertest');
const { app } = require('../src/app');
const { query } = require('../src/shared/db');
const { buildReportData } = require('../src/modules/reports/reports.service');
const { createAuthenticatedUser } = require('./helpers/auth');

/**
 * اختبار انحدار: معاملات SQL الوهمية `${params.length}` بدل `$${params.length}`
 * كانت تسبب 500 عند أي فلتر فعلي في:
 * - GET /api/network-routes/branches?route_id= / ?site_id=
 * - GET /api/devices?approval_status=
 * - buildReportData بفلاتر (site/route/branch/status/from/to)
 */
describe('SQL placeholder filters (branches / approval / report builder)', () => {
    test('branches list filters, devices approval_status filter, and filtered report builder all work', async () => {
        const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'ph' });
        const stamp = Date.now();
        const siteName = `ph-site-${stamp}`;
        const ids = { tickets: [], devices: [] };
        let siteId; let routeId; let branchId;

        try {
            const site = await query('INSERT INTO sites (name) VALUES ($1) RETURNING id', [siteName]);
            siteId = site.rows[0].id;

            const routeRes = await request(app)
                .post('/api/network-routes')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ name: `ph-route-${stamp}`, site_id: siteId });
            expect(routeRes.status).toBe(201);
            routeId = routeRes.body.data.id;

            const branchRes = await request(app)
                .post('/api/network-routes/branches')
                .set('Authorization', `Bearer ${admin.token}`)
                .send({ route_id: routeId, name: `ph-branch-${stamp}` });
            expect(branchRes.status).toBe(201);
            branchId = branchRes.body.data.id;

            // قائمة الفروع بفلتر المسار والشبكة (كانت 500 قبل الإصلاح)
            const byRoute = await request(app)
                .get(`/api/network-routes/branches?route_id=${routeId}`)
                .set('Authorization', `Bearer ${admin.token}`);
            expect(byRoute.status).toBe(200);
            expect((byRoute.body.data || []).some((b) => b.id === branchId)).toBe(true);

            const bySite = await request(app)
                .get(`/api/network-routes/branches?site_id=${siteId}`)
                .set('Authorization', `Bearer ${admin.token}`);
            expect(bySite.status).toBe(200);
            expect((bySite.body.data || []).some((b) => b.id === branchId)).toBe(true);

            // أجهزة الاختبار
            const mkDevice = async (name, status, approval) => {
                const r = await query(
                    `INSERT INTO devices (name, status, approval_status, site_id, route_id, branch_id)
                     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
                    [name, status, approval, siteId, routeId, branchId]
                );
                ids.devices.push(r.rows[0].id);
                return r.rows[0].id;
            };
            const devOnline = await mkDevice(`ph-dev-online-${stamp}`, 'online', 'approved');
            const devOffline = await mkDevice(`ph-dev-offline-${stamp}`, 'offline', 'approved');
            const devPending = await mkDevice(`ph-dev-pending-${stamp}`, 'offline', 'pending');

            // فلتر الموافقة في قائمة الأجهزة (كان 500 قبل الإصلاح)
            const pendingList = await request(app)
                .get('/api/devices?approval_status=pending&limit=100')
                .set('Authorization', `Bearer ${admin.token}`);
            expect(pendingList.status).toBe(200);
            const pendingIds = (pendingList.body.data.items || []).map((d) => d.id);
            expect(pendingIds).toContain(devPending);
            expect(pendingIds).not.toContain(devOnline);

            // بلاغات الاختبار
            const mkTicket = async (title, status) => {
                const r = await query(
                    `INSERT INTO tickets (title, customer_name, status, priority, site_id, created_at, updated_at)
                     VALUES ($1, 'عميل اختبار', $2, 'medium', $3, NOW(), NOW()) RETURNING id`,
                    [title, status, siteId]
                );
                ids.tickets.push(r.rows[0].id);
                return r.rows[0].id;
            };
            const tPending = await mkTicket(`ph-ticket-pending-${stamp}`, 'pending');
            const tCompleted = await mkTicket(`ph-ticket-completed-${stamp}`, 'completed');

            // باني التقارير بكل الفلاتر معاً (كل الأسطر الثابتة في reports.service)
            const past = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
            const future = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
            const report = await buildReportData({
                sections: 'devices,tickets,routes,branches',
                site_id: siteId,
                route_id: routeId,
                branch_id: branchId,
                status: 'online',
                from: past,
                to: future,
            });

            const devRows = report.sections.devices.rows;
            expect(devRows.some((d) => d.id === devOnline)).toBe(true);
            expect(devRows.some((d) => d.id === devOffline)).toBe(false); // فلتر status=online
            expect(devRows.every((d) => d.site_name === siteName)).toBe(true);

            // قسم البلاغات يُرشّح بـ status العام نفسه (online هنا) — المهم: لا استثناء
            // ونطاق التاريخ/الموقع مطبقان على قسم الأجهزة أعلاه. نعيد البناء بحالة بلاغات:
            const report2 = await buildReportData({
                sections: 'tickets,routes,branches',
                site_id: siteId,
                route_id: routeId,
                status: 'pending',
                from: past,
                to: future,
            });
            expect(report2.sections.tickets.rows.some((t) => t.id === tPending)).toBe(true);
            expect(report2.sections.tickets.rows.some((t) => t.id === tCompleted)).toBe(false);
            expect(report2.sections.routes.rows.some((r) => r.id === routeId)).toBe(true);
            expect(report2.sections.branches.rows.some((b) => b.id === branchId)).toBe(true);
        } finally {
            await query('DELETE FROM tickets WHERE id = ANY($1)', [ids.tickets]).catch(() => {});
            await query('DELETE FROM devices WHERE id = ANY($1)', [ids.devices]).catch(() => {});
            if (branchId) await query('DELETE FROM network_branches WHERE id = $1', [branchId]).catch(() => {});
            if (routeId) await query('DELETE FROM network_routes WHERE id = $1', [routeId]).catch(() => {});
            if (siteId) await query('DELETE FROM sites WHERE id = $1', [siteId]).catch(() => {});
        }
    }, 60000);
});
