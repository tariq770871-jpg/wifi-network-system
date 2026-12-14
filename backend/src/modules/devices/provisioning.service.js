/**
 * Provisioning Service — مطابقة الأجهزة التي يضيفها الفني مع أجهزة MikroTik Neighbors
 * -------------------------------------------------------------------------------
 * - لقطة Neighbors تُحفظ في neighbor_observations مع كل مزامنة، فتُستخدم للمطابقة
 *   الفورية لحظة إضافة الجهاز دون فتح اتصال جديد بالراوتر.
 * - الجهاز الذي لم يظهر بعد يُحفظ is_pre_provisioned = true، وأول ظهور له في
 *   Neighbors يُفعّله ويدمج بيانات الفني بالبيانات الفنية بلا جهاز مكرر.
 */
const { query } = require('../../shared/db');

const str = (value) => (value === null || value === undefined ? '' : String(value).trim());

/** MAC موحّد: AA:BB:CC:DD:EE:FF بغض النظر عن الفواصل أو الحالة */
function normalizeMac(value) {
    const hex = str(value).replace(/[^0-9a-fA-F]/g, '').toUpperCase();
    if (!/^[0-9A-F]{12}$/.test(hex)) return null;
    return hex.match(/.{2}/g).join(':');
}

/** مفتاح مقارنة آمن للاسم/الهوية: صغير بلا مسافات أو رموز تنسيق */
function normalizeKey(value) {
    return str(value)
        .toLowerCase()
        .replace(/[\u0640\s\-_.()]/g, '')
        .replace(/[^a-z0-9\u0600-\u06ff]/g, '');
}

function unique(list) {
    return [...new Set(list.filter(Boolean))];
}

function keysOf(row, fields) {
    return unique(fields.map((field) => normalizeKey(row[field]))).filter((k) => k.length >= 2);
}

/** تحويل سطر Neighbors (أو إدخال جديد من الراوتر) إلى صيغة موحّدة */
function normalizeEntry(entry = {}, context = {}) {
    const identity = str(entry.identity || entry.hostname || entry.neighbor_identity || null);
    return {
        mac: normalizeMac(entry.mac || entry.mac_address),
        ip: str(entry.ip || entry.ip_address).toLowerCase() || null,
        identity: identity || null,
        hostname: str(entry.hostname || identity) || null,
        interface: str(entry.interface || entry.interface_name) || null,
        source: str(entry.source) || 'neighbor',
        discovered_from: str(context.discovered_from || entry.discovered_from) || null,
        site_id: context.router_site_id ?? entry.site_id ?? null,
    };
}

/** نقاط قوة المطابقة: MAC أقوى من IP ثم الهوية/الاسم */
function matchScore(row, keys, mac, ip) {
    let score = 0;
    const rowMac = normalizeMac(row.mac_address || row.mac);
    const rowIp = str(row.ip_address || row.ip).toLowerCase();
    if (mac && rowMac === mac) score += 100;
    if (ip && rowIp === ip) score += 50;
    if (keysOf(row, ['neighbor_identity', 'hostname', 'name', 'device_number', 'visible_network_number'])
        .some((k) => keys.includes(k))) score += 40;
    return score;
}

/** أفضل جهاز مطابق لـ Neighbor واحد (بلا تكرار وبلا تخمين على أسماء عامة) */
function pickBestMatch(rows, entry, extraKeys = []) {
    const keys = unique([...keysOf(entry, ['identity', 'hostname']), ...extraKeys]);
    const candidates = rows
        .map((row) => ({ row, score: matchScore(row, keys, entry.mac, entry.ip) }))
        .filter((item) => item.score > 0)
        .sort((a, b) => b.score - a.score || Number(a.row.id || 0) - Number(b.row.id || 0));
    return candidates.length ? candidates[0].row : null;
}

