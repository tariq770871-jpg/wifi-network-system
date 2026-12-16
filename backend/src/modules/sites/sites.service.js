/**
 * Sites Service — الشبكات/المواقع (مجموعات العمل)
 * ------------------------------------------------
 * كل "شبكة" عند العميل = موقع تشغيل مستقل (حي/قرية/منطقة) له راوتراته
 * وبلاغاته؛ الفريق الفني واحد يخدم جميع الشبكات.
 * جدول sites + ربط tickets.site_id و devices.site_id
 *
 * NOTE: جدول networks الموجود مسبقاً مخصص للـ SSIDs التقنية
 * (band/channel/frequency) وليس له علاقة بهذا المفهوم.
 */
const { query } = require('../../shared/db');
const { parsePagination, buildMeta } = require('../../shared/utils/pagination');
const mikrotik = require('../devices/mikrotik.service');

/**
 * تعقيم استجابة الشبكة:
 * - لا تُعرض كلمة المرور المشفّرة ولا مجزّئ توكن الدفع لأي دور.
 * - الفني لا يرى بيانات ربط MikroTik الداخلية (المضيف/المستخدم/المنفذ) ولا ملاحظات الإدارة.
 */
function sanitizeSite(row, role = 'admin') {
    if (!row) return null;
    const safe = { ...row };
    delete safe.mikrotik_password_encrypted;
    delete safe.discovery_push_token_hash;
    safe.mikrotik_has_password = !!row.mikrotik_password_encrypted;
    if (role === 'technician') {
        delete safe.mikrotik_host;
        delete safe.mikrotik_port;
        delete safe.mikrotik_username;
        delete safe.mikrotik_mode;
        delete safe.mikrotik_has_password;
        delete safe.notes;
    }
    return safe;
}

