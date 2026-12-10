const { query } = require('../../shared/db');
const { success, error } = require('../../shared/utils/response');

/**
 * @swagger
 * /api/reports/dashboard:
 *   get:
 *     tags: [Reports]
 *     summary: إحصائيات الداشبورد
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: إحصائيات شاملة
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 tickets:
 *                   type: array
 *                   items:
 *                     type: object
 *                     properties:
 *                       status: { type: string }
 *                       count: { type: integer }
 *                 technicians:
 *                   type: object
 *                 monthly_tickets:
 *                   type: array
 */
const getDashboardStats = async (req, res) => {
    try {
        // FEATURE: الشبكات/المواقع — ?site_id=N يحصر إحصائيات الداشبورد في الشبكة المختارة
        // (شاشة اختيار الشبكة في الواجهة تمرر الشبكة بعد دخول الفني)
        const siteId = req.query.site_id && Number.isInteger(Number(req.query.site_id))
            ? Number(req.query.site_id)
            : null;
        const ticketsWhere = siteId ? 'WHERE site_id = $1' : '';
        const ticketsParams = siteId ? [siteId] : [];

        const ticketsStats = await query(`
            SELECT status, COUNT(*) as count
            FROM tickets
            ${ticketsWhere}
            GROUP BY status
        `, ticketsParams);

        const techniciansStats = await query(`
            SELECT
                COUNT(*) as total,
                COUNT(CASE WHEN is_active THEN 1 END) as active,
                COUNT(CASE WHEN tracking_enabled THEN 1 END) as tracking
            FROM users
            WHERE role = 'technician'
        `);

        const monthlyTickets = await query(`
            SELECT
                DATE_TRUNC('day', created_at) as date,
                COUNT(*) as count
            FROM tickets
            WHERE created_at >= NOW() - INTERVAL '30 days'
              ${siteId ? 'AND site_id = $1' : ''}
            GROUP BY DATE_TRUNC('day', created_at)
            ORDER BY date
        `, ticketsParams);

        // مزامنة التبويبات: الداشبورد يعكس الأجهزة ونقاط الخريطة لحظياً
        const devicesStats = await query(`
            SELECT
                COUNT(*)::int AS total,
                COUNT(CASE WHEN status = 'online' THEN 1 END)::int AS online,
                COUNT(CASE WHEN status = 'offline' THEN 1 END)::int AS offline,
                COUNT(CASE WHEN maintenance_at IS NOT NULL THEN 1 END)::int AS maintenance,
                COUNT(CASE WHEN location_lat IS NOT NULL AND location_lng IS NOT NULL THEN 1 END)::int AS with_location,
                COUNT(CASE WHEN is_mikrotik_linked THEN 1 END)::int AS mikrotik_linked,
                COUNT(CASE WHEN d.installed_at >= date_trunc('month', CURRENT_TIMESTAMP)
                             AND d.installed_at < date_trunc('month', CURRENT_TIMESTAMP) + INTERVAL '1 month'
                          THEN 1 END)::int AS installed_this_month,
                COUNT(CASE WHEN (
                    (d.mac_address IS NOT NULL AND BTRIM(d.mac_address) <> '' AND EXISTS (
                        SELECT 1 FROM devices d2 WHERE d2.id <> d.id
                          AND LOWER(REPLACE(REPLACE(BTRIM(d2.mac_address), ':', ''), '-', '')) = LOWER(REPLACE(REPLACE(BTRIM(d.mac_address), ':', ''), '-', ''))
                    ))
                    OR (d.ip_address IS NOT NULL AND BTRIM(d.ip_address) <> '' AND EXISTS (
                        SELECT 1 FROM devices d2 WHERE d2.id <> d.id AND BTRIM(d2.ip_address) = BTRIM(d.ip_address)
                    ))
                    OR (d.serial_number IS NOT NULL AND BTRIM(d.serial_number) <> '' AND EXISTS (
                        SELECT 1 FROM devices d2 WHERE d2.id <> d.id AND LOWER(BTRIM(d2.serial_number)) = LOWER(BTRIM(d.serial_number))
                    ))
                ) THEN 1 END)::int AS duplicates
            FROM devices d
            ${siteId ? 'WHERE d.site_id = $1' : ''}
        `, ticketsParams);

        const mapPointsStats = await query(`
            SELECT status, COUNT(*)::int AS count
            FROM map_points
            GROUP BY status
        `);

        // مزامنة التبويبات: الداشبورد يعكس الاشتراكات (نشط/منتهي/ينتهي قريباً/الإيراد الشهري)
        const subsStats = await query(`
            SELECT
                COUNT(*)::int AS total,
                COUNT(CASE WHEN status = 'active' THEN 1 END)::int AS active,
                COUNT(CASE WHEN status = 'suspended' THEN 1 END)::int AS suspended,
                COUNT(CASE WHEN end_date < CURRENT_DATE AND status <> 'cancelled' THEN 1 END)::int AS expired,
                COUNT(CASE WHEN status = 'active' AND end_date >= CURRENT_DATE AND end_date <= CURRENT_DATE + INTERVAL '7 days' THEN 1 END)::int AS expiring_soon,
                COALESCE(SUM(CASE WHEN status = 'active' THEN monthly_price ELSE 0 END), 0)::float AS monthly_revenue
            FROM subscriptions
        `);

        success(res, {
            tickets: ticketsStats.rows,
            technicians: techniciansStats.rows[0],
            monthly_tickets: monthlyTickets.rows,
            devices: devicesStats.rows[0],
            map_points: mapPointsStats.rows,
            subscriptions: subsStats.rows[0],
            recent_tickets: (await query(`
                SELECT t.id, t.title, t.status, t.priority, t.customer_name, t.created_at,
                       u.full_name AS technician_name, s.name AS site_name
                FROM tickets t
                LEFT JOIN users u ON u.id = t.assigned_to
                LEFT JOIN sites s ON s.id = t.site_id
                ${siteId ? 'WHERE t.site_id = $1' : ''}
                ORDER BY t.created_at DESC
                LIMIT 8
            `, ticketsParams)).rows,
            device_alerts: (await query(`
                SELECT d.id, d.name, d.device_number, d.status, d.last_seen, d.site_id, s.name AS site_name,
                       d.maintenance_at, d.offline_since, d.is_home_device
                FROM devices d
                LEFT JOIN sites s ON s.id = d.site_id
                WHERE (d.maintenance_at IS NOT NULL OR (d.status = 'offline' AND d.is_home_device = false))
                  ${siteId ? 'AND d.site_id = $1' : ''}
                ORDER BY COALESCE(d.offline_since, d.last_seen) DESC NULLS LAST
                LIMIT 8
            `, ticketsParams)).rows
        });
    } catch (err) {
        error(res, err.message, 500);
    }
};