/** حفظ/تحديث لقطة Neighbors الأخيرة — MAC هو المفتاح فلا تنمو الجدول بلا حد */
async function recordObservation(entry, context = {}, client = null) {
    const n = normalizeEntry(entry, context);
    if (!n.mac) return null;
    const run = client ? (sql, params) => client.query(sql, params) : (sql, params) => query(sql, params);
    const res = await run(
        `INSERT INTO neighbor_observations
             (mac, ip_address, neighbor_identity, hostname, interface_name, discovered_from, site_id, source, last_seen)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,NOW())
         ON CONFLICT (mac) DO UPDATE SET
             ip_address = EXCLUDED.ip_address,
             neighbor_identity = EXCLUDED.neighbor_identity,
             hostname = EXCLUDED.hostname,
             interface_name = EXCLUDED.interface_name,
             discovered_from = EXCLUDED.discovered_from,
             site_id = COALESCE(EXCLUDED.site_id, neighbor_observations.site_id),
             source = EXCLUDED.source,
             last_seen = NOW()
         WHERE neighbor_observations.ip_address IS DISTINCT FROM EXCLUDED.ip_address
            OR neighbor_observations.neighbor_identity IS DISTINCT FROM EXCLUDED.neighbor_identity
            OR neighbor_observations.hostname IS DISTINCT FROM EXCLUDED.hostname
            OR neighbor_observations.interface_name IS DISTINCT FROM EXCLUDED.interface_name
            OR neighbor_observations.discovered_from IS DISTINCT FROM EXCLUDED.discovered_from
            OR neighbor_observations.site_id IS DISTINCT FROM EXCLUDED.site_id
            OR neighbor_observations.source IS DISTINCT FROM EXCLUDED.source
            OR neighbor_observations.last_seen < NOW() - INTERVAL '30 seconds'`,
        [n.mac, n.ip, n.identity, n.hostname, n.interface, n.discovered_from, n.site_id, n.source]
    );
    return res.rows[0] || n;
}

/** إيجاد أحدث إدخال Neighbors يطابق بيانات الجهاز الذي أُضيف للتو */
async function findNeighborSnapshot(device = {}) {
    const mac = normalizeMac(device.mac_address);
    const ip = str(device.ip_address).toLowerCase() || null;
    const keys = unique(keysOf(device, ['name', 'device_number', 'visible_network_number', 'hostname']));
    if (!mac && !ip && !keys.length) return null;

    const res = await query('SELECT * FROM neighbor_observations ORDER BY last_seen DESC LIMIT 1000').catch(() => ({ rows: [] }));
    const match = pickBestMatch(res.rows, { mac, ip, identity: null, hostname: null }, keys);
    return match ? normalizeEntry(match) : null;
}

/** إيجاد جهاز موجود يمثّل نفس Neighbor حتى لا ننشئ جهازاً مكرراً */
async function findDeviceForNeighbor(entry = {}, excludeId = null) {
    const n = normalizeEntry(entry);
    const res = await query('SELECT * FROM devices ORDER BY id LIMIT 5000');
    const rows = excludeId == null ? res.rows : res.rows.filter((r) => Number(r.id) !== Number(excludeId));
    return pickBestMatch(rows, n);
}

