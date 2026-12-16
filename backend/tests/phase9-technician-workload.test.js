const request = require('supertest');
const { app } = require('../src/app');
const { query } = require('../src/shared/db');
const { createAuthenticatedUser } = require('./helpers/auth');

/**
 * المرحلة 9 (بند الدمج) — جدول مهام الفنيين:
 * GET /api/reports/technician-workload
 * - مدير/دعم: تجميع كل الفنيين + حوض بلا إسناد + أجهزة صيانة
 * - فني: مهامه فقط (نطاق ذاتي مفروض خادمياً)
 */
describe('Technician workload (tickets + maintenance board)', () => {
    test('groups open tickets per technician with stale flags, unassigned pool, maintenance list; technician scoped to self', async () => {
        const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'workld' });
        const techA = await createAuthenticatedUser({ role: 'technician', prefix: 'workld' });
        const techB = await createAuthenticatedUser({ role: 'technician', prefix: 'workld' });
        const stamp = Date.now();

        const site = await query('INSERT INTO sites (name) VALUES ($1) RETURNING id', [`workld-site-${stamp}`]);
        const siteId = site.rows[0].id;

        const insertTicket = (title, status, priority, assignedTo, ageHours, phone = null) => query(
            `INSERT INTO tickets (title, customer_name, customer_phone, status, priority, assigned_to, site_id, created_at, updated_at)
             VALUES ($1, 'عميل اختبار', $2, $3, $4, $5, $6, NOW() - ($7::int * INTERVAL '1 hour'), NOW() - ($7::int * INTERVAL '1 hour'))
             RETURNING id`,
            [title, phone, status, priority, assignedTo, siteId, ageHours]
        );

        const t1 = await insertTicket(`workld-a-fresh-${stamp}`, 'pending', 'urgent', techA.id, 1, '770123456');
        const t2 = await insertTicket(`workld-a-stale-${stamp}`, 'in_progress', 'high', techA.id, 72);
        const t3 = await insertTicket(`workld-b-${stamp}`, 'assigned', 'medium', techB.id, 2);
        const t4 = await insertTicket(`workld-unassigned-${stamp}`, 'pending', 'low', null, 3);
        const t5 = await query(
            `INSERT INTO tickets (title, customer_name, status, priority, assigned_to, site_id, created_at, updated_at)
             VALUES ($1, 'عميل اختبار', 'pending', 'low', $2, NULL, NOW(), NOW()) RETURNING id`,
            [`workld-a-nosite-${stamp}`, techA.id]
        );
        const device = await query(
            `INSERT INTO devices (name, status, site_id, maintenance_at) VALUES ($1, 'offline', $2, NOW() - INTERVAL '3 days') RETURNING id`,
            [`workld-maint-${stamp}`, siteId]
        );

        try {
            const res = await request(app)
                .get(`/api/reports/technician-workload?site_id=${siteId}`)
                .set('Authorization', `Bearer ${admin.token}`);
            expect(res.status).toBe(200);
            const data = res.body.data;

            const rowA = data.technicians.find((t) => t.id === techA.id);
            expect(rowA.open_count).toBe(3);
            expect(rowA.in_progress).toBe(1);
            expect(rowA.stale_count).toBe(1);
            expect(rowA.tickets.map((t) => t.id)).toEqual(expect.arrayContaining([t1.rows[0].id, t2.rows[0].id, t5.rows[0].id]));
            const staleTicket = rowA.tickets.find((t) => t.id === t2.rows[0].id);
            expect(staleTicket.stale).toBe(true);
            const freshTicket = rowA.tickets.find((t) => t.id === t1.rows[0].id);
            expect(freshTicket.customer_phone).toBe('770123456');

            const rowB = data.technicians.find((t) => t.id === techB.id);
            expect(rowB.open_count).toBe(1);

            expect(data.unassigned.open_count).toBeGreaterThanOrEqual(1);
            expect(data.unassigned.tickets.some((t) => t.id === t4.rows[0].id)).toBe(true);
            expect(data.maintenance.count).toBeGreaterThanOrEqual(1);
            expect(data.maintenance.devices.some((d) => d.id === device.rows[0].id)).toBe(true);

            // نطاق الفني: نفسه فقط، وحوض بلا إسناد فارغ
            const mine = await request(app)
                .get(`/api/reports/technician-workload?site_id=${siteId}`)
                .set('Authorization', `Bearer ${techA.token}`);
            expect(mine.status).toBe(200);
            expect(mine.body.data.technicians).toHaveLength(1);
            expect(mine.body.data.technicians[0].id).toBe(techA.id);
            expect(mine.body.data.unassigned.open_count).toBe(0);

            expect((await request(app).get('/api/reports/technician-workload')).status).toBe(401);
        } finally {
            await query('DELETE FROM tickets WHERE id = ANY($1)', [[t1.rows[0].id, t2.rows[0].id, t3.rows[0].id, t4.rows[0].id, t5.rows[0].id]]).catch(() => {});
            await query('DELETE FROM devices WHERE id = $1', [device.rows[0].id]).catch(() => {});
            await query('DELETE FROM sites WHERE id = $1', [siteId]).catch(() => {});
        }
    }, 30000);

    test('tickets list under a site filter still includes no-site tickets (never silently hidden)', async () => {
        const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'tickns' });
        const stamp = Date.now();
        const siteA = await query('INSERT INTO sites (name) VALUES ($1) RETURNING id', [`tickns-a-${stamp}`]);
        const siteB = await query('INSERT INTO sites (name) VALUES ($1) RETURNING id', [`tickns-b-${stamp}`]);
        const mk = (title, siteId) => query(
            `INSERT INTO tickets (title, customer_name, status, priority, site_id) VALUES ($1, 'عميل', 'pending', 'medium', $2) RETURNING id`,
            [title, siteId]
        );
        const inA = await mk(`tickns-in-a-${stamp}`, siteA.rows[0].id);
        const inB = await mk(`tickns-in-b-${stamp}`, siteB.rows[0].id);
        const noSite = await mk(`tickns-nosite-${stamp}`, null);
        try {
            const res = await request(app)
                .get(`/api/tickets?site_id=${siteA.rows[0].id}&limit=100`)
                .set('Authorization', `Bearer ${admin.token}`);
            expect(res.status).toBe(200);
            const ids = (res.body.data.items || []).map((t) => t.id);
            expect(ids).toContain(inA.rows[0].id);
            expect(ids).toContain(noSite.rows[0].id);
            expect(ids).not.toContain(inB.rows[0].id);
        } finally {
            await query('DELETE FROM tickets WHERE id = ANY($1)', [[inA.rows[0].id, inB.rows[0].id, noSite.rows[0].id]]).catch(() => {});
            await query('DELETE FROM sites WHERE id = ANY($1)', [[siteA.rows[0].id, siteB.rows[0].id]]).catch(() => {});
        }
    }, 20000);

    test('بلاغات الفني المعطّل تبقى في بطاقته (is_active=false) ولا تسقط في حوض «بلا إسناد»', async () => {
        const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'workinactive' });
        const inactiveTech = await createAuthenticatedUser({ role: 'technician', prefix: 'workinactive' });
        const stamp = Date.now();

        // نعطّل الفني بعد إنشائه ثم نُسند بلاغاً مفتوحاً إليه مباشرة (محاكاة بيانات قائمة)
        await query('UPDATE users SET is_active = false WHERE id = $1', [inactiveTech.id]);
        const ticket = await query(
            `INSERT INTO tickets (title, customer_name, status, priority, assigned_to)
             VALUES ($1, 'عميل معطّل', 'assigned', 'high', $2) RETURNING id`,
            [`workinactive-${stamp}`, inactiveTech.id]
        );
        const ticketId = ticket.rows[0].id;

        try {
            const res = await request(app)
                .get('/api/reports/technician-workload')
                .set('Authorization', `Bearer ${admin.token}`);
            expect(res.status).toBe(200);
            const data = res.body.data;

            const row = data.technicians.find((t) => t.id === inactiveTech.id);
            expect(row).toBeDefined();
            expect(row.is_active).toBe(false);
            expect(row.open_count).toBe(1);
            expect(row.tickets.map((t) => t.id)).toContain(ticketId);
            expect(data.technicians.some((t) => t.id === admin.id)).toBe(false);
            // ليس في حوض «بلا إسناد» — الحوض للمسند=null فقط
            expect(data.unassigned.tickets.some((t) => t.id === ticketId)).toBe(false);
        } finally {
            await query('DELETE FROM tickets WHERE id = $1', [ticketId]).catch(() => {});
        }
    }, 30000);

    test('عدّاد أجهزة الصيانة الحقيقي من COUNT(*) وليس من طول القائمة المحدودة بـ 20', async () => {
        const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'workmaint' });
        const stamp = Date.now();
        const site = await query('INSERT INTO sites (name) VALUES ($1) RETURNING id', [`workmaint-site-${stamp}`]);
        const siteId = site.rows[0].id;
        const inserted = await query(
            `INSERT INTO devices (name, status, site_id, maintenance_at)
             SELECT $1 || '-' || g, 'offline', $2, NOW() - (g || ' hours')::interval
             FROM generate_series(1, 22) AS g
             RETURNING id`,
            [`workmaint-${stamp}`, siteId]
        );
        const ids = inserted.rows.map((r) => r.id);

        try {
            const res = await request(app)
                .get(`/api/reports/technician-workload?site_id=${siteId}`)
                .set('Authorization', `Bearer ${admin.token}`);
            expect(res.status).toBe(200);
            const m = res.body.data.maintenance;

            const expected = await query(
                `SELECT COUNT(*)::int AS total FROM devices d
                 WHERE d.maintenance_at IS NOT NULL AND d.deleted_at IS NULL
                   AND COALESCE(d.is_home_device, false) = false
                   AND (d.site_id = $1 OR d.site_id IS NULL)`,
                [siteId]
            );
            expect(m.count).toBe(expected.rows[0].total);
            expect(m.count).toBeGreaterThanOrEqual(22);
            expect(m.devices).toHaveLength(20);
            expect(m.shown).toBe(20);
            expect(m.has_more).toBe(true);
            // الأقدم صيانةً أولاً
            const stamps = m.devices.map((d) => new Date(d.maintenance_at).getTime());
            expect(stamps).toEqual([...stamps].sort((a, b) => a - b));
        } finally {
            await query('DELETE FROM devices WHERE id = ANY($1)', [ids]).catch(() => {});
            await query('DELETE FROM sites WHERE id = $1', [siteId]).catch(() => {});
        }
    }, 30000);
});
