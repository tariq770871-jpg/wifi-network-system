/**
 * Network Routes Service — مسارات الشبكة
 * --------------------------------------
 * كل مسار مرتبط بشبكة (site) وله:
 *  - outage_threshold_pct: نسبة الأجهزة المنقطعة التي تعتبر سقوطاً كاملاً
 *  - anchor_device_id: جهاز ارتكاز؛ انقطاعه وحده يُعتبر سقوطاً كاملاً
 *  - confirm_cycles / confirm_seconds: تأكيد الحالة عبر دورات متتالية ومهلة زمنية
 *
 * لا تُعتمد الحالة قبل اكتمال التأكيد — تُحفظ كـ pending_status مع عدد الدورات
 * ووقت البداية، ثم يحدث التنبيه الفوري مرة واحدة عند تغيير الحالة فعلياً.
 */
const { query } = require('../../shared/db');
const { emitToRoles } = require('../../shared/realtime');

const STATUSES = ['healthy', 'partial_outage', 'full_outage'];
const EVENT_BY_STATUS = {
    full_outage: 'full_outage',
    partial_outage: 'partial_outage',
    healthy: 'recovered',
};
const STATUS_LABEL = {
    healthy: 'صحيح',
    partial_outage: 'انقطاع جزئي',
    full_outage: 'سقوط مسار كامل',
};

const ROUTE_SELECT = `
    SELECT r.*, s.name AS site_name, s.location AS site_location,
           d.name AS anchor_device_name, d.ip_address AS anchor_ip,
           (SELECT COUNT(*)::int FROM network_route_alerts a WHERE a.route_id = r.id) AS alert_count,
           (SELECT a.created_at FROM network_route_alerts a WHERE a.route_id = r.id
              ORDER BY a.created_at DESC LIMIT 1) AS last_alert_at
      FROM network_routes r
      LEFT JOIN sites s ON s.id = r.site_id
      LEFT JOIN devices d ON d.id = r.anchor_device_id`;

function shapeRoute(row) {
    if (!row) return null;
    return {
        ...row,
        outage_threshold_pct: Number(row.outage_threshold_pct),
        offline_devices: row.offline_devices || [],
        total_devices: Number(row.total_devices || 0),
        offline_count: Number(row.offline_count || 0),
        offline_pct: row.total_devices
            ? Math.round((Number(row.offline_count) / Number(row.total_devices)) * 10000) / 100
            : 0,
        confirmation: {
            candidate: row.pending_status || row.status,
            hits: Number(row.pending_hits || 0),
            required_hits: Number(row.confirm_cycles ?? 2),
            since: row.pending_since || null,
            required_seconds: Number(row.confirm_seconds ?? 60),
            confirmed: !row.pending_status,
        },
    };
}

/** الأجهزة المُسندة صراحةً إلى المسار — الأجهزة المنزلية مستثناة من حساب السقوط */
async function routeDevices(route) {
    const res = await query(
        `SELECT id, name, ip_address, mac_address, status
           FROM devices
          WHERE route_id = $1 AND COALESCE(is_home_device, false) = false
          ORDER BY name`,
        [route.id]
    );
    return res.rows;
}

function deviceBrief(d) {
    return {
        id: d.id,
        name: d.name,
        ip: d.ip_address || null,
        mac: d.mac_address || null,
    };
}

