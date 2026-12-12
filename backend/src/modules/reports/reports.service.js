const { query } = require('../../shared/db');

/**
 * Reports Service — بناء بيانات التقارير (مشترك بين طلب HTTP والجدولة الخلفية)
 * --------------------------------------------------------------------------
 * استُخرج من reports.controller كما هو دون تغيير دلالي، ليُستدعى من:
 * - GET /api/reports/builder (طلب المستخدم عند الفتح)
 * - scheduled-reports.service (تشغيل مجدول حقيقي على الخادم)
 */

const REPORT_SECTIONS = ['devices', 'tickets', 'sites', 'routes', 'branches', 'users', 'map_points'];

// نطاقات الحالات منفصلة لكل قسم: حالة واحدة من الواجهة تنطبق فقط على القسم الذي تعنيه
// (كان 'pending' يُفرغ الأجهزة و'online' يُفرغ البلاغات لاشتراك الحقل نفسه)
const DEVICE_STATUSES = new Set(['online', 'offline']);
const TICKET_STATUSES = new Set(['pending', 'assigned', 'in_progress', 'completed', 'cancelled']);

function toIntOrNull(value) {
    if (value === null || value === undefined || value === '') return null;
    return Number.isInteger(Number(value)) ? Number(value) : null;
}

/** تطبيع قائمة أقسام من مصفوفة أو نص مفصول بفواصل — الافتراضي كل الأقسام */
function normalizeSections(input) {
    if (input === undefined || input === null || input === '') return [...REPORT_SECTIONS];
    const list = Array.isArray(input) ? input : String(input).split(',');
    const out = [];
    for (const raw of list) {
        const value = String(raw).trim();
        if (REPORT_SECTIONS.includes(value) && !out.includes(value)) out.push(value);
    }
    return out;
}

async function buildReportData(options = {}) {
    const sections = normalizeSections(options.sections);
    const siteId = toIntOrNull(options.site_id);
    const routeId = toIntOrNull(options.route_id);
    const branchId = toIntOrNull(options.branch_id);
    const status = options.status ? String(options.status) : null;
    const deviceStatus = status && DEVICE_STATUSES.has(status) ? status : null;
    const ticketStatus = status && TICKET_STATUSES.has(status) ? status : null;
    const from = options.from ? String(options.from) : null;
    const to = options.to ? String(options.to) : null;
    const out = { generated_at: new Date().toISOString(), filters: { site_id: siteId, route_id: routeId, branch_id: branchId, status, from, to }, sections: {} };

    const dateCond = (col, params) => {
        let c = '';
        if (from) { params.push(from); c += ` AND ${col} >= $${params.length}::timestamptz`; }
        if (to) { params.push(to); c += ` AND ${col} <= $${params.length}::timestamptz`; }
        return c;
    };

    if (sections.includes('devices')) {
        const params = []; const where = ['d.deleted_at IS NULL'];
        if (siteId) { params.push(siteId); where.push(`d.site_id = $${params.length}`); }
        if (routeId) { params.push(routeId); where.push(`d.route_id = $${params.length}`); }
        if (branchId) { params.push(branchId); where.push(`d.branch_id = $${params.length}`); }
        if (deviceStatus) { params.push(deviceStatus); where.push(`d.status = $${params.length}`); }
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
        if (siteId) { params.push(siteId); where.push(`t.site_id = $${params.length}`); }
        // ملاحظة مخطط: لا يوجد ربط جهازي في التذاكر (لا عمود device_id) —
        // لذا فلترا المسار/الفرع لا ينطبقان على هذا القسم (ينطبقان على الأجهزة/المسارات/الفروع).
        if (ticketStatus) { params.push(ticketStatus); where.push(`t.status = $${params.length}`); }
        const dc = dateCond('t.created_at', params);
        const rows = (await query(`SELECT t.id,t.title,t.status,t.priority,t.customer_name,t.created_at,u.full_name AS technician_name,s.name AS site_name
            FROM tickets t LEFT JOIN users u ON u.id=t.assigned_to LEFT JOIN sites s ON s.id=t.site_id
            WHERE ${where.join(' AND ')} ${dc} ORDER BY t.created_at DESC LIMIT 5000`, params)).rows;
        const summary = (await query(`SELECT COUNT(*)::int total,
            COUNT(*) FILTER (WHERE status='pending')::int pending,
            COUNT(*) FILTER (WHERE status='assigned')::int assigned,
            COUNT(*) FILTER (WHERE status='in_progress')::int in_progress,
            COUNT(*) FILTER (WHERE status='completed')::int completed,
            COUNT(*) FILTER (WHERE status='cancelled')::int cancelled
            FROM tickets t WHERE ${where.join(' AND ')} ${dc}`, params)).rows[0];
        out.sections.tickets = { summary, rows };
    }

    if (sections.includes('sites')) {
        const rows = (await query(`SELECT s.id,s.name,s.is_active,s.created_at,
            (SELECT COUNT(*)::int FROM devices d WHERE d.site_id=s.id AND d.deleted_at IS NULL) AS devices_count
            FROM sites s ORDER BY s.name ASC`)).rows;
        out.sections.sites = { summary: { total: rows.length }, rows };
    }

    if (sections.includes('routes')) {
        const params = []; const where = ['1=1'];
        if (siteId) { params.push(siteId); where.push(`r.site_id = $${params.length}`); }
        if (routeId) { params.push(routeId); where.push(`r.id = $${params.length}`); }
        const rows = (await query(`SELECT r.id,r.name,r.status,s.name AS site_name,r.outage_threshold_pct,r.created_at,
            (SELECT COUNT(*)::int FROM devices d WHERE d.route_id=r.id AND d.deleted_at IS NULL) AS devices_count,
            (SELECT COUNT(*)::int FROM network_branches b WHERE b.route_id=r.id) AS branches_count
            FROM network_routes r LEFT JOIN sites s ON s.id=r.site_id WHERE ${where.join(' AND ')} ORDER BY s.name ASC NULLS LAST, r.name ASC`, params)).rows;
        out.sections.routes = { summary: { total: rows.length }, rows };
    }

    if (sections.includes('branches')) {
        const params = []; const where = ['1=1'];
        if (routeId) { params.push(routeId); where.push(`b.route_id = $${params.length}`); }
        if (siteId) { params.push(siteId); where.push(`r.site_id = $${params.length}`); }
        const rows = (await query(`SELECT b.id,b.name,b.is_active,r.name AS route_name,s.name AS site_name,b.created_at,
            (SELECT COUNT(*)::int FROM devices d WHERE d.branch_id=b.id AND d.deleted_at IS NULL) AS devices_count
            FROM network_branches b JOIN network_routes r ON r.id=b.route_id LEFT JOIN sites s ON s.id=r.site_id
            WHERE ${where.join(' AND ')} ORDER BY s.name ASC NULLS LAST, r.name ASC, b.name ASC`, params)).rows;
        out.sections.branches = { summary: { total: rows.length }, rows };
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

    return out;
}

module.exports = { buildReportData, normalizeSections, REPORT_SECTIONS, toIntOrNull, DEVICE_STATUSES, TICKET_STATUSES };
