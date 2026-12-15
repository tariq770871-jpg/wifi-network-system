const { query } = require('../../shared/db');

/**
 * Reports Service — بناء بيانات التقارير (مشترك بين طلب HTTP والجدولة الخلفية)
 * --------------------------------------------------------------------------
 * استُخرج من reports.controller كما هو دون تغيير دلالي، ليُستدعى من:
 * - GET /api/reports/builder (طلب المستخدم عند الفتح)
 * - scheduled-reports.service (تشغيل مجدول حقيقي على الخادم)
 */

const REPORT_SECTIONS = ['devices', 'tickets', 'disconnects', 'network_snapshot', 'sites', 'routes', 'branches', 'users', 'map_points', 'audit_logs', 'discovery', 'tracking', 'signal', 'warehouses', 'stock_movements'];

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

    // ===== الأجهزة كثيرة الانقطاع — عدّ أحداث الانقطاع ومددها في الفترة =====
    if (sections.includes('disconnects')) {
        const params = []; const where = ['d.deleted_at IS NULL'];
        if (siteId) { params.push(siteId); where.push(`d.site_id = $${params.length}`); }
        if (routeId) { params.push(routeId); where.push(`d.route_id = $${params.length}`); }
        if (branchId) { params.push(branchId); where.push(`d.branch_id = $${params.length}`); }

        const hasRange = Boolean(from || to);
        let countExpr; let inclusive;
        if (hasRange) {
            params.push(from || '1970-01-01T00:00:00Z'); const fromP = `$${params.length}`;
            params.push(to || new Date().toISOString()); const toP = `$${params.length}`;
            countExpr = `(SELECT COUNT(*)::int FROM device_disconnect_events e WHERE e.device_id = d.id AND e.event_type = 'offline' AND e.occurred_at >= ${fromP}::timestamptz AND e.occurred_at <= ${toP}::timestamptz)`;
            inclusive = `(d.status = 'offline' OR EXISTS (SELECT 1 FROM device_disconnect_events e2 WHERE e2.device_id = d.id AND e2.event_type = 'offline' AND e2.occurred_at >= ${fromP}::timestamptz AND e2.occurred_at <= ${toP}::timestamptz))`;
        } else {
            countExpr = `(SELECT COUNT(*)::int FROM device_disconnect_events e WHERE e.device_id = d.id AND e.event_type = 'offline')`;
            inclusive = `d.status = 'offline'`;
        }

        const devicesRows = (await query(`SELECT d.id, d.name, d.ip_address, d.mac_address, d.status, d.first_seen_at, d.last_seen, d.offline_since,
            s.name AS site_name, r.name AS route_name, b.name AS branch_name, ${countExpr} AS offline_count
            FROM devices d LEFT JOIN sites s ON s.id=d.site_id LEFT JOIN network_routes r ON r.id=d.route_id LEFT JOIN network_branches b ON b.id=d.branch_id
            WHERE ${where.join(' AND ')} AND ${inclusive}
            ORDER BY offline_count DESC, d.offline_since ASC NULLS LAST, d.name ASC LIMIT 1000`, params)).rows;

        // مدد الانقطاع المحسوبة من تسلسل الأحداث داخل الفترة (حدث مفتوح يُحسب حتى نهاية الفترة)
        const durationById = new Map();
        const longestById = new Map();
        if (devicesRows.length) {
            const evRows = (await query(
                `SELECT device_id, event_type, occurred_at FROM device_disconnect_events
                 WHERE device_id = ANY($1::int[]) ORDER BY device_id, occurred_at ASC`,
                [devicesRows.map((d) => d.id)]
            )).rows;
            const byDevice = new Map();
            for (const e of evRows) {
                if (!byDevice.has(e.device_id)) byDevice.set(e.device_id, []);
                byDevice.get(e.device_id).push(e);
            }
            const startMs = from ? new Date(from).getTime() : null;
            const endMs = Math.min(to ? new Date(to).getTime() : Date.now(), Date.now());
            for (const dev of devicesRows) {
                let totalMin = 0; let longestMin = 0; let openStart = null;
                for (const ev of byDevice.get(dev.id) || []) {
                    const t = new Date(ev.occurred_at).getTime();
                    if (ev.event_type === 'offline') { if (openStart === null) openStart = t; }
                    else if (openStart !== null) {
                        const segStart = startMs === null ? openStart : Math.max(openStart, startMs);
                        const segEnd = Math.min(t, endMs);
                        if (segEnd > segStart) { const mins = (segEnd - segStart) / 60000; totalMin += mins; longestMin = Math.max(longestMin, mins); }
                        openStart = null;
                    }
                }
                if (openStart !== null) {
                    const segStart = startMs === null ? openStart : Math.max(openStart, startMs);
                    if (endMs > segStart) { const mins = (endMs - segStart) / 60000; totalMin += mins; longestMin = Math.max(longestMin, mins); }
                } else if (dev.status === 'offline' && dev.offline_since) {
                    // جهاز منقطع حالياً بلا أحداث مسجلة (قبل بدء التسجيل): من offline_since
                    const t = new Date(dev.offline_since).getTime();
                    const segStart = startMs === null ? t : Math.max(t, startMs);
                    if (endMs > segStart) { const mins = (endMs - segStart) / 60000; totalMin += mins; longestMin = Math.max(longestMin, mins); }
                }
                durationById.set(dev.id, Math.round(totalMin));
                longestById.set(dev.id, Math.round(longestMin));
            }
        }
        const fmtDuration = (mins) => {
            if (!mins) return '—';
            const h = Math.floor(mins / 60); const m = mins % 60;
            return h > 0 ? (m ? `${h} س ${m} د` : `${h} س`) : `${m} د`;
        };
        const rows = devicesRows.map((dev) => ({
            ...dev,
            offline_count: Number(dev.offline_count || 0),
            offline_minutes: durationById.get(dev.id) || 0,
            offline_duration: fmtDuration(durationById.get(dev.id) || 0),
            longest_offline: fmtDuration(longestById.get(dev.id) || 0),
            current_offline_since: dev.status === 'offline' ? dev.offline_since : null,
        }));
        out.sections.disconnects = {
            summary: {
                affected_devices: rows.length,
                total_offline_events: rows.reduce((a, r) => a + r.offline_count, 0),
                currently_offline: rows.filter((r) => r.status === 'offline').length,
                total_offline_minutes: rows.reduce((a, r) => a + r.offline_minutes, 0),
            },
            rows,
        };
    }

    // ===== سجل التدقيق =====
    if (sections.includes('audit_logs')) {
        const params = []; let where = '1=1';
        if (from) { params.push(from); where += ` AND created_at >= $${params.length}::timestamptz`; }
        if (to) { params.push(to); where += ` AND created_at <= $${params.length}::timestamptz`; }
        const rows = (await query(`SELECT created_at, username, role, action, entity_type, entity_id, method, path, status_code, ip
            FROM audit_logs WHERE ${where} ORDER BY created_at DESC LIMIT 1000`, params)).rows;
        const summary = (await query(`SELECT COUNT(*)::int total,
            COUNT(*) FILTER (WHERE status_code >= 200 AND status_code < 300)::int success,
            COUNT(*) FILTER (WHERE status_code >= 400)::int failed
            FROM audit_logs WHERE ${where}`, params)).rows[0];
        out.sections.audit_logs = { summary, rows };
    }

    // ===== سجل المزامنة (اكتشاف MikroTik) =====
    if (sections.includes('discovery')) {
        const params = []; let where = '1=1';
        if (from) { params.push(from); where += ` AND started_at >= $${params.length}::timestamptz`; }
        if (to) { params.push(to); where += ` AND started_at <= $${params.length}::timestamptz`; }
        const rows = (await query(`SELECT started_at, finished_at, trigger_type, status, routers_total, routers_ok, routers_failed, seen_count, new_count, updated_count, offline_count, error
            FROM discovery_sync_log WHERE ${where} ORDER BY started_at DESC LIMIT 500`, params)).rows;
        const summary = (await query(`SELECT COUNT(*)::int total_runs,
            COUNT(*) FILTER (WHERE status = 'success')::int success_runs,
            COUNT(*) FILTER (WHERE status = 'failed')::int failed_runs,
            COALESCE(SUM(seen_count), 0)::int seen_total,
            COALESCE(SUM(new_count), 0)::int new_total,
            COALESCE(SUM(offline_count), 0)::int offline_total
            FROM discovery_sync_log WHERE ${where}`, params)).rows[0];
        out.sections.discovery = { summary, rows };
    }

    // ===== ملخص تتبع الفنيين (نقاط + آخر بطارية/إشارة) =====
    if (sections.includes('tracking')) {
        const params = []; const rangeParts = [];
        if (from) { params.push(from); rangeParts.push(`t.created_at >= $${params.length}::timestamptz`); }
        if (to) { params.push(to); rangeParts.push(`t.created_at <= $${params.length}::timestamptz`); }
        const rangeSql = rangeParts.length ? ` AND ${rangeParts.join(' AND ')}` : '';
        const lastVal = (col) => `(SELECT tl2.${col} FROM tracking_logs tl2 WHERE tl2.user_id = u.id ${rangeSql.replaceAll('t.created_at', 'tl2.created_at')} ORDER BY tl2.created_at DESC LIMIT 1)`;
        const rows = (await query(`SELECT u.id AS user_id, u.full_name, u.username,
            COUNT(*)::int AS points_count, MAX(t.created_at) AS last_at,
            ${lastVal('battery')} AS last_battery, ${lastVal('signal_dbm')} AS last_signal_dbm
            FROM tracking_logs t JOIN users u ON u.id = t.user_id
            WHERE 1=1${rangeSql}
            GROUP BY u.id, u.full_name, u.username
            ORDER BY points_count DESC LIMIT 500`, params)).rows;
        out.sections.tracking = {
            summary: {
                total_points: rows.reduce((a, r) => a + Number(r.points_count || 0), 0),
                active_techs: rows.length,
            },
            rows,
        };
    }

    // ===== قياسات الإشارة مجمعة لكل SSID =====
    if (sections.includes('signal')) {
        const params = []; let where = `ssid IS NOT NULL AND ssid <> ''`;
        if (from) { params.push(from); where += ` AND timestamp >= $${params.length}::timestamptz`; }
        if (to) { params.push(to); where += ` AND timestamp <= $${params.length}::timestamptz`; }
        const rows = (await query(`SELECT ssid, COUNT(*)::int AS readings_count,
            ROUND(AVG(signal_dbm))::int AS avg_dbm, MIN(signal_dbm) AS weakest_dbm, MAX(signal_dbm) AS strongest_dbm, MAX(timestamp) AS last_at
            FROM signal_readings WHERE ${where}
            GROUP BY ssid ORDER BY avg_dbm ASC LIMIT 500`, params)).rows;
        const totalReadings = rows.reduce((a, r) => a + Number(r.readings_count || 0), 0);
        out.sections.signal = {
            summary: {
                total_readings: totalReadings,
                networks: rows.length,
                weakest_dbm: rows.length ? Math.min(...rows.map((r) => Number(r.weakest_dbm))) : null,
            },
            rows,
        };
    }

    // ===== المخازن — الرصيد الحالي لكل مخزن (أصناف وكميات تحت الحد) =====
    if (sections.includes('warehouses')) {
        const params = [];
        let where = '1=1';
        if (siteId) { params.push(siteId); where += ` AND w.site_id = $${params.length}`; }
        const rows = (await query(`
            SELECT w.id, w.name, w.location_address, w.manager_name, w.manager_phone, w.is_active, w.notes, w.created_at,
                s.name AS site_name,
                COALESCE(st.items_count, 0)::int AS items_count,
                COALESCE(st.total_quantity, 0) AS total_quantity,
                COALESCE(st.low_items_count, 0)::int AS low_items_count
            FROM warehouses w
            LEFT JOIN sites s ON s.id = w.site_id
            LEFT JOIN (
                SELECT warehouse_id, COUNT(DISTINCT item_id)::int AS items_count, SUM(qty) AS total_quantity,
                       COUNT(*) FILTER (WHERE min_q > 0 AND qty <= min_q)::int AS low_items_count
                FROM (
                    SELECT m.warehouse_id, m.item_id, i.min_quantity AS min_q,
                           SUM(CASE WHEN m.voided_at IS NOT NULL THEN 0
                                    WHEN m.type IN ('out','damage') THEN -m.quantity
                                    ELSE m.quantity END) AS qty
                    FROM stock_movements m
                    JOIN inventory_items i ON i.id = m.item_id
                    GROUP BY m.warehouse_id, m.item_id, i.min_quantity
                ) per_item
                GROUP BY warehouse_id
            ) st ON st.warehouse_id = w.id
            WHERE ${where}
            ORDER BY w.name ASC`, params)).rows.map((r) => ({ ...r, total_quantity: Number(r.total_quantity) }));
        out.sections.warehouses = {
            summary: {
                warehouses_total: rows.length,
                active_warehouses: rows.filter((r) => r.is_active).length,
                stock_items_total: rows.reduce((a, r) => a + Number(r.items_count || 0), 0),
                low_stock_items: rows.reduce((a, r) => a + Number(r.low_items_count || 0), 0),
                total_quantity: rows.reduce((a, r) => a + Number(r.total_quantity || 0), 0),
            },
            rows,
        };
    }

    // ===== حركات المخزون — سجل الدخول/الصرف/الإتلاف/التسوية (مع فلاتر الفترة من المنشئ) =====
    if (sections.includes('stock_movements')) {
        const params = [];
        let where = '1=1';
        if (siteId) { params.push(siteId); where += ` AND w.site_id = $${params.length}`; }
        where += dateCond('m.created_at', params);
        const rows = (await query(`
            SELECT m.id, m.type, m.quantity, m.note, m.created_at, m.voided_at,
                w.name AS warehouse_name, s.name AS site_name,
                i.name AS item_name, COALESCE(uu.name, i.unit) AS unit,
                CASE WHEN p.name IS NOT NULL THEN p.name || ' ← ' || c.name
                     WHEN c.name IS NOT NULL THEN c.name ELSE 'بدون تصنيف' END AS category_path,
                cu.full_name AS created_by_name
            FROM stock_movements m
            JOIN warehouses w ON w.id = m.warehouse_id
            JOIN inventory_items i ON i.id = m.item_id
            LEFT JOIN inventory_units uu ON uu.id = i.unit_id
            LEFT JOIN inventory_categories c ON c.id = i.category_id
            LEFT JOIN inventory_categories p ON p.id = c.parent_id
            LEFT JOIN sites s ON s.id = w.site_id
            LEFT JOIN users cu ON cu.id = m.created_by
            WHERE ${where}
            ORDER BY m.id DESC LIMIT 5000`, params)).rows.map((r) => ({ ...r, quantity: Number(r.quantity) }));
        const live = rows.filter((r) => !r.voided_at);
        const sumType = (types) => live.filter((r) => types.includes(r.type)).reduce((a, r) => a + Math.abs(Number(r.quantity || 0)), 0);
        out.sections.stock_movements = {
            summary: {
                movements_total: rows.length,
                in_total: sumType(['in']),
                out_total: sumType(['out', 'damage']),
                adjust_net: live.filter((r) => r.type === 'adjust').reduce((a, r) => a + Number(r.quantity || 0), 0),
                voided_count: rows.filter((r) => r.voided_at).length,
            },
            rows,
        };
    }

    // ===== تقرير الشبكات اللحظي — لقطة وقت الإنشاء + نص تلقائي لكل شبكة =====
    if (sections.includes('network_snapshot')) {
        const params = [];
        let siteP = null; let routeP = null; let branchP = null;
        if (siteId) { params.push(siteId); siteP = `$${params.length}`; }
        if (routeId) { params.push(routeId); routeP = `$${params.length}`; }
        if (branchId) { params.push(branchId); branchP = `$${params.length}`; }
        const siteScope = siteP ? `s.id = ${siteP}`
            : routeP ? `s.id = (SELECT site_id FROM network_routes WHERE id = ${routeP})`
            : branchP ? `s.id = (SELECT r.site_id FROM network_branches b JOIN network_routes r ON r.id = b.route_id WHERE b.id = ${branchP})`
            : '1=1';
        const devScopeParts = [];
        if (routeP) devScopeParts.push(`d.route_id = ${routeP}`);
        if (branchP) devScopeParts.push(`d.branch_id = ${branchP}`);
        const devScope = devScopeParts.length ? ` AND ${devScopeParts.join(' AND ')}` : '';
        const routesScope = routeP ? ` AND r.id = ${routeP}` : '';
        const branchesScope = `${routeP ? ` AND b.route_id = ${routeP}` : ''}${branchP ? ` AND b.id = ${branchP}` : ''}`;
        const baseDev = `d.deleted_at IS NULL AND d.in_review = false AND d.approval_status <> 'pending'${devScope}`;

        const siteRows = (await query(`
            WITH norm AS (
                SELECT dd.id,
                    CASE WHEN dd.mac_address IS NOT NULL AND BTRIM(dd.mac_address) <> '' THEN LOWER(REPLACE(REPLACE(BTRIM(dd.mac_address), ':', ''), '-', '')) END AS mac_key,
                    CASE WHEN dd.ip_address IS NOT NULL AND BTRIM(dd.ip_address) <> '' THEN BTRIM(dd.ip_address) END AS ip_key,
                    CASE WHEN dd.serial_number IS NOT NULL AND BTRIM(dd.serial_number) <> '' THEN LOWER(BTRIM(dd.serial_number)) END AS serial_key
                FROM devices dd
            ),
            dup_ids AS (
                SELECT id FROM norm WHERE mac_key IS NOT NULL AND mac_key IN (SELECT mac_key FROM norm WHERE mac_key IS NOT NULL GROUP BY mac_key HAVING COUNT(*) > 1)
                UNION
                SELECT id FROM norm WHERE ip_key IS NOT NULL AND ip_key IN (SELECT ip_key FROM norm WHERE ip_key IS NOT NULL GROUP BY ip_key HAVING COUNT(*) > 1)
                UNION
                SELECT id FROM norm WHERE serial_key IS NOT NULL AND serial_key IN (SELECT serial_key FROM norm WHERE serial_key IS NOT NULL GROUP BY serial_key HAVING COUNT(*) > 1)
            )
            SELECT s.id AS site_id, s.name AS site_name, s.is_active,
                (SELECT COUNT(*)::int FROM network_routes r WHERE r.site_id = s.id${routesScope}) AS routes_total,
                (SELECT COUNT(*)::int FROM network_routes r WHERE r.site_id = s.id AND r.status = 'healthy'${routesScope}) AS routes_healthy,
                (SELECT COUNT(*)::int FROM network_routes r WHERE r.site_id = s.id AND r.status = 'partial_outage'${routesScope}) AS routes_partial,
                (SELECT COUNT(*)::int FROM network_routes r WHERE r.site_id = s.id AND r.status = 'full_outage'${routesScope}) AS routes_outage,
                (SELECT COUNT(*)::int FROM network_branches b JOIN network_routes r2 ON r2.id = b.route_id WHERE r2.site_id = s.id${branchesScope}) AS branches_count,
                (SELECT COUNT(*)::int FROM devices d WHERE d.site_id = s.id AND ${baseDev}) AS devices_total,
                (SELECT COUNT(*)::int FROM devices d WHERE d.site_id = s.id AND ${baseDev} AND d.status = 'online') AS devices_online,
                (SELECT COUNT(*)::int FROM devices d WHERE d.site_id = s.id AND ${baseDev} AND d.status = 'offline') AS devices_offline,
                (SELECT COUNT(*)::int FROM devices d WHERE d.site_id = s.id AND ${baseDev} AND d.id IN (SELECT id FROM dup_ids)) AS duplicates,
                (SELECT COUNT(*)::int FROM devices d WHERE d.site_id = s.id AND d.deleted_at IS NULL AND d.in_review = true${devScope}) AS in_review_count,
                (SELECT COUNT(*)::int FROM devices d WHERE d.site_id = s.id AND d.deleted_at IS NULL AND d.in_review = false AND d.approval_status = 'pending'${devScope}) AS pending_count,
                (SELECT COUNT(*)::int FROM devices d WHERE d.site_id = s.id AND ${baseDev} AND d.location_lat IS NOT NULL AND d.location_lng IS NOT NULL) AS with_location
            FROM sites s
            WHERE ${siteScope}
            ORDER BY s.name ASC`, params)).rows;

        const linkedBySite = new Map();
        const linkedRows = (await query(
            `SELECT site_id, status, ip_address FROM devices
             WHERE is_mikrotik_linked = true AND deleted_at IS NULL AND site_id IS NOT NULL ORDER BY id`
        )).rows;
        for (const lr of linkedRows) {
            if (!linkedBySite.has(lr.site_id)) linkedBySite.set(lr.site_id, []);
            linkedBySite.get(lr.site_id).push(lr);
        }
        const siteRouters = (await query(
            `SELECT id, mikrotik_host FROM sites WHERE mikrotik_enabled = true AND mikrotik_host IS NOT NULL AND mikrotik_host <> ''`
        )).rows;
        const siteRouterHost = new Map(siteRouters.map((s) => [s.id, s.mikrotik_host]));
        const lastSyncRow = (await query(
            `SELECT finished_at, started_at, status, details FROM discovery_sync_log ORDER BY started_at DESC LIMIT 1`
        )).rows[0] || null;
        const lastSyncAt = lastSyncRow ? (lastSyncRow.finished_at || lastSyncRow.started_at) : null;
        const syncErrs = Array.isArray(lastSyncRow?.details?.errors) ? lastSyncRow.details.errors.map(String) : [];
        const hostFailedInLastSync = (host) => Boolean(host) && syncErrs.some((e) => e.includes(String(host)));
        const lastSyncRecent = Boolean(lastSyncAt && ['success', 'partial'].includes(lastSyncRow.status)
            && (Date.now() - new Date(lastSyncAt).getTime() < 15 * 60 * 1000));
        const hostOk = (host) => lastSyncRecent && !hostFailedInLastSync(host);

        const fmtNum = (n) => Number(n || 0).toLocaleString('en-US');
        const rows = siteRows.map((s) => {
            const routesTotal = Number(s.routes_total || 0);
            const healthPct = routesTotal ? Math.round((Number(s.routes_healthy || 0) / routesTotal) * 100) : 0;
            const linked = linkedBySite.get(s.site_id) || [];
            let routerStatus; let routerHost = null;
            if (linked.length) {
                routerStatus = (linked.some((d) => d.status === 'online') || linked.some((d) => hostOk(d.ip_address))) ? 'متصل' : 'غير متصل';
                routerHost = linked[0].ip_address;
            } else if (siteRouterHost.has(s.site_id)) {
                routerStatus = hostOk(siteRouterHost.get(s.site_id)) ? 'متصل' : 'غير متصل';
                routerHost = siteRouterHost.get(s.site_id);
            } else {
                routerStatus = 'بدون راوتر مربوط';
            }
            const totalDev = Number(s.devices_total || 0);
            const onlinePct = totalDev ? Math.round((Number(s.devices_online || 0) / totalDev) * 100) : 0;
            const narrative = `شبكة «${s.site_name}»: حالة اتصال الراوتر ${routerStatus}${routerHost ? ` (${routerHost})` : ''}، وآخر مزامنة ${lastSyncAt ? new Date(lastSyncAt).toLocaleString('ar-EG') : 'لا توجد'}. `
                + `تضم ${fmtNum(routesTotal)} مسارات (سليمة ${fmtNum(s.routes_healthy)} بنسبة ${healthPct}%`
                + `${Number(s.routes_partial) ? `، انقطاع جزئي ${fmtNum(s.routes_partial)}` : ''}`
                + `${Number(s.routes_outage) ? `، انقطاع كامل ${fmtNum(s.routes_outage)}` : ''}) و${fmtNum(s.branches_count)} فروعاً. `
                + `الأجهزة المسجلة ${fmtNum(totalDev)} منها متصل الآن ${fmtNum(s.devices_online)} (${onlinePct}%) ومنقطع ${fmtNum(s.devices_offline)}، `
                + `وتوجد ${fmtNum(s.duplicates)} مكررة و${fmtNum(s.in_review_count)} قيد المراجعة و${fmtNum(s.pending_count)} بانتظار الموافقة.`;
            return {
                ...s,
                route_health_pct: healthPct,
                router_status: routerStatus,
                router_host: routerHost,
                last_sync_at: lastSyncAt,
                narrative,
            };
        });

        const sumKey = (k) => rows.reduce((a, r) => a + Number(r[k] || 0), 0);
        out.sections.network_snapshot = {
            summary: {
                sites_count: rows.length,
                routes_total: sumKey('routes_total'),
                healthy_routes: sumKey('routes_healthy'),
                branches_total: sumKey('branches_count'),
                devices_total: sumKey('devices_total'),
                devices_online: sumKey('devices_online'),
                devices_offline: sumKey('devices_offline'),
                duplicates_total: sumKey('duplicates'),
                in_review_total: sumKey('in_review_count'),
                pending_total: sumKey('pending_count'),
            },
            rows,
            narratives: rows.map((r) => r.narrative),
        };
    }

    return out;
}

module.exports = { buildReportData, normalizeSections, REPORT_SECTIONS, toIntOrNull, DEVICE_STATUSES, TICKET_STATUSES };