async function listRoutes(filters = {}) {
    const conditions = [];
    const params = [];
    if (filters.site_id && Number.isInteger(Number(filters.site_id))) {
        params.push(Number(filters.site_id));
        conditions.push(`r.site_id = $${params.length}`);
    }
    if (filters.status && STATUSES.includes(filters.status)) {
        params.push(filters.status);
        conditions.push(`r.status = $${params.length}`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await query(`${ROUTE_SELECT} ${where} ORDER BY s.name, r.name`, params);

    return Promise.all(res.rows.map(async (row) => {
        const devices = await routeDevices(row);
        const offline = devices.filter((d) => d.status === 'offline').map(deviceBrief);
        return shapeRoute({ ...row, total_devices: devices.length, offline_count: offline.length, offline_devices: offline });
    }));
}

async function getRoute(id) {
    const res = await query(`${ROUTE_SELECT} WHERE r.id = $1`, [id]);
    const row = res.rows[0];
    if (!row) return null;
    const devices = await routeDevices(row);
    const offline = devices.filter((d) => d.status === 'offline').map(deviceBrief);
    return shapeRoute({ ...row, total_devices: devices.length, offline_count: offline.length, offline_devices: offline });
}

/** جهاز الارتكاز يجب أن ينتمي إلى شبكة المسار — يمنع ارتكازاً صامتاً لا يُحتسب */
async function assertAnchorBelongsToSite(anchorDeviceId, siteId) {
    if (anchorDeviceId == null) return;
    if (!siteId) {
        const err = new Error('جهاز الارتكاز يحتاج إلى شبكة محددة للمسار');
        err.statusCode = 400;
        throw err;
    }
    const res = await query('SELECT id FROM devices WHERE id = $1 AND site_id = $2', [anchorDeviceId, siteId]);
    if (!res.rowCount) {
        const err = new Error('جهاز الارتكاز غير تابع لشبكة هذا المسار');
        err.statusCode = 400;
        throw err;
    }
}

async function createRoute(data, userId) {
    await assertAnchorBelongsToSite(data.anchor_device_id || null, data.site_id || null);
    const res = await query(
        `INSERT INTO network_routes
            (site_id, name, outage_threshold_pct, anchor_device_id, confirm_cycles,
             confirm_seconds, notes, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         RETURNING id`,
        [
            data.site_id || null,
            data.name.trim(),
            data.outage_threshold_pct ?? 70,
            data.anchor_device_id || null,
            data.confirm_cycles ?? 2,
            data.confirm_seconds ?? 60,
            data.notes || null,
            userId || null,
        ]
    );
    return getRoute(res.rows[0].id);
}

async function updateRoute(id, data) {
    if (data.anchor_device_id !== undefined || data.site_id !== undefined) {
        const current = await getRoute(id);
        if (!current) return null;
        const nextSite = data.site_id !== undefined ? (data.site_id || null) : current.site_id;
        const nextAnchor = data.anchor_device_id !== undefined ? (data.anchor_device_id || null) : current.anchor_device_id;
        await assertAnchorBelongsToSite(nextAnchor, nextSite);
    }
    const fields = [];
    const params = [];
    const add = (column, value) => {
        params.push(value);
        fields.push(`${column} = $${params.length}`);
    };
    if (data.name !== undefined) add('name', data.name.trim());
    if (data.site_id !== undefined) add('site_id', data.site_id || null);
    if (data.outage_threshold_pct !== undefined) add('outage_threshold_pct', data.outage_threshold_pct);
    if (data.anchor_device_id !== undefined) add('anchor_device_id', data.anchor_device_id || null);
    if (data.confirm_cycles !== undefined) add('confirm_cycles', data.confirm_cycles);
    if (data.confirm_seconds !== undefined) add('confirm_seconds', data.confirm_seconds);
    if (data.notes !== undefined) add('notes', data.notes || null);
    if (!fields.length) return getRoute(id);
    add('updated_at', new Date().toISOString());
    params.push(id);
    const res = await query(`UPDATE network_routes SET ${fields.join(', ')} WHERE id = $${params.length} RETURNING id`, params);
    return res.rowCount ? getRoute(id) : null;
}

async function deleteRoute(id) {
    const res = await query('DELETE FROM network_routes WHERE id = $1 RETURNING id', [id]);
    return res.rowCount > 0;
}

async function getAlerts(routeId, limit = 50) {
    const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
    const res = await query(
        `SELECT a.*, r.name AS route_name, s.name AS site_name
           FROM network_route_alerts a
           LEFT JOIN network_routes r ON r.id = a.route_id
           LEFT JOIN sites s ON s.id = a.site_id
          WHERE a.route_id = $1
          ORDER BY a.created_at DESC
          LIMIT $2`,
        [routeId, safeLimit]
    );
    return res.rows;
}

async function insertAlert(route, eventType, offlineDevices, offlineCount, total, message, status) {
    const res = await query(
        `INSERT INTO network_route_alerts
            (route_id, site_id, event_type, status, offline_count, total_devices, offline_devices, message)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)
         RETURNING id, created_at`,
        [
            route.id, route.site_id || null, eventType, status || route.status, offlineCount, total,
            JSON.stringify(offlineDevices), message,
        ]
    );
    return {
        id: res.rows[0].id,
        created_at: res.rows[0].created_at,
        route_id: route.id,
        route_name: route.name,
        site_name: route.site_name || null,
        event_type: eventType,
        status: status || route.status,
        offline_count: offlineCount,
        total_devices: total,
        offline_devices: offlineDevices,
        message,
    };
}

function buildMessage(route, eventType, offlineDevices, total, recoveredCount) {
    const site = route.site_name ? ` في شبكة «${route.site_name}»` : '';
    if (eventType === 'recovered') {
        if (!total) return `عودة المسار «${route.name}»${site} — لا توجد أجهزة مرتبطة حالياً`;
        return `عودة المسار «${route.name}»${site} — تعافى ${recoveredCount || 0} من ${total} جهاز وأصبح متاحاً`;
    }
    const pct = total ? Math.round((offlineDevices.length / total) * 100) : 0;
    const type = eventType === 'full_outage' ? STATUS_LABEL.full_outage : STATUS_LABEL.partial_outage;
    const names = offlineDevices.slice(0, 8).map((d) =>
        `${d.name}${d.ip ? ` (${d.ip})` : ''}${d.mac ? ` / ${d.mac}` : ''}`
    ).join('؛ ');
    const extra = offlineDevices.length > 8 ? ` و${offlineDevices.length - 8} أجهزة أخرى` : '';
    return `${type}: «${route.name}»${site} — ${offlineDevices.length} من ${total} جهاز طفي (${pct}%). الأجهزة: ${names || 'لا يوجد'}${extra}`;
}

/**
 * تقييم مسار واحد: يحسب الحالة المرشحة، يؤكدها عبر الدورات/المهلة،
 * ثم يعتمد الحالة ويرسل تنبيهاً فورياً عند التغيير فقط (لا تنبيهات لحظية مكررة).
 */
async function evaluateRoute(routeId) {
    const routeRow = await query(`${ROUTE_SELECT} WHERE r.id = $1`, [routeId]);
    const route = routeRow.rows[0];
    if (!route) return null;

    const devices = await routeDevices(route);
    const offlineDevices = devices.filter((d) => d.status === 'offline').map(deviceBrief);
    const total = devices.length;
    const offlinePct = total ? (offlineDevices.length / total) * 100 : 0;
    const threshold = Number(route.outage_threshold_pct);
    // جهاز الارتكاز يُفحص مباشرة — انقطاعه يُسقط المسار حتى لو لم يُسند إلى قائمة الأجهزة
    const anchorRow = route.anchor_device_id
        ? await query('SELECT id, status FROM devices WHERE id = $1', [route.anchor_device_id])
        : null;
    const anchorOffline = !!anchorRow?.rows[0] && anchorRow.rows[0].status === 'offline';

    let candidate = 'healthy';
    if (anchorOffline || offlinePct >= threshold) candidate = 'full_outage';
    else if (offlineDevices.length > 0) candidate = 'partial_outage';

    const now = Date.now();
    const cycles = Number(route.confirm_cycles ?? 2);
    const seconds = Number(route.confirm_seconds ?? 60);
    const sameCandidate = route.pending_status === candidate;
    const hits = sameCandidate ? Number(route.pending_hits || 0) + 1 : 1;
    const sinceMs = sameCandidate && route.pending_since ? new Date(route.pending_since).getTime() : now;
    const elapsedMs = now - sinceMs;
    const confirmed = candidate !== route.status && hits >= cycles && elapsedMs >= seconds * 1000;

    let alert = null;
    if (confirmed) {
        const previous = route.status;
        await query(
            `UPDATE network_routes
                SET status = $2, pending_status = NULL, pending_since = NULL, pending_hits = 0,
                    last_checked_at = NOW(), last_status_change_at = NOW(), updated_at = NOW()
              WHERE id = $1`,
            [route.id, candidate]
        );
        const eventType = EVENT_BY_STATUS[candidate];
        const message = buildMessage(route, eventType, offlineDevices, total, devices.length - offlineDevices.length);
        alert = await insertAlert(route, eventType, offlineDevices, offlineDevices.length, total, message, candidate);
        emitToRoles('route:alert', {
            ...alert,
            previous_status: previous,
            site_name: route.site_name || null,
            anchor_device_name: route.anchor_device_name || null,
            anchor_offline: anchorOffline,
            offline_pct: Math.round(offlinePct * 100) / 100,
            threshold_pct: threshold,
        });
    } else if (candidate === route.status) {
        // عادت الحالة لما هو معتمد — نُلغي أي تأكيد معلّق حتى لا يبقى إنذار قديم
        await query(
            `UPDATE network_routes
                SET pending_status = NULL, pending_since = NULL, pending_hits = 0,
                    last_checked_at = NOW()
              WHERE id = $1`,
            [route.id]
        );
    } else {
        await query(
            `UPDATE network_routes
                SET pending_status = $2, pending_since = $3::timestamptz, pending_hits = $4,
                    last_checked_at = NOW()
              WHERE id = $1`,
            [route.id, candidate, new Date(sinceMs).toISOString(), hits]
        );
    }

    return {
        route: { ...route, status: confirmed ? candidate : route.status },
        candidate,
        confirmed,
        total_devices: total,
        offline_count: offlineDevices.length,
        offline_pct: Math.round(offlinePct * 100) / 100,
        anchor_offline: anchorOffline,
        pending: confirmed ? null : { status: candidate, hits, required_hits: cycles, since: new Date(sinceMs).toISOString() },
        alert,
    };
}

async function evaluateAll() {
    const res = await query('SELECT id FROM network_routes ORDER BY id');
    const results = [];
    for (const row of res.rows) {
        try {
            results.push(await evaluateRoute(row.id));
        } catch (err) {
            results.push({ route_id: row.id, error: err.message });
        }
    }
    return results;
}



async function listBranches(filters = {}) {
    const params = [];
    const where = [];
    if (filters.route_id) { params.push(Number(filters.route_id)); where.push(`b.route_id = $${params.length}`); }
    if (filters.site_id) { params.push(Number(filters.site_id)); where.push(`r.site_id = $${params.length}`); }
    const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const res = await query(
        `SELECT b.*, r.name AS route_name, r.site_id, s.name AS site_name,
                (SELECT COUNT(*)::int FROM devices d WHERE d.branch_id = b.id AND d.deleted_at IS NULL) AS devices_count
         FROM network_branches b
         JOIN network_routes r ON r.id = b.route_id
         LEFT JOIN sites s ON s.id = r.site_id
         ${whereSql}
         ORDER BY r.name ASC, b.name ASC`, params
    );
    return res.rows;
}

async function getBranch(id) {
    const res = await query(
        `SELECT b.*, r.name AS route_name, r.site_id, s.name AS site_name
         FROM network_branches b
         JOIN network_routes r ON r.id = b.route_id
         LEFT JOIN sites s ON s.id = r.site_id
         WHERE b.id = $1`, [id]
    );
    return res.rows[0] || null;
}

async function createBranch(data, userId) {
    const routeId = Number(data.route_id);
    if (!routeId) { const e = new Error('المسار مطلوب'); e.statusCode = 400; throw e; }
    const route = await getRoute(routeId);
    if (!route) { const e = new Error('المسار غير موجود'); e.statusCode = 404; throw e; }
    const name = String(data.name || '').trim();
    if (!name) { const e = new Error('اسم الفرع مطلوب'); e.statusCode = 400; throw e; }
    const dup = await query('SELECT id FROM network_branches WHERE route_id = $1 AND LOWER(name) = LOWER($2)', [routeId, name]);
    if (dup.rowCount) { const e = new Error('اسم الفرع موجود بالفعل ضمن هذا المسار'); e.statusCode = 409; throw e; }
    const res = await query(
        `INSERT INTO network_branches (route_id, name, notes, is_active, created_by)
         VALUES ($1,$2,$3,$4,$5) RETURNING *`,
        [routeId, name, data.notes || null, data.is_active === false ? false : true, userId || null]
    );
    return getBranch(res.rows[0].id);
}

async function updateBranch(id, data) {
    const existing = await getBranch(id);
    if (!existing) return null;
    const name = data.name !== undefined ? String(data.name || '').trim() : existing.name;
    if (!name) { const e = new Error('اسم الفرع مطلوب'); e.statusCode = 400; throw e; }
    let routeId = existing.route_id;
    if (data.route_id !== undefined) {
        routeId = Number(data.route_id);
        const route = await getRoute(routeId);
        if (!route) { const e = new Error('المسار غير موجود'); e.statusCode = 404; throw e; }
    }
    const dup = await query('SELECT id FROM network_branches WHERE route_id = $1 AND LOWER(name) = LOWER($2) AND id <> $3', [routeId, name, id]);
    if (dup.rowCount) { const e = new Error('اسم الفرع موجود بالفعل ضمن هذا المسار'); e.statusCode = 409; throw e; }
    await query(
        `UPDATE network_branches SET route_id=$2, name=$3, notes=$4, is_active=$5, updated_at=NOW() WHERE id=$1`,
        [id, routeId, name, data.notes !== undefined ? (data.notes || null) : existing.notes, data.is_active !== undefined ? !!data.is_active : existing.is_active]
    );
    // keep devices consistent if route changed
    if (Number(routeId) !== Number(existing.route_id)) {
        await query('UPDATE devices SET route_id = $2 WHERE branch_id = $1', [id, routeId]);
    }
    return getBranch(id);
}

async function deleteBranch(id) {
    const existing = await getBranch(id);
    if (!existing) return null;
    await query('UPDATE devices SET branch_id = NULL WHERE branch_id = $1', [id]);
    await query('DELETE FROM network_branches WHERE id = $1', [id]);
    return existing;
}
module.exports = {
    STATUSES,
    listRoutes,
    getRoute,
    createRoute,
    updateRoute,
    deleteRoute,
    getAlerts,
    evaluateRoute,
    evaluateAll,
    // FEATURE: الفروع (Site → Route → Branch)
    listBranches,
    getBranch,
    createBranch,
    updateBranch,
    deleteBranch,
};