/** قائمة الشبكات مع عدد البلاغات والأجهزة المرتبطة بكل شبكة */
async function listSites(queryParams = {}, role = 'admin') {
    const { page, limit, offset } = parsePagination(queryParams, 500);
    const conditions = [];
    const params = [];

    // افتراضياً: الشبكات النشطة فقط — الصفحة الإدارية ترسل include_inactive=true
    if (queryParams.is_active === 'false') {
        conditions.push('s.is_active = false');
    } else if (queryParams.include_inactive === 'true') {
        // بدون شرط — الكل
    } else {
        conditions.push('s.is_active = true');
    }
    if (queryParams.search) {
        params.push(`%${String(queryParams.search).trim()}%`);
        const p = `$${params.length}`;
        conditions.push(`(s.name ILIKE ${p} OR s.location ILIKE ${p})`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const countResult = await query(`SELECT COUNT(*)::int AS total FROM sites s ${where}`, params);
    const result = await query(
        `SELECT s.*,
                u.full_name AS created_by_username,
                (SELECT COUNT(*)::int FROM tickets t WHERE t.site_id = s.id) AS tickets_count,
                (SELECT COUNT(*)::int FROM devices d WHERE d.site_id = s.id) AS devices_count
         FROM sites s
         LEFT JOIN users u ON u.id = s.created_by
         ${where}
         ORDER BY s.created_at DESC LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, offset]
    );
    return {
        items: result.rows.map((row) => sanitizeSite(row, role)),
        pagination: buildMeta(page, limit, countResult.rows[0].total),
    };
}

/** جلب شبكة واحدة */
async function getSite(id, role = 'admin') {
    const result = await query(
        `SELECT s.*, u.full_name AS created_by_username,
                (SELECT COUNT(*)::int FROM tickets t WHERE t.site_id = s.id) AS tickets_count,
                (SELECT COUNT(*)::int FROM devices d WHERE d.site_id = s.id) AS devices_count
         FROM sites s
         LEFT JOIN users u ON u.id = s.created_by
         WHERE s.id = $1`,
        [id]
    );
    return sanitizeSite(result.rows[0], role);
}

/** إنشاء شبكة مع ربط MikroTik اختياري */
async function createSite(fields, userId) {
    const {
        name, location, notes, is_active,
        mikrotik_enabled, mikrotik_host, mikrotik_port,
        mikrotik_username, mikrotik_password, mikrotik_mode,
    } = fields;
    const mode = mikrotik_mode === 'ssh' ? 'ssh' : 'api';
    const enabled = !!mikrotik_enabled;
    const encrypted = enabled && mikrotik_password
        ? mikrotik.encryptPassword(mikrotik_password)
        : null;
    const port = Number(mikrotik_port) || (mode === 'ssh' ? 22 : 8728);

    const result = await query(
        `INSERT INTO sites (name, location, notes, is_active,
                            mikrotik_enabled, mikrotik_host, mikrotik_port,
                            mikrotik_username, mikrotik_password_encrypted, mikrotik_mode, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`,
        [
            name, location || null, notes || null, is_active === undefined ? true : !!is_active,
            enabled, enabled ? String(mikrotik_host || '').trim() || null : null,
            port, enabled ? mikrotik_username || null : null, encrypted, mode, userId,
        ]
    );
    return sanitizeSite(result.rows[0]);
}

/** تحديث شبكة — كلمة المرور تُشفَّر ولا تُخزَّن نصّاً */
async function updateSite(id, fields) {
    const allowed = ['name', 'location', 'notes', 'is_active', 'mikrotik_enabled',
        'mikrotik_host', 'mikrotik_port', 'mikrotik_username', 'mikrotik_mode'];
    const sets = [];
    const params = [];
    for (const key of allowed) {
        if (fields[key] !== undefined) {
            params.push(key === 'is_active' || key === 'mikrotik_enabled'
                ? !!fields[key]
                : fields[key] === '' ? null : fields[key]);
            sets.push(`${key} = $${params.length}`);
        }
    }
    // كلمة مرور جديدة فقط تُشفَّر؛ الحقل الفارغ يعني الإبقاء على المحفوظ، وnull يعني المسح
    if (fields.mikrotik_password !== undefined) {
        const plain = fields.mikrotik_password;
        params.push(plain ? mikrotik.encryptPassword(plain) : null);
        sets.push(`mikrotik_password_encrypted = $${params.length}`);
    }
    if (sets.length === 0) return null;

    params.push(id);
    const result = await query(
        `UPDATE sites SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${params.length} RETURNING *`,
        params
    );
    return sanitizeSite(result.rows[0]);
}

/**
 * اختبار اتصال MikroTik لشبكة — يقبل بيانات النموذج قبل الحفظ، أو site_id لاستخدام المحفوظ.
 * لا يخزّن كلمة المرور المُدخَلة أثناء الاختبار.
 */
async function testSiteConnection(input = {}) {
    let host = String(input.mikrotik_host || '').trim();
    let port = Number(input.mikrotik_port) || 0;
    let username = input.mikrotik_username;
    let mode = input.mikrotik_mode === 'ssh' ? 'ssh' : 'api';
    let encrypted = input.mikrotik_password ? mikrotik.encryptPassword(input.mikrotik_password) : null;

    if (input.site_id) {
        const saved = await query(
            `SELECT mikrotik_host, mikrotik_port, mikrotik_username,
                    mikrotik_password_encrypted, mikrotik_mode
             FROM sites WHERE id = $1`,
            [input.site_id]
        );
        const row = saved.rows[0];
        if (!row) return { notFound: true };
        host = host || row.mikrotik_host || '';
        port = port || row.mikrotik_port || 0;
        username = username || row.mikrotik_username;
        mode = input.mikrotik_mode ? mode : (row.mikrotik_mode === 'ssh' ? 'ssh' : 'api');
        encrypted = encrypted || row.mikrotik_password_encrypted;
    }

    if (!host) return { success: false, error: 'عنوان MikroTik (IP/المضيف) مطلوب' };
    if (!encrypted) return { success: false, error: 'كلمة مرور MikroTik مطلوبة' };

    const result = await mikrotik.testConnection({
        ip_address: host,
        mikrotik_api_port: port || (mode === 'ssh' ? 22 : 8728),
        mikrotik_username: username || 'monitor',
        mikrotik_password_encrypted: encrypted,
        mikrotik_mode: mode,
    });
    if (result.success && input.site_id) {
        await query('UPDATE sites SET last_sync_at = NOW() WHERE id = $1', [input.site_id]);
    }
    return result;
}

/**
 * حذف شبكة — محمي: إذا كانت الشبكة مرتبطة ببلاغات أو أجهزة يُرفض الحذف (409)
 * حتى لا تتشتت البيانات؛ المدير يعيد ربط العناصر بشبكة أخرى أولاً.
 */
async function deleteSite(id) {
    const used = await query(
        `SELECT
            (SELECT COUNT(*)::int FROM tickets t WHERE t.site_id = $1) AS tickets,
            (SELECT COUNT(*)::int FROM devices d WHERE d.site_id = $1) AS devices,
            (SELECT COUNT(*)::int FROM network_routes r WHERE r.site_id = $1) AS routes,
            (SELECT COUNT(*)::int FROM map_points m WHERE m.site_id = $1) AS map_points`,
        [id]
    );
    const { tickets, devices, routes, map_points: mapPoints } = used.rows[0];
    if (tickets > 0 || devices > 0 || routes > 0 || mapPoints > 0) {
        const err = new Error(`لا يمكن حذف الشبكة — بها ${tickets} بلاغ، ${devices} جهاز، ${routes} مسار و${mapPoints} نقطة خريطة. أعد ربط العناصر بشبكة أخرى أولاً`);
        err.statusCode = 409;
        err.code = 'SITE_IN_USE';
        throw err;
    }
    const result = await query('DELETE FROM sites WHERE id = $1 RETURNING id', [id]);
    return result.rows[0] || null;
}

module.exports = { listSites, getSite, createSite, updateSite, deleteSite, testSiteConnection };