/**
 * @swagger
 * /api/reports/technicians:
 *   get:
 *     tags: [Reports]
 *     summary: أداء الفنيين
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: أداء كل فني
 *         content:
 *           application/json:
 *             schema:
 *               type: array
 *               items:
 *                 type: object
 *                 properties:
 *                   id: { type: integer }
 *                   full_name: { type: string }
 *                   total_tasks: { type: integer }
 *                   completed: { type: integer }
 *                   in_progress: { type: integer }
 *                   pending: { type: integer }
 */
const getTechnicianPerformance = async (req, res) => {
    try {
        // FEATURE: أداء الفنيين ملتزم بالشبكة المختارة مثل بقية التقارير
        const siteId = req.query.site_id && Number.isInteger(Number(req.query.site_id))
            ? Number(req.query.site_id)
            : null;
        const result = await query(`
            SELECT
                u.id,
                u.full_name,
                COUNT(t.id) as total_tasks,
                COUNT(CASE WHEN t.status = 'completed' THEN 1 END) as completed,
                COUNT(CASE WHEN t.status = 'in_progress' THEN 1 END) as in_progress,
                COUNT(CASE WHEN t.status = 'pending' THEN 1 END) as pending
            FROM users u
            LEFT JOIN tickets t ON u.id = t.assigned_to ${siteId ? 'AND t.site_id = $1' : ''}
            WHERE u.role = 'technician'
            GROUP BY u.id, u.full_name
            ORDER BY completed DESC
        `, siteId ? [siteId] : []);

        success(res, result.rows);
    } catch (err) {
        error(res, err.message, 500);
    }
};