/** دمج بيانات الفني مع بيانات Neighbors على جهاز موجود (أو جهاز أُدرك للتو) */
async function mergeDeviceWithNeighbor(deviceId, technician = {}, entry = {}) {
    // FEATURE: الجهاز المعلّق لا يُفعّل ولا تُحدَّث بياناته قبل موافقة المدير/الدعم
    const guard = await query('SELECT approval_status FROM devices WHERE id = $1', [deviceId]).catch(() => ({ rows: [] }));
    if (guard.rows[0]?.approval_status === 'pending') return guard.rows[0];
    const n = normalizeEntry(entry);
    const sets = [];
    const params = [];
    const assignedCols = new Set();
    const assign = (column, value) => {
        if (assignedCols.has(column)) return;
        if (value === undefined || value === null || str(value) === '') return;
        assignedCols.add(column);
        params.push(typeof value === 'string' ? str(value) : value);
        sets.push(`${column} = $${params.length}`);
    };
    const text = (value) => (value === undefined || value === null || str(value) === '' ? null : str(value));

    assign('name', text(technician.name));
    assign('device_number', text(technician.device_number));
    assign('visible_network_number', text(technician.visible_network_number));
    assign('customer_name', text(technician.customer_name));
    assign('customer_phone', text(technician.customer_phone));
    assign('model', text(technician.model));
    assign('notes', text(technician.notes));
    assign('serial_number', text(technician.serial_number));
    assign('installed_at', technician.installed_at || null);
    assign('installed_by', technician.installed_by == null ? null : Number(technician.installed_by));
    assign('created_by', technician.created_by == null ? null : Number(technician.created_by));
    assign('location_lat', technician.location_lat ?? null);
    assign('location_lng', technician.location_lng ?? null);
    assign('location_address', text(technician.location_address));
    assign('coordinate_source', text(technician.coordinate_source));
    assign('gps_accuracy', technician.gps_accuracy ?? null);
    assign('accessories', text(technician.accessories));
    assign('cable_length_m', technician.cable_length_m == null || technician.cable_length_m === '' ? null : Number(technician.cable_length_m));
    // أُزيل تصنيف «داخلي»: true فقط يعني خارجي، وfalse/null يعيدان إلى «بدون تحديد»
    if (technician.is_external_device === true) {
        assign('is_external_device', true);
        // FEATURE: الخارجي بلا عميل — تصفير صريح حتى لو كان للجهاز المدموج بيانات عميل قديمة
        sets.push('customer_name = NULL', 'customer_phone = NULL', 'customer_id_photo_data = NULL');
    } else if (technician.is_external_device === false || technician.is_external_device === null) {
        assign('is_external_device', null);
        assign('external_assigned_at', null);
        assign('external_assigned_by', null);
    }
    assign('site_id', technician.site_id == null ? null : Number(technician.site_id));
    assign('route_id', technician.route_id == null ? null : Number(technician.route_id));
    assign('mac_address', normalizeMac(technician.mac_address));

    // البيانات الفنية من Neitors تُحدَّث دائماً عند الظهور (لا تُترك قديمة)
    assign('ip_address', n.ip);
    assign('hostname', n.hostname);
    assign('interface_name', n.interface);
    params.push(n.source);
    sets.push(`discovery_source = $${params.length}`);
    params.push(n.discovered_from);
    sets.push(`discovered_from = $${params.length}`);
    if (n.site_id != null && !assignedCols.has('site_id')) {
        params.push(Number(n.site_id));
        sets.push(`site_id = COALESCE(site_id, $${params.length})`);
    }
    sets.push(
        'status = \'online\'',
        'last_seen = NOW()',
        'first_seen_at = COALESCE(first_seen_at, NOW())',
        'discovery_updated_at = NOW()',
        'offline_ignored_at = NULL',
        'is_pre_provisioned = false',
        'neighbor_matched_at = NOW()',
        'updated_at = NOW()'
    );

    params.push(deviceId);
    const res = await query(
        `UPDATE devices SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`,
        params
    );
    return res.rows[0] || null;
}

/**
 * تفعيل جهاز محضّر مسبقاً عند أول ظهور له في Neighbors.
 * يُستدعى داخل معاملة المزامنة حتى لا يتكرر أو يُضاف جهاز جديد.
 */
async function activatePreProvisioned(entry, context = {}, client = null) {
    const n = normalizeEntry(entry, context);
    const run = client ? (sql, params) => client.query(sql, params) : (sql, params) => query(sql, params);
    const pending = await run(`SELECT * FROM devices
        WHERE is_pre_provisioned = true AND approval_status = 'approved' ORDER BY id LIMIT 5000`);
    const device = pickBestMatch(pending.rows, n);
    if (!device) return null;

    const res = await run(
        `UPDATE devices SET
             ip_address = COALESCE($2, ip_address),
             hostname = COALESCE($3, hostname),
             interface_name = COALESCE($4, interface_name),
             discovery_source = $5,
             discovered_from = $6,
             site_id = COALESCE(site_id, $7),
             status = 'online',
             last_seen = NOW(),
             first_seen_at = COALESCE(first_seen_at, NOW()),
             discovery_updated_at = NOW(),
             offline_ignored_at = NULL,
             is_pre_provisioned = false,
             neighbor_matched_at = NOW(),
             updated_at = NOW()
         WHERE id = $1 AND is_pre_provisioned = true AND approval_status = 'approved'
         RETURNING id, name, site_id, status, last_seen, is_pre_provisioned`,
        [device.id, n.ip, n.hostname, n.interface, n.source, n.discovered_from, n.site_id]
    );
    return res.rows[0] || null;
}

module.exports = {
    normalizeMac,
    normalizeKey,
    normalizeEntry,
    recordObservation,
    findNeighborSnapshot,
    findDeviceForNeighbor,
    mergeDeviceWithNeighbor,
    activatePreProvisioned,
};
