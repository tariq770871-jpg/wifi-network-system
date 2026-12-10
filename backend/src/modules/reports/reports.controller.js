const { query } = require('../../shared/db');
const { success, error, respondError } = require('../../shared/utils/response');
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
                ${siteId ? 'WHERE id IN (SELECT id FROM devices WHERE site_id = $1)' : ''}
            )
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
                (SELECT c FROM dup_count) AS duplicates
            FROM devices d
            ${siteId ? 'WHERE d.site_id = $1' : ''}
        `, ticketsParams);

        const mapPointsStats = await query(`
            SELECT status, COUNT(*)::int AS count
            FROM map_points
            GROUP BY status
        `);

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
        error(res, err.message, 500);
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

module.exports = { getDashboardStats, getTechnicianPerformance, buildReport, listScheduled, createScheduled, updateScheduled, deleteScheduled, runScheduledNow, getScheduledResult };