const buildReport = async (req, res) => {
    try {
        const sectionsRaw = String(req.query.sections || 'devices,tickets,sites,routes,branches,subscriptions,users,map_points');
        const sections = sectionsRaw.split(',').map(s=>s.trim()).filter(Boolean);
        const siteId = req.query.site_id && Number.isInteger(Number(req.query.site_id)) ? Number(req.query.site_id) : null;
        const routeId = req.query.route_id && Number.isInteger(Number(req.query.route_id)) ? Number(req.query.route_id) : null;
        const branchId = req.query.branch_id && Number.isInteger(Number(req.query.branch_id)) ? Number(req.query.branch_id) : null;
        const status = req.query.status ? String(req.query.status) : null;
        const from = req.query.from ? String(req.query.from) : null;
        const to = req.query.to ? String(req.query.to) : null;
        const out = { generated_at: new Date().toISOString(), filters: { site_id: siteId, route_id: routeId, branch_id: branchId, status, from, to }, sections: {} };

        const dateCond = (col, params) => {
            let c = '';
            if (from) { params.push(from); c += ` AND ${col} >= ${params.length}::timestamptz`; }
            if (to) { params.push(to); c += ` AND ${col} <= ${params.length}::timestamptz`; }
            return c;
        };

        if (sections.includes('devices')) {
            const params = []; const where = ['d.deleted_at IS NULL'];
            if (siteId) { params.push(siteId); where.push(`d.site_id = ${params.length}`); }
            if (routeId) { params.push(routeId); where.push(`d.route_id = ${params.length}`); }
            if (branchId) { params.push(branchId); where.push(`d.branch_id = ${params.length}`); }
            if (status) { params.push(status); where.push(`d.status = ${params.length}`); }
            const dc = dateCond('d.created_at', params);
            const rows = (await query(`SELECT d.id,d.name,d.device_number,d.status,d.ip_address,d.mac_address,d.customer_name,d.customer_phone,
                s.name AS site_name,r.name AS route_name,b.name AS branch_name,d.is_home_device,d.in_review,d.approval_status,d.last_seen,d.created_at
                FROM devices d LEFT JOIN sites s ON s.id=d.site_id LEFT JOIN network_routes r ON r.id=d.route_id LEFT JOIN network_branches b ON b.id=d.branch_id
                WHERE ${where.join(' AND ')} ${dc} ORDER BY d.created_at DESC LIMIT 5000`, params)).rows;
            const summary = (await query(`SELECT COUNT(*)::int total,
                COUNT(*) FILTER (WHERE status='online')::int online,
                COUNT(*) FILTER (WHERE status='offline')::int offline,
                COUNT(*) FILTER (WHERE in_review=true)::int in_review,
                COUNT(*) FILTER (WHERE is_home_device=true)::int home
                FROM devices d WHERE ${where.join(' AND ')} ${dc}`, params)).rows[0];
            out.sections.devices = { summary, rows };
        }

        if (sections.includes('tickets')) {
            const params = []; const where = ['1=1'];
            if (siteId) { params.push(siteId); where.push(`t.site_id = ${params.length}`); }
            if (status) { params.push(status); where.push(`t.status = ${params.length}`); }
            const dc = dateCond('t.created_at', params);
            const rows = (await query(`SELECT t.id,t.title,t.status,t.priority,t.customer_name,t.created_at,u.full_name AS technician_name,s.name AS site_name
                FROM tickets t LEFT JOIN users u ON u.id=t.assigned_to LEFT JOIN sites s ON s.id=t.site_id
                WHERE ${where.join(' AND ')} ${dc} ORDER BY t.created_at DESC LIMIT 5000`, params)).rows;
            const summary = (await query(`SELECT COUNT(*)::int total,
                COUNT(*) FILTER (WHERE status='pending')::int pending,
                COUNT(*) FILTER (WHERE status='in_progress')::int in_progress,
                COUNT(*) FILTER (WHERE status='completed')::int completed
                FROM tickets t WHERE ${where.join(' AND ')} ${dc}`, params)).rows[0];
            out.sections.tickets = { summary, rows };
        }

        if (sections.includes('sites')) {
            const rows = (await query(`SELECT s.id,s.name,s.status,s.created_at,
                (SELECT COUNT(*)::int FROM devices d WHERE d.site_id=s.id AND d.deleted_at IS NULL) AS devices_count
                FROM sites s ORDER BY s.name ASC`)).rows;
            out.sections.sites = { summary: { total: rows.length }, rows };
        }

        if (sections.includes('routes')) {
            const params = []; const where = ['1=1'];
            if (siteId) { params.push(siteId); where.push(`r.site_id = ${params.length}`); }
            const rows = (await query(`SELECT r.id,r.name,r.status,s.name AS site_name,r.outage_threshold_pct,r.created_at,
                (SELECT COUNT(*)::int FROM devices d WHERE d.route_id=r.id AND d.deleted_at IS NULL) AS devices_count,
                (SELECT COUNT(*)::int FROM network_branches b WHERE b.route_id=r.id) AS branches_count
                FROM network_routes r LEFT JOIN sites s ON s.id=r.site_id WHERE ${where.join(' AND ')} ORDER BY s.name ASC NULLS LAST, r.name ASC`, params)).rows;
            out.sections.routes = { summary: { total: rows.length }, rows };
        }

        if (sections.includes('branches')) {
            const params = []; const where = ['1=1'];
            if (routeId) { params.push(routeId); where.push(`b.route_id = ${params.length}`); }
            if (siteId) { params.push(siteId); where.push(`r.site_id = ${params.length}`); }
            const rows = (await query(`SELECT b.id,b.name,b.is_active,r.name AS route_name,s.name AS site_name,b.created_at,
                (SELECT COUNT(*)::int FROM devices d WHERE d.branch_id=b.id AND d.deleted_at IS NULL) AS devices_count
                FROM network_branches b JOIN network_routes r ON r.id=b.route_id LEFT JOIN sites s ON s.id=r.site_id
                WHERE ${where.join(' AND ')} ORDER BY s.name ASC NULLS LAST, r.name ASC, b.name ASC`, params)).rows;
            out.sections.branches = { summary: { total: rows.length }, rows };
        }

        if (sections.includes('subscriptions')) {
            const params = []; const where = ['1=1'];
            if (status) { params.push(status); where.push(`sub.status = ${params.length}`); }
            const rows = (await query(`SELECT sub.id,sub.customer_name,sub.customer_phone,sub.plan,sub.monthly_price,sub.start_date,sub.end_date,sub.status,d.name AS device_name
                FROM subscriptions sub LEFT JOIN devices d ON d.id=sub.device_id WHERE ${where.join(' AND ')} ORDER BY sub.created_at DESC LIMIT 5000`, params)).rows;
            const summary = (await query(`SELECT COUNT(*)::int total,
                COUNT(*) FILTER (WHERE status='active')::int active,
                COUNT(*) FILTER (WHERE status='suspended')::int suspended,
                COALESCE(SUM(monthly_price) FILTER (WHERE status='active'),0)::float monthly_revenue
                FROM subscriptions sub WHERE ${where.join(' AND ')}`, params)).rows[0];
            out.sections.subscriptions = { summary, rows };
        }

        if (sections.includes('users')) {
            const rows = (await query(`SELECT id,full_name,username,role,is_active,created_at FROM users ORDER BY role, full_name`)).rows;
            out.sections.users = { summary: { total: rows.length }, rows };
        }

        if (sections.includes('map_points')) {
            const rows = (await query(`SELECT mp.id,mp.name,mp.status,mp.created_at,s.name AS site_name
                FROM map_points mp LEFT JOIN sites s ON s.id=mp.site_id ORDER BY mp.created_at DESC LIMIT 5000`)).rows;
            const summary = (await query(`SELECT COUNT(*)::int total,
                COUNT(*) FILTER (WHERE status='pending')::int pending,
                COUNT(*) FILTER (WHERE status='approved')::int approved
                FROM map_points`)).rows[0];
            out.sections.map_points = { summary, rows };
        }

        success(res, out);
    } catch (err) {
        error(res, err.message, 500);
    }
};

module.exports = { getDashboardStats, getTechnicianPerformance, buildReport };

