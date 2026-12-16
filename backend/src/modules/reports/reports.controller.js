const { query } = require('../../shared/db');
const { success, error, respondError } = require('../../shared/utils/response');
const logger = require('../../shared/utils/logger');
const { buildReportData } = require('./reports.service');
const scheduledReports = require('./scheduled-reports.service');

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
                COUNT(CASE WHEN tracking_enabled THEN 1 END) as tracking_enabled,
                (SELECT COUNT(DISTINCT user_id)::int FROM tracking_logs WHERE created_at >= NOW() - INTERVAL '5 minutes') as tracking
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
        // PERFORMANCE: كشف التكرارات بتجميع GROUP BY على مفاتيح مطبّعة (كان 3 EXISTS مترابطة لكل صف = O(N²)، ~3.4s على الإنتاج).
        // الدلالة محفوظة حرفياً: التكرار يُكتشف عالمياً بلا فلتر موقع، والعدّ النهائي يُحصى على نطاق الموقع المطلوب فقط.
        const devicesStats = await query(`
            WITH norm AS (
                SELECT d.id, d.site_id,
                    CASE WHEN d.mac_address IS NOT NULL AND BTRIM(d.mac_address) <> '' THEN LOWER(REPLACE(REPLACE(BTRIM(d.mac_address), ':', ''), '-', '')) END AS mac_key,
                    CASE WHEN d.ip_address IS NOT NULL AND BTRIM(d.ip_address) <> '' THEN BTRIM(d.ip_address) END AS ip_key,
                    CASE WHEN d.serial_number IS NOT NULL AND BTRIM(d.serial_number) <> '' THEN LOWER(BTRIM(d.serial_number)) END AS serial_key
                FROM devices d
            ),
            dup_ids AS (
                SELECT id FROM norm WHERE mac_key IS NOT NULL AND mac_key IN (SELECT mac_key FROM norm WHERE mac_key IS NOT NULL GROUP BY mac_key HAVING COUNT(*) > 1)
                UNION
                SELECT id FROM norm WHERE ip_key IS NOT NULL AND ip_key IN (SELECT ip_key FROM norm WHERE ip_key IS NOT NULL GROUP BY ip_key HAVING COUNT(*) > 1)
                UNION
                SELECT id FROM norm WHERE serial_key IS NOT NULL AND serial_key IN (SELECT serial_key FROM norm WHERE serial_key IS NOT NULL GROUP BY serial_key HAVING COUNT(*) > 1)
            ),
            dup_count AS (
                SELECT COUNT(*)::int AS c FROM dup_ids
                WHERE id IN (SELECT id FROM devices WHERE deleted_at IS NULL AND in_review = false AND approval_status <> 'pending' ${siteId ? 'AND site_id = $1' : ''})
            )
            SELECT
                COUNT(*)::int AS total,
                COUNT(CASE WHEN status = 'online' THEN 1 END)::int AS online,
                COUNT(CASE WHEN status = 'offline' THEN 1 END)::int AS offline,
                COUNT(CASE WHEN maintenance_at IS NOT NULL AND COALESCE(is_home_device, false) = false THEN 1 END)::int AS maintenance,
                COUNT(CASE WHEN location_lat IS NOT NULL AND location_lng IS NOT NULL THEN 1 END)::int AS with_location,
                COUNT(CASE WHEN is_mikrotik_linked THEN 1 END)::int AS mikrotik_linked,
                COUNT(CASE WHEN d.installed_at >= date_trunc('month', CURRENT_TIMESTAMP)
                             AND d.installed_at < date_trunc('month', CURRENT_TIMESTAMP) + INTERVAL '1 month'
                          THEN 1 END)::int AS installed_this_month,
                (SELECT c FROM dup_count) AS duplicates
            FROM devices d
            WHERE d.deleted_at IS NULL AND d.in_review = false AND d.approval_status <> 'pending' ${siteId ? 'AND d.site_id = $1' : ''}
        `, ticketsParams);

        const mapPointsStats = await query(`
            SELECT status, COUNT(*)::int AS count
            FROM map_points
            ${siteId ? 'WHERE site_id = $1' : ''}
            GROUP BY status
        `, ticketsParams);

        success(res, {
            tickets: ticketsStats.rows,
            technicians: techniciansStats.rows[0],
            monthly_tickets: monthlyTickets.rows,
            devices: devicesStats.rows[0],
            map_points: mapPointsStats.rows,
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
                WHERE d.deleted_at IS NULL AND d.in_review = false AND d.approval_status <> 'pending' AND (d.maintenance_at IS NOT NULL OR (d.status = 'offline' AND d.is_home_device = false))
                  ${siteId ? 'AND d.site_id = $1' : ''}
                ORDER BY COALESCE(d.offline_since, d.last_seen) DESC NULLS LAST
                LIMIT 8
            `, ticketsParams)).rows,
            sync: (await query(`
                SELECT status, routers_total, routers_ok, routers_failed, seen_count, finished_at, started_at
                FROM discovery_sync_log ORDER BY id DESC LIMIT 1
            `)).rows[0] || null,
            low_stock: (await query(`
                SELECT COUNT(*)::int AS items, COUNT(DISTINCT warehouse_id)::int AS warehouses
                FROM (
                    SELECT m.warehouse_id, i.min_quantity AS min_q,
                           SUM(CASE WHEN m.voided_at IS NOT NULL THEN 0
                                    WHEN m.type IN ('out','damage') THEN -m.quantity
                                    ELSE m.quantity END) AS qty
                    FROM stock_movements m
                    JOIN inventory_items i ON i.id = m.item_id
                    JOIN warehouses w ON w.id = m.warehouse_id
                    WHERE i.min_quantity > 0 ${siteId ? 'AND w.site_id = $1' : ''}
                    GROUP BY m.warehouse_id, m.item_id, i.min_quantity
                ) s
                WHERE s.qty <= s.min_q
            `, ticketsParams)).rows[0] || { items: 0, warehouses: 0 }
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
                COUNT(CASE WHEN t.status = 'assigned' THEN 1 END) as assigned,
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
        const out = await buildReportData({
            sections: req.query.sections,
            site_id: req.query.site_id,
            route_id: req.query.route_id,
            branch_id: req.query.branch_id,
            status: req.query.status,
            from: req.query.from,
            to: req.query.to,
        });
        success(res, out);
    } catch (err) {
        // SECURITY: أخطاء البناء الداخلية لا تُسرَّب للعميل — تُسجَّل وتُرسل رسالة عامة
        logger.error('Report build error', { requestId: req.id, message: err.message, code: err.code });
        return error(res, 'تعذّر بناء التقرير — حاول مجدداً', 500);
    }
};

// ===== جدول مهام الفنيين — بلاغات مفتوحة مجمّعة لكل فني + حوض غير مسند + أجهزة صيانة =====
const getTechnicianWorkload = async (req, res) => {
    try {
        const siteId = req.query.site_id && Number.isInteger(Number(req.query.site_id))
            ? Number(req.query.site_id)
            : null;
        const staleHours = parseInt(process.env.STALE_TICKET_HOURS, 10) || 48;
        const isTechnician = req.user.role === 'technician';

        // الفني: نفسه فقط. المدير/الدعم: كل الفنيين النشطين + أي مستخدم ما زالت له
        // بلاغات مفتوحة (فني معطّل أو تغيّر دوره) حتى لا تختفي بلاغاته داخل حوض «بلا إسناد»
        const techWhere = isTechnician
            ? 'u.id = $1'
            : `((u.role = 'technician' AND u.is_active = true)
                OR u.id IN (
                    SELECT DISTINCT t.assigned_to FROM tickets t
                    WHERE t.assigned_to IS NOT NULL AND t.status IN ('pending', 'assigned', 'in_progress')
                ))`;
        const techRows = (await query(
            `SELECT u.id, u.full_name, u.username, u.role, (u.is_active IS NOT FALSE) AS is_active
             FROM users u
             WHERE ${techWhere}
             ORDER BY (u.is_active IS NOT FALSE) DESC, u.full_name`,
            isTechnician ? [req.user.id] : []
        )).rows;

        const ticketParams = [];
        let ticketWhere = `t.status IN ('pending', 'assigned', 'in_progress')`;
        if (siteId) { ticketParams.push(siteId); ticketWhere += ` AND (t.site_id = $${ticketParams.length} OR t.site_id IS NULL)`; }
        if (isTechnician) { ticketParams.push(req.user.id); ticketWhere += ` AND t.assigned_to = $${ticketParams.length}`; }

        // لا حدّ صامت هنا: اللوحة تعرض كل البلاغات المفتوحة في النطاق المحدد
        const ticketRows = (await query(
            `SELECT t.id, t.title, t.status, t.priority, t.customer_name, t.customer_phone, t.assigned_to, t.site_id,
                    s.name AS site_name, t.created_at, t.updated_at,
                    EXTRACT(EPOCH FROM (NOW() - COALESCE(t.updated_at, t.created_at))) / 3600 AS age_hours
             FROM tickets t
             LEFT JOIN sites s ON s.id = t.site_id
             WHERE ${ticketWhere}
             ORDER BY CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END,
                      COALESCE(t.updated_at, t.created_at) ASC`,
            ticketParams
        )).rows;

        const shapeTicket = (t) => ({
            id: t.id,
            title: t.title,
            status: t.status,
            priority: t.priority,
            customer_name: t.customer_name || null,
            customer_phone: t.customer_phone || null,
            site_name: t.site_name || null,
            created_at: t.created_at,
            updated_at: t.updated_at,
            age_hours: Math.round(Number(t.age_hours) || 0),
            stale: Number(t.age_hours || 0) >= staleHours,
        });

        const byTechnician = new Map();
        for (const tech of techRows) {
            byTechnician.set(tech.id, {
                id: tech.id,
                full_name: tech.full_name,
                username: tech.username,
                role: tech.role,
                is_active: tech.is_active !== false,
                open_count: 0,
                in_progress: 0,
                stale_count: 0,
                oldest_open_at: null,
                tickets: [],
            });
        }
        const unassigned = { open_count: 0, tickets: [] };
        for (const row of ticketRows) {
            const ticket = shapeTicket(row);
            if (row.assigned_to != null) {
                const bucket = byTechnician.get(row.assigned_to);
                if (bucket) {
                    bucket.tickets.push(ticket);
                    bucket.open_count += 1;
                    if (ticket.status === 'in_progress') bucket.in_progress += 1;
                    if (ticket.stale) bucket.stale_count += 1;
                    const stamp = row.updated_at || row.created_at;
                    if (stamp && (!bucket.oldest_open_at || new Date(stamp) < new Date(bucket.oldest_open_at))) bucket.oldest_open_at = stamp;
                } else if (!isTechnician) {
                    // حالة نادرة (مرجع مستخدم مفقود): لا نخفي البلاغ — يظهر في حوض بلا إسناد
                    unassigned.tickets.push(ticket);
                    unassigned.open_count += 1;
                }
            } else if (!isTechnician) {
                unassigned.tickets.push(ticket);
                unassigned.open_count += 1;
            }
        }

        const maintParams = [];
        let maintWhere = `d.maintenance_at IS NOT NULL AND d.deleted_at IS NULL AND COALESCE(d.is_home_device, false) = false`;
        if (siteId) { maintParams.push(siteId); maintWhere += ` AND (d.site_id = $${maintParams.length} OR d.site_id IS NULL)`; }
        // العدد الحقيقي من COUNT(*) وليس من طول القائمة المحدودة بـ 20
        const [maintCountResult, maintRowsResult] = await Promise.all([
            query(`SELECT COUNT(*)::int AS total FROM devices d WHERE ${maintWhere}`, maintParams),
            query(
                `SELECT d.id, d.name, d.ip_address, d.maintenance_at, s.name AS site_name, r.name AS route_name
                 FROM devices d
                 LEFT JOIN sites s ON s.id = d.site_id
                 LEFT JOIN network_routes r ON r.id = d.route_id
                 WHERE ${maintWhere}
                 ORDER BY d.maintenance_at ASC, d.id ASC LIMIT 20`,
                maintParams
            ),
        ]);
        const maintRows = maintRowsResult.rows;
        const maintenanceTotal = maintCountResult.rows[0].total;

        success(res, {
            generated_at: new Date().toISOString(),
            stale_hours: staleHours,
            technicians: [...byTechnician.values()],
            unassigned,
            maintenance: {
                count: maintenanceTotal,
                shown: maintRows.length,
                has_more: maintenanceTotal > maintRows.length,
                devices: maintRows,
            },
        });
    } catch (err) {
        // SECURITY: لا تُسرَّب تفاصيل أخطاء قاعدة البيانات للعميل
        logger.error('Technician workload error', { requestId: req.id, message: err.message, code: err.code });
        return error(res, 'تعذّر جلب جدول المهام — حاول مجدداً', 500);
    }
};

// ===== التقارير المجدولة (توليد خادمي دوري + نتيجة محفوظة قابلة للتنزيل) =====
const listScheduled = async (req, res) => {
    try {
        success(res, await scheduledReports.listScheduledReports());
    } catch (err) {
        respondError(req, res, err);
    }
};

const createScheduled = async (req, res) => {
    try {
        const row = await scheduledReports.createScheduledReport(req.body || {}, req.user.id);
        success(res, row, 'تم إنشاء التقرير المجدول', 201);
    } catch (err) {
        respondError(req, res, err);
    }
};

const updateScheduled = async (req, res) => {
    try {
        const row = await scheduledReports.updateScheduledReport(req.params.id, req.body || {});
        if (!row) return error(res, 'التقرير المجدول غير موجود', 404);
        success(res, row, 'تم تحديث التقرير المجدول');
    } catch (err) {
        respondError(req, res, err);
    }
};

const deleteScheduled = async (req, res) => {
    try {
        const row = await scheduledReports.deleteScheduledReport(req.params.id);
        if (!row) return error(res, 'التقرير المجدول غير موجود', 404);
        success(res, null, 'تم حذف التقرير المجدول');
    } catch (err) {
        respondError(req, res, err);
    }
};

const runScheduledNow = async (req, res) => {
    try {
        const result = await scheduledReports.runScheduledReport(req.params.id);
        if (!result) return error(res, 'التقرير المجدول غير موجود', 404);
        success(res, result, result.ok ? 'تم تشغيل التقرير' : 'فشل تشغيل التقرير');
    } catch (err) {
        respondError(req, res, err);
    }
};

const getScheduledResult = async (req, res) => {
    try {
        const row = await scheduledReports.getScheduledReport(req.params.id, { includeResult: true });
        if (!row) return error(res, 'التقرير المجدول غير موجود', 404);
        if (!row.last_result) return error(res, 'لا توجد نتيجة محفوظة بعد — شغّل التقرير أولاً', 404);
        success(res, { id: row.id, name: row.name, last_run_at: row.last_run_at, next_run_at: row.next_run_at, result: row.last_result });
    } catch (err) {
        respondError(req, res, err);
    }
};

const getDisconnectTimeline = async (req, res) => {
    try {
        const days = Math.min(90, Math.max(1, parseInt(req.query.days, 10) || 30));
        const rows = (await query(`
            WITH series AS (
                SELECT generate_series((CURRENT_DATE - ($1::int - 1)), CURRENT_DATE, INTERVAL '1 day')::date AS day
            )
            SELECT s.day::text AS date,
                (SELECT COUNT(*)::int FROM device_disconnect_events e WHERE e.event_type = 'offline' AND e.occurred_at >= s.day AND e.occurred_at < s.day + INTERVAL '1 day') AS offline_events,
                (SELECT COUNT(*)::int FROM device_disconnect_events e WHERE e.event_type = 'online' AND e.occurred_at >= s.day AND e.occurred_at < s.day + INTERVAL '1 day') AS online_events,
                (SELECT COUNT(DISTINCT e.device_id)::int FROM device_disconnect_events e WHERE e.event_type = 'offline' AND e.occurred_at >= s.day AND e.occurred_at < s.day + INTERVAL '1 day') AS affected_devices
            FROM series s
            ORDER BY s.day ASC`, [days])).rows;
        success(res, { days, series: rows });
    } catch (err) {
        error(res, err.message, 500);
    }
};

module.exports = { getDashboardStats, getTechnicianPerformance, getTechnicianWorkload, getDisconnectTimeline, buildReport, listScheduled, createScheduled, updateScheduled, deleteScheduled, runScheduledNow, getScheduledResult };

