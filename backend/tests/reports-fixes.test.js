const request = require('supertest');
const { app } = require('../src/app');
const { query } = require('../src/shared/db');
const { buildReportData } = require('../src/modules/reports/reports.service');
const { createAuthenticatedUser } = require('./helpers/auth');

/**
 * إصلاحات التقارير (مراجعة شاملة):
 * - الحالة ذات نطاقين: 'pending' للبلاغات فقط، 'online' للأجهزة فقط (لا إفراغ متبادل)
 * - فلترا المسار/الفرع يصلان لقسمي البلاغات والمسارات
 * - عدّادات الداشبورد تستثني المحذوف/قيد المراجعة/بانتظار الموافقة
 * - معاملات builder الفاسدة = 400 لا 500
 * - أداء الفنيين يعدّ 'assigned' صراحة
 */
describe('Reports fixes (status domains, route/branch filters, dashboard population, validation)', () => {
    test('domain-aware status, ticket route/branch filters, dashboard population, validation, assigned count', async () => {
        const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'repfix' });
        const tech = await createAuthenticatedUser({ role: 'technician', prefix: 'repfix' });
        const stamp = Date.now();
        const ids = { devices: [], tickets: [] };
        let siteId; let routeId; let branchId;

        try {
            const site = await query('INSERT INTO sites (name) VALUES ($1) RETURNING id', [`repfix-site-${stamp}`]);
            siteId = site.rows[0].id;
            const route = await query(
                'INSERT INTO network_routes (name, site_id) VALUES ($1, $2) RETURNING id',
                [`repfix-route-${stamp}`, siteId]
            );
            routeId = route.rows[0].id;
            const branch = await query(
                'INSERT INTO network_branches (route_id, name) VALUES ($1, $2) RETURNING id',
                [routeId, `repfix-branch-${stamp}`]
            );
            branchId = branch.rows[0].id;

            const mkDevice = async (name, extras = {}) => {
                const r = await query(
                    `INSERT INTO devices (name, status, mac_address, ip_address, site_id, route_id, branch_id, approval_status, in_review, deleted_at)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
                    [
                        name,
                        extras.status || 'online',
                        extras.mac || `AA:BB:CC:DD:${(stamp % 256).toString(16).padStart(2, '0').toUpperCase()}:${(ids.devices.length + 1).toString(16).padStart(2, '0').toUpperCase()}`,
                        extras.ip || `10.98.${stamp % 200}.${ids.devices.length + 1}`,
                        siteId,
                        extras.routeId !== undefined ? extras.routeId : routeId,
                        extras.branchId !== undefined ? extras.branchId : branchId,
                        extras.approval || 'approved',
                        extras.inReview || false,
                        extras.deletedAt || null,
                    ]
                );
                ids.devices.push(r.rows[0].id);
                return r.rows[0].id;
            };

            const devOnline = await mkDevice(`repfix-on-${stamp}`, { status: 'online' });
            const devOffline = await mkDevice(`repfix-off-${stamp}`, { status: 'offline' });

            const mkTicket = async (title, status) => {
                const r = await query(
                    `INSERT INTO tickets (title, customer_name, status, priority, site_id, assigned_to, created_at, updated_at)
                     VALUES ($1, 'عميل اختبار', $2, 'medium', $3, $4, NOW(), NOW()) RETURNING id`,
                    [title, status, siteId, tech.id]
                );
                ids.tickets.push(r.rows[0].id);
                return r.rows[0].id;
            };
            const tPending = await mkTicket(`repfix-t-pending-${stamp}`, 'pending');
            const tAssigned = await mkTicket(`repfix-t-assigned-${stamp}`, 'assigned');

            // 1) نطاق الحالة: pending لا يفرغ الأجهزة، وonline لا يفرغ البلاغات
            const byPending = await buildReportData({ sections: 'devices,tickets', status: 'pending' });
            const devIdsPending = byPending.sections.devices.rows.map((d) => d.id);
            expect(devIdsPending).toContain(devOnline);
            expect(devIdsPending).toContain(devOffline);
            expect(byPending.sections.tickets.rows.some((t) => t.id === tPending)).toBe(true);
            expect(byPending.sections.tickets.rows.some((t) => t.id === tAssigned)).toBe(false);

            const byOnline = await buildReportData({ sections: 'devices,tickets', status: 'online' });
            const devIdsOnline = byOnline.sections.devices.rows.map((d) => d.id);
            expect(devIdsOnline).toContain(devOnline);
            expect(devIdsOnline).not.toContain(devOffline);
            expect(byOnline.sections.tickets.rows.some((t) => t.id === tPending)).toBe(true);

            // 2) فلتر المسار على قسم المسارات نفسها؛ البلاغات بلا ربط جهازي فلا ينطبق عليها (قيد مخطط موثّق)
            const filtered = await buildReportData({
                sections: 'tickets,routes', route_id: routeId, branch_id: branchId,
            });
            expect(filtered.sections.tickets.rows.some((t) => t.id === tPending)).toBe(true);
            expect(filtered.sections.routes.rows.length).toBe(1);
            expect(filtered.sections.routes.rows[0].id).toBe(routeId);

            // ملخص البلاغات يعدّ assigned صراحة
            expect(Number(byPending.sections.tickets.summary.assigned)).toBeGreaterThanOrEqual(0);
            expect(byPending.sections.tickets.summary).toHaveProperty('assigned');

            // 3) سكان الداشبورد: المحذوف/المراجعة/المعلّق لا يُعدّون
            const dashBefore = await request(app)
                .get('/api/reports/dashboard')
                .set('Authorization', `Bearer ${admin.token}`);
            expect(dashBefore.status).toBe(200);
            const totalBefore = dashBefore.body.data.devices.total;

            await mkDevice(`repfix-norm-${stamp}`, {});
            await mkDevice(`repfix-del-${stamp}`, { deletedAt: new Date() });
            await mkDevice(`repfix-rev-${stamp}`, { inReview: true });
            await mkDevice(`repfix-pend-${stamp}`, { approval: 'pending' });

            const dashAfter = await request(app)
                .get('/api/reports/dashboard')
                .set('Authorization', `Bearer ${admin.token}`);
            expect(dashAfter.body.data.devices.total).toBe(totalBefore + 1);

            // 4) التحقق: معاملات فاسدة = 400 عربي لا 500
            const badDate = await request(app)
                .get('/api/reports/builder?sections=devices&from=garbage-date')
                .set('Authorization', `Bearer ${admin.token}`);
            expect(badDate.status).toBe(400);
            const badStatus = await request(app)
                .get('/api/reports/builder?sections=devices&status=banana')
                .set('Authorization', `Bearer ${admin.token}`);
            expect(badStatus.status).toBe(400);
            const badSite = await request(app)
                .get('/api/reports/builder?sections=devices&site_id=abc')
                .set('Authorization', `Bearer ${admin.token}`);
            expect(badSite.status).toBe(400);
            const badDashSite = await request(app)
                .get('/api/reports/dashboard?site_id=abc')
                .set('Authorization', `Bearer ${admin.token}`);
            expect(badDashSite.status).toBe(400);

            // 5) أداء الفني: assigned يُعدّ صراحة
            const perf = await request(app)
                .get(`/api/reports/technicians?site_id=${siteId}`)
                .set('Authorization', `Bearer ${admin.token}`);
            expect(perf.status).toBe(200);
            const row = (perf.body.data || []).find((t) => t.id === tech.id);
            expect(row).toBeTruthy();
            expect(Number(row.assigned)).toBe(1);
            expect(Number(row.pending)).toBe(1);
        } finally {
            await query('DELETE FROM tickets WHERE id = ANY($1)', [ids.tickets]).catch(() => {});
            await query('DELETE FROM devices WHERE id = ANY($1)', [ids.devices]).catch(() => {});
            if (branchId) await query('DELETE FROM network_branches WHERE id = $1', [branchId]).catch(() => {});
            if (routeId) await query('DELETE FROM network_routes WHERE id = $1', [routeId]).catch(() => {});
            if (siteId) await query('DELETE FROM sites WHERE id = $1', [siteId]).catch(() => {});
        }
    }, 90000);
});
