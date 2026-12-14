/**
 * Devices Service - طبقة الخدمة لوحدة الأجهزة
 * CRUD على جدول devices + دمج MikroTik
 */
const { query } = require('../../shared/db');
const { parsePagination, buildMeta } = require('../../shared/utils/pagination');
const mikrotik = require('./mikrotik.service');
const provisioning = require('./provisioning.service');
const { analyzeTables } = require('../../shared/db/analyze');

// FEATURE: ?all=true يتجاوز سقف الصفحات الافتراضي (100) لكن بسقف آمن ثابت،
// حتى لا تُرسل قائمة ضخمة بلا حد مع كل تحديث دوري للواجهة.
const UNLIMITED_LIMIT = 5000;

// ترتيب آمن من جهة الخادم (قائمة بيضاء فقط — لا يُمرَّر أي نص من المستخدم إلى SQL)
// IP يُرتَّب رقمياً بالأوكتتات: 10.0.0.2 قبل 10.0.0.10
const DEVICE_SORT_COLUMNS = {
    name: 'LOWER(d.name)',
    ip: `CASE WHEN d.ip_address ~ '^[0-9]{1,3}(\\.[0-9]{1,3}){3}$'
              THEN split_part(d.ip_address, '.', 1)::bigint * 4294967296
                 + split_part(d.ip_address, '.', 2)::bigint * 16777216
                 + split_part(d.ip_address, '.', 3)::bigint * 65536
                 + split_part(d.ip_address, '.', 4)::bigint
              ELSE NULL END`,
    mac: `LOWER(REPLACE(REPLACE(d.mac_address, ':', ''), '-', ''))`,
    status: 'd.status',
    last_seen: 'd.last_seen',
    // FEATURE: "المسار" — اسم المسار المُسند إلى الجهاز فعلياً (فرز أبجدي آمن)
    route: `LOWER(COALESCE(r.name, ''))`,
};

// الأعمدة المعادة موحّدة بين القائمة والتفاصيل — تشمل حالة "طفت اليوم" → الصيانة
const DEVICE_LIST_COLUMNS = `
                d.id, d.name, d.device_number, d.visible_network_number, d.customer_name, d.customer_phone,
                d.device_type, d.model, d.manufacturer, d.serial_number, d.mac_address,
                d.ip_address, d.location_lat, d.location_lng, d.location_address, d.coordinate_source, d.gps_accuracy,
                d.accessories, d.cable_length_m,
                d.installed_at, d.installed_by, installer.full_name AS installed_by_name,
                d.status, d.is_mikrotik_linked, d.mikrotik_username, d.mikrotik_api_port, d.mikrotik_mode,
                d.last_ssid, d.last_seen, d.notes, d.created_at, d.updated_at, d.created_by,
                creator.full_name AS created_by_name,
                d.approval_status, d.approval_requested_at, d.approved_by, d.approved_at, d.rejection_reason,
                d.site_id, s.name AS site_name,
                d.route_id, r.name AS route_name,
                d.branch_id, b.name AS branch_name,
                d.hostname, d.discovery_source, d.discovered_from, d.interface_name,
                d.signal_strength, d.is_auto_discovered, d.discovery_updated_at,
                d.offline_since, d.maintenance_at, d.offline_ignored_at,
                d.is_home_device, d.home_assigned_at, d.home_assigned_by,
                d.is_external_device, d.external_assigned_at, d.external_assigned_by,
                d.is_pre_provisioned, d.pre_provisioned_at, d.neighbor_matched_at, d.first_seen_at,
                d.deleted_at, d.deleted_by,
                d.in_review, d.review_moved_at,
                d.branch_id, b.name AS branch_name,
                -- FEATURE: شارة "جديد" لمدة 7 أيام من أول ظهور فعلي (المطابقة مع Neighbors أو الإنشاء)
                (COALESCE(d.neighbor_matched_at, d.created_at) >= NOW() - INTERVAL '7 days') AS is_new,
                COALESCE(d.neighbor_matched_at, d.created_at) + INTERVAL '7 days' AS new_until,
                (d.is_home_device = false AND d.maintenance_at IS NULL
                 AND (d.status = 'offline' OR d.offline_since IS NOT NULL)
                 AND d.offline_ignored_at IS NULL) AS maintenance_candidate`;
// تفاصيل الجهاز فقط (تشمل الصور) — لا تُستخدم في القائمة لتقليل حجم الاستجابة
const DEVICE_DETAIL_COLUMNS = DEVICE_LIST_COLUMNS.replace(
  `d.is_pre_provisioned, d.pre_provisioned_at, d.neighbor_matched_at, d.first_seen_at,`,
  `d.device_photo_data, d.customer_id_photo_data,
                d.is_pre_provisioned, d.pre_provisioned_at, d.neighbor_matched_at, d.first_seen_at,`
);

// توافق داخلي: أي استخدام قديم يشير لأعمدة القائمة الخفيفة
const DEVICE_SELECT_COLUMNS = DEVICE_LIST_COLUMNS;

/** جلب كل الأجهزة مع ترقيم صفحات وترشيح (الحالة/النوع/مصدر الإحداثية/فلتر الاكتشاف) وبحث نصي */
async function listDevices(queryParams = {}) {
    const status = queryParams.status;
    const device_type = queryParams.device_type;
    const coordinate_source = queryParams.coordinate_source;
    const device_filter = queryParams.device_filter;
    const search = (queryParams.search || '').trim();
    // FEATURE: ?all=true يعيد كل المطابقين بلا سقف (يتجاوز حد الترقيم الافتراضي 100)
    const isAll = queryParams.all === 'true' || queryParams.all === true;
    const paginationQuery = isAll ? { ...queryParams, page: 1, limit: UNLIMITED_LIMIT } : queryParams;
    const { page, limit, offset } = parsePagination(paginationQuery, UNLIMITED_LIMIT);

    const conditions = [];
    const params = [];

    // FEATURE: سلة المهملات — افتراضياً نخفي المحذوفات. trash=true يعرض المحذوفات فقط.
    if (queryParams.trash === 'true' || queryParams.trash === true) {
        conditions.push('d.deleted_at IS NOT NULL');
    } else {
        conditions.push('d.deleted_at IS NULL');
    }

    // FEATURE: مراجعة/قيد المراجعة — أجهزة منقولة يدوياً للمراجعة تختفي من القوائم العادية
    const wantsReview = queryParams.review === 'true' || queryParams.review === true || device_filter === 'review';
    if (wantsReview) {
        conditions.push('d.in_review = true');
    } else {
        // إخفاء أجهزة المراجعة من القوائم/الشبكات العادية إلا عند طلبها
        conditions.push('d.in_review = false');
    }

    if (status) {
        params.push(status);
        conditions.push(`d.status = $${params.length}`);
    }
    if (device_type) {
        params.push(device_type);
        conditions.push(`d.device_type = $${params.length}`);
    }
    if (coordinate_source) {
        params.push(coordinate_source);
        conditions.push(`d.coordinate_source = $${params.length}`);
    }
    // FEATURE: فلترة حسب الشبكة/الموقع (?site_id=N) — مبدّل الشبكات في الواجهة
    // الأجهزة بلا شبكة تظهر دائماً تحت أي فلتر (لا تختفي بصمت بعد إنشائها)
    if (queryParams.site_id) {
        params.push(Number(queryParams.site_id));
        conditions.push(`(d.site_id = $${params.length} OR d.site_id IS NULL)`);
    }
    // FEATURE: فلتر حالة الموافقة ('pending' | 'approved') — يستخدمه تبويب «بانتظار الموافقة»
    // إخفاء أجهزة "قيد المراجعة" من القوائم/الشبكات العادية — تظهر فقط عند طلب المراجعة صراحة
    const wantsPending = queryParams.approval_status === 'pending' || device_filter === 'pending_approval';
    if (queryParams.approval_status === 'pending' || queryParams.approval_status === 'approved') {
        params.push(queryParams.approval_status);
        conditions.push(`d.approval_status = $${params.length}`);
    } else if (!wantsPending) {
        conditions.push("d.approval_status <> 'pending'");
    }
    // FEATURE: فلترة حسب المسار (?route_id=N أو route_id=none للأجهزة غير المُصنّفة)
    // FEATURE: فلتر الفرع
    if (queryParams.branch_id !== undefined && queryParams.branch_id !== '') {
        if (queryParams.branch_id === 'none' || queryParams.branch_id === 'null') {
            conditions.push('d.branch_id IS NULL');
        } else {
            params.push(Number(queryParams.branch_id));
            conditions.push(`d.branch_id = $${params.length}`);
        }
    }

    if (queryParams.route_id) {
        if (queryParams.route_id === 'none') {
            conditions.push('d.route_id IS NULL');
        } else {
            params.push(Number(queryParams.route_id));
            conditions.push(`d.route_id = $${params.length}`);
        }
    }
    // FEATURE: فلتر عرض الأجهزة حسب حالة الاكتشاف من MikroTik
    // active         = الأجهزة الشغالة (الظاهرة في Neighbors/ARP/DHCP/WiFi من آخر مزامنة)
    // offline_24h    = المنقطعة خلال آخر 24 ساعة (آخر ظهور قبل أقل من 24 ساعة)
    // offline_gt_24h = المنقطعة أكثر من 24 ساعة (أو لم يُرصّد لها آخر ظهور)
    // maintenance_today = كل الأجهزة قيد الصيانة حتى تُغيَّر حالتها (اسم الفلتر قديم لأسباب التوافق)
    // home_devices     = الأجهزة المصنّفة منزلياً (مستثناة من الصيانة الميدانية)
    if (device_filter === 'pending_approval') {
        conditions.push(`d.approval_status = 'pending'`);
    } else if (device_filter === 'active') {
        conditions.push(`d.status = 'online'`);
    } else if (device_filter === 'offline_24h') {
        conditions.push(`d.status = 'offline' AND d.last_seen >= NOW() - INTERVAL '24 hours'`);
    } else if (device_filter === 'offline_gt_24h') {
        conditions.push(`d.status = 'offline' AND (d.last_seen IS NULL OR d.last_seen < NOW() - INTERVAL '24 hours')`);
    } else if (device_filter === 'offline_today') {
        // FEATURE: "طفت اليوم" — الوسم يبقى بعد العودة للاتصال حتى تأكيد الصيانة
        // الأجهزة المصنّفة "منزلية" مستثناة من الصيانة الميدانية فلا تظهر هنا
        conditions.push(`d.is_home_device = false AND d.offline_since IS NOT NULL AND d.offline_since >= CURRENT_DATE`);
    } else if (device_filter === 'maintenance_today') {
        // FEATURE: الصيانة تُدار بعَلم مستقل عن حالة الاتصال الحقيقية (متصل/غير متصل)
        conditions.push(`d.maintenance_at IS NOT NULL AND COALESCE(d.is_home_device, false) = false`);
    } else if (device_filter === 'home_devices') {
        // FEATURE: تبويب "الأجهزة المنزلية" — كل المصنّفة منزلياً بغض النظر عن حالتها
        conditions.push(`d.is_home_device = true`);
    } else if (device_filter === 'external_devices') {
        // FEATURE: تبويب "الأجهزة الخارجية" — كل المصنّفة خارجياً بغض النظر عن حالتها
        conditions.push(`d.is_external_device = true`);
    } else if (device_filter === 'installed_this_month') {
        // FEATURE: تبويب "المركبة هذا الشهر" — حدود الشهر الحالي وفق توقيت الخادم
        conditions.push(`d.installed_at >= date_trunc('month', CURRENT_TIMESTAMP)
                         AND d.installed_at < date_trunc('month', CURRENT_TIMESTAMP) + INTERVAL '1 month'`);
    } else if (device_filter === 'duplicates') {
        // PERFORMANCE: تجميع GROUP BY على مفاتيح مطبّعة (نفس دلالة عدّاد الداشبورد) بدل
        // 3 EXISTS مترابطة لكل صف — القديم كان ~5-15 ثانية على الإنتاج، والجديد ~10ms.
        // CTE التعريف أسفل عند بناء الاستعلامين (العدّ والقائمة معاً).
        conditions.push('d.id IN (SELECT id FROM dup_ids)');
    }
    // فلتر الأجهزة ذات الموقع فقط — تُستخدم لرسم الأجهزة على الخريطة (مزامنة تبويب الخريطة)
    if (queryParams.has_location === 'true' || queryParams.has_location === true) {
        conditions.push('d.location_lat IS NOT NULL AND d.location_lng IS NOT NULL');
    }
    // بحث نصي موحّد: الاسم، الموديل، المصنّع، الرقم التسلسلي، MAC، IP
    if (search) {
        params.push(`%${search}%`);
        const p = `$${params.length}`;
        conditions.push(`(d.name ILIKE ${p} OR d.device_number ILIKE ${p} OR d.visible_network_number ILIKE ${p}
                         OR d.customer_name ILIKE ${p} OR d.customer_phone ILIKE ${p}
                         OR d.model ILIKE ${p} OR d.manufacturer ILIKE ${p}
                         OR d.serial_number ILIKE ${p} OR d.mac_address ILIKE ${p} OR d.ip_address ILIKE ${p})`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    // PERFORMANCE: CTE كشف المكررات (يُرفق ببداية استعلامي العدّ والقائمة معاً عند فلتر duplicates فقط)
    const dupCte = device_filter === 'duplicates' ? `WITH norm AS (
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
                ) ` : '';
    // FEATURE: ترتيب تفاعلي من الخادم — يعمل مع البحث والفلاتر قبل LIMIT/OFFSET
    const sortKey = Object.prototype.hasOwnProperty.call(DEVICE_SORT_COLUMNS, queryParams.sort_by)
        ? queryParams.sort_by
        : null;
    const sortDir = queryParams.sort_dir === 'desc' ? 'DESC' : 'ASC';
    const orderBy = sortKey
        ? `${DEVICE_SORT_COLUMNS[sortKey]} ${sortDir} NULLS LAST, d.id ${sortDir}`
        : 'd.created_at DESC, d.id DESC';
    const countResult = await query(`${dupCte}SELECT COUNT(*)::int AS total FROM devices d ${where}`, params);
    const result = await query(
        `${dupCte}SELECT ${DEVICE_SELECT_COLUMNS}
         FROM devices d
         LEFT JOIN users installer ON installer.id = d.installed_by
          LEFT JOIN users creator ON creator.id = d.created_by
         LEFT JOIN sites s ON s.id = d.site_id
         LEFT JOIN network_routes r ON r.id = d.route_id
         LEFT JOIN network_branches b ON b.id = d.branch_id
         ${where}
         ORDER BY ${orderBy} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
        [...params, limit, offset]
    );
    const total = countResult.rows[0].total;
    return {
        items: result.rows,
        pagination: isAll
            ? { page: 1, limit: total, total, pages: 1, all: true }
            : buildMeta(page, limit, total),
    };
}

/** FEATURE: عدّاد خفيف للأجهزة بانتظار الموافقة — COUNT فقط بلا حمولة */
async function countPendingApproval() {
    const result = await query(`SELECT COUNT(*)::int AS count FROM devices WHERE approval_status = 'pending' AND deleted_at IS NULL`);
    return result.rows[0].count;
}

/** FEATURE: عدّاد خفيف للأجهزة المركّبة هذا الشهر — اختيارياً ضمن شبكة واحدة (COUNT فقط بلا حمولة) */
async function countInstalledThisMonth(siteId = null) {
    const params = [];
    let where = `d.deleted_at IS NULL
                 AND d.installed_at >= date_trunc('month', CURRENT_TIMESTAMP)
                 AND d.installed_at < date_trunc('month', CURRENT_TIMESTAMP) + INTERVAL '1 month'`;
    if (siteId) {
        params.push(Number(siteId));
        where += ` AND d.site_id = $${params.length}`;
    }
    const result = await query(`SELECT COUNT(*)::int AS count FROM devices d WHERE ${where}`, params);
    return result.rows[0].count;
}

/** جلب جهاز واحد بالتفاصيل الكاملة (يشمل اسم الفني المركّب) */
async function getDevice(id, opts = {}) {
    // BUGFIX: كانت تُرجع الأجهزة المحذوفة (سلة المهملات) — GET /:id و ping كانا ينجحان على جهاز محذوف
    const includeDeleted = opts && opts.includeDeleted === true;
    const result = await query(
        `SELECT ${DEVICE_DETAIL_COLUMNS}
         FROM devices d
         LEFT JOIN users installer ON installer.id = d.installed_by
          LEFT JOIN users creator ON creator.id = d.created_by
         LEFT JOIN sites s ON s.id = d.site_id
         LEFT JOIN network_routes r ON r.id = d.route_id
         LEFT JOIN network_branches b ON b.id = d.branch_id
         WHERE d.id = $1${includeDeleted ? '' : ' AND d.deleted_at IS NULL'}`,
        [id]
    );
    return result.rows[0] || null;
}

/** جلب جهاز واحد بالكامل (يشمل كلمة المرور المشفرة للاستخدام الداخلي) */
async function getDeviceRaw(id) {
    const result = await query('SELECT * FROM devices WHERE id = $1', [id]);
    return result.rows[0] || null;
}

/** FEATURE: المسار المُسند يجب أن يكون موجوداً ومنتمياً إلى شبكة الجهاز إن وُجدت شبكة */
async function resolveBranchContext(branchId, routeId, siteId) {
    if (branchId == null || branchId === '') return { branch_id: null, route_id: routeId ?? null, site_id: siteId ?? null };
    const res = await query(
        `SELECT b.id, b.route_id, r.site_id
         FROM network_branches b
         JOIN network_routes r ON r.id = b.route_id
         WHERE b.id = $1`, [Number(branchId)]
    );
    if (!res.rowCount) { const e = new Error('الفرع غير موجود'); e.statusCode = 400; throw e; }
    const row = res.rows[0];
    if (routeId != null && Number(routeId) !== Number(row.route_id)) { const e = new Error('الفرع لا يتبع هذا المسار'); e.statusCode = 400; throw e; }
    if (siteId != null && row.site_id != null && Number(siteId) !== Number(row.site_id)) { const e = new Error('الفرع لا يتبع هذه الشبكة'); e.statusCode = 400; throw e; }
    return { branch_id: row.id, route_id: row.route_id, site_id: row.site_id ?? siteId ?? null };
}

async function resolveRouteSite(routeId, siteId) {
    if (routeId == null || routeId === '') return siteId || null;
    const res = await query('SELECT id, site_id FROM network_routes WHERE id = $1', [routeId]);
    if (!res.rowCount) {
        const err = new Error('المسار المحدد غير موجود');
        err.statusCode = 400;
        throw err;
    }
    const routeSite = res.rows[0].site_id;
    if (siteId != null && routeSite != null && Number(routeSite) !== Number(siteId)) {
        const err = new Error('المسار المحدد ليس تابعاً لشبكة الجهاز — اختر مساراً من الشبكة نفسها');
        err.statusCode = 400;
        throw err;
    }
    return siteId ?? routeSite;
}

/** إنشاء جهاز جديد: مطابقة فورية مع Neighbors، أو حفظه محضّراً مسبقاً حتى أول ظهور */
async function createDevice({ name, device_number, visible_network_number, customer_name, customer_phone,
                              device_type, model, manufacturer, serial_number, mac_address,
                              ip_address, location_lat, location_lng, location_address,
                              coordinate_source, gps_accuracy, accessories, cable_length_m, installed_at, installed_by, status,
                              site_id, route_id, is_external_device, is_home_device, is_mikrotik_linked,
                              mikrotik_username, mikrotik_api_port, mikrotik_mode,
                              mikrotik_password, notes, device_photo_data, customer_id_photo_data,
                              created_by, created_by_role }) {
    const effectiveSite = await resolveRouteSite(route_id ?? null, site_id ?? null);
    // FEATURE: أجهزة الفني تظهر فوراً بشارة انتظار، ولا تُفعّل من Neighbors قبل موافقة المدير/الدعم
    const isPendingApproval = created_by_role === 'technician';
    const encrypted = is_mikrotik_linked && mikrotik_password
        ? mikrotik.encryptPassword(mikrotik_password)
        : null;
    const finalName = String(name || device_number || 'جهاز').trim();
    const finalMac = provisioning.normalizeMac(mac_address);
    // FEATURE: قالب الجهاز الخارجي بلا عميل — تُصفَّر بيانات العميل وهويته مهما أُرسلت
    const isExternal = is_external_device === true;
    const effectiveCustomerName = isExternal ? null : customer_name;
    const effectiveCustomerPhone = isExternal ? null : customer_phone;
    const effectiveCustomerIdPhoto = isExternal ? null : customer_id_photo_data;
    const initialStatus = status || 'offline';
    const finalInstalledAt = installed_at || new Date().toISOString();

    const technician = {
        name: finalName, device_number, visible_network_number, customer_name: effectiveCustomerName, customer_phone: effectiveCustomerPhone,
        model, manufacturer, serial_number, mac_address: finalMac, ip_address,
        location_lat, location_lng, location_address, coordinate_source, gps_accuracy,
        accessories, cable_length_m,
        installed_at: finalInstalledAt, installed_by, status: initialStatus,
        site_id: effectiveSite, route_id, is_external_device, is_home_device,
        notes, device_photo_data, customer_id_photo_data: effectiveCustomerIdPhoto, created_by,
    };

    // المطابقة من لقطة Neighbors المحفوظة — لا اتصال إضافي بالراوتر عند الإضافة
    const neighbor = isPendingApproval ? null : await provisioning.findNeighborSnapshot({
        name: finalName, device_number, visible_network_number, mac_address: finalMac, ip_address,
    }).catch(() => null);

    // إن كان Neighbor مرتبطاً بجهاز موجود فندمج بيانات الفني فيه بدل إنشاء نسخة مكررة
    if (neighbor) {
        const existing = await provisioning.findDeviceForNeighbor(neighbor).catch(() => null);
        if (existing) {
            const merged = await provisioning.mergeDeviceWithNeighbor(existing.id, technician, neighbor);
            const result = sanitize(merged);
            result.neighbor_matched_now = true;
            result.merged_existing_device = true;
            return result;
        }
    }

    const result = await query(
        `INSERT INTO devices (name, device_number, visible_network_number, customer_name, customer_phone,
                              device_type, model, manufacturer, serial_number, mac_address,
                              ip_address, location_lat, location_lng, location_address,
                              coordinate_source, gps_accuracy, installed_at, installed_by, status,
                              site_id, route_id, is_external_device, is_home_device, is_mikrotik_linked,
                              mikrotik_username, mikrotik_api_port, mikrotik_mode,
                              mikrotik_password_encrypted, notes, device_photo_data, customer_id_photo_data,
                              created_by, offline_since,
                              is_pre_provisioned, pre_provisioned_at, neighbor_matched_at,
                               approval_status, approval_requested_at, first_seen_at, accessories, cable_length_m)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,NOW(),$39,$40) RETURNING *`,
        [finalName, device_number || null, visible_network_number || null, effectiveCustomerName || null,
         effectiveCustomerPhone || null, device_type || 'router', model || null, manufacturer || null,
         serial_number || null, finalMac, ip_address || null, location_lat ?? null, location_lng ?? null,
         location_address || null,
         coordinate_source || (gps_accuracy != null && location_lat != null ? 'gps' : 'manual'),
         gps_accuracy ?? null, finalInstalledAt, installed_by || null, initialStatus,
         effectiveSite, route_id ?? null, is_external_device === true ? true : null, is_home_device === true,
         !!is_mikrotik_linked, mikrotik_username || 'monitor', mikrotik_api_port || 8728,
         mikrotik_mode === 'ssh' ? 'ssh' : 'api', encrypted, notes || null,
         device_photo_data || null, effectiveCustomerIdPhoto || null,
         created_by || null,
         initialStatus === 'offline' ? new Date().toISOString() : null,
         !neighbor, neighbor ? null : new Date().toISOString(), neighbor ? new Date().toISOString() : null,
         isPendingApproval ? 'pending' : 'approved', isPendingApproval ? new Date().toISOString() : null,
         accessories ? String(accessories).trim() || null : null,
         cable_length_m == null || cable_length_m === '' ? null : Number(cable_length_m)]
    );

    let device = sanitize(result.rows[0]);
    if (neighbor) {
        const merged = await provisioning.mergeDeviceWithNeighbor(device.id, technician, neighbor);
        device = sanitize(merged);
        device.neighbor_matched_now = true;
    }
    return device;
}

/** تحديث جهاز موجود */
async function updateDevice(id, fields) {
    const allowed = ['name', 'device_number', 'visible_network_number', 'customer_name', 'customer_phone',
                     'device_type', 'model', 'manufacturer', 'serial_number', 'mac_address',
                     'ip_address', 'location_lat', 'location_lng', 'location_address',
                     'coordinate_source', 'gps_accuracy',
                     'installed_at', 'installed_by', 'status',
                     'accessories', 'cable_length_m',
                     'is_mikrotik_linked', 'mikrotik_username', 'mikrotik_api_port', 'mikrotik_mode', 'notes', 'site_id', 'route_id', 'branch_id', 'is_external_device', 'is_home_device',
                     'device_photo_data', 'customer_id_photo_data'];
    // FEATURE: تغيير الشبكة/المسار معاً — نتحقق من التوافق ونحدّث الشبكة تلقائياً إن أُسند مسار جديد
    if (fields.route_id !== undefined || fields.site_id !== undefined || fields.branch_id !== undefined) {
        const current = await query('SELECT site_id, route_id, branch_id FROM devices WHERE id = $1', [id]);
        if (!current.rowCount) return null;
        const cur = current.rows[0];
        // إسناد جهاز إلى مسار آخر ينقله تلقائياً إلى شبكة ذلك المسار ما لم تُحدَّد شبكة صراحةً
        // BUGFIX: كان const ثم يُعاد فرضه (no-const-assign) — الآن let
        let nextSite = fields.site_id !== undefined
            ? (fields.site_id || null)
            : (fields.route_id !== undefined && fields.route_id != null ? null : cur.site_id);
        let nextRoute = fields.route_id !== undefined ? (fields.route_id || null) : cur.route_id;
        let nextBranch = fields.branch_id !== undefined ? (fields.branch_id || null) : cur.branch_id;
        // إذا غيّر المسار ولم يحدد فرعاً، امسح الفرع القديم لأنه قد لا يتبع المسار الجديد
        if (fields.route_id !== undefined && fields.branch_id === undefined) {
            nextBranch = null;
        }
        if (nextBranch) {
            const ctx = await resolveBranchContext(nextBranch, nextRoute, nextSite);
            nextBranch = ctx.branch_id; nextRoute = ctx.route_id; nextSite = ctx.site_id;
        } else {
            nextSite = await resolveRouteSite(nextRoute, nextSite);
        }
        fields = { ...fields, site_id: nextSite, route_id: nextRoute, branch_id: nextBranch };
    }
    // وضع الاتصال يُطبّع: فقط 'api' أو 'ssh' — أي قيمة أخرى تعود api
    if (fields.mikrotik_mode !== undefined) {
        fields.mikrotik_mode = fields.mikrotik_mode === 'ssh' ? 'ssh' : 'api';
    }
    // FEATURE: توابع الجهاز وطول السلك — فراغ يعني يُصفّر الحقل صراحة عند التعديل
    if (fields.accessories !== undefined) {
        fields.accessories = fields.accessories ? String(fields.accessories).trim() || null : null;
    }
    if (fields.cable_length_m !== undefined) {
        fields.cable_length_m = fields.cable_length_m == null || fields.cable_length_m === '' ? null : Number(fields.cable_length_m);
    }
    // أُزيل تصنيف «داخلي»: false يُحوّل إلى «بدون تحديد»، وtrue وحده يعني خارجي
    if (fields.is_external_device !== undefined) {
        fields = { ...fields, is_external_device: fields.is_external_device === true ? true : null };
    }
    // FEATURE: تعيين الجهاز خارجياً يُصفّر بيانات العميل وهويته حتماً (تحويل منزلي ← خارجي)
    if (fields.is_external_device === true) {
        fields = { ...fields, customer_name: null, customer_phone: null, customer_id_photo_data: null };
    }
        // حماية الأداء/البيانات: لا تمسح صور الجهاز ضمنياً عندما تأتي فارغة من نموذج تعديل مبني على قائمة خفيفة.
    // يسمح بالتحديث فقط عندما تصل قيمة Data URL فعلية (أو null لمسح صريح من واجهة تفاصيل محمّلة بالكامل).
    const photoKeys = ['device_photo_data', 'customer_id_photo_data'];
    for (const k of photoKeys) {
        if (fields[k] === undefined) continue;
        const v = fields[k];
        const isDataImage = typeof v === 'string' && v.startsWith('data:image/');
        const isExplicitClear = v === null; // مسح صريح فقط
        if (!isDataImage && !isExplicitClear) {
            delete fields[k]; // تجاهل ''/قيم فارغة لتجنب مسح الصور بدون قصد
        }
    }

const sets = [];
    const params = [];
    for (const key of allowed) {
        if (fields[key] !== undefined) {
            params.push(key === 'mac_address' && fields[key]
                ? (provisioning.normalizeMac(fields[key]) || String(fields[key]).toUpperCase())
                : fields[key]);
            sets.push(`${key} = $${params.length}`);
        }
    }
    // إزالة التصنيف الخارجي تُطهّر طوابع التعيين أيضاً
    if (fields.is_external_device === null) {
        sets.push('external_assigned_at = NULL', 'external_assigned_by = NULL');
    }
    // كلمة المرور تُعالج بشكل خاص (تشفير)
    if (fields.mikrotik_password) {
        params.push(mikrotik.encryptPassword(fields.mikrotik_password));
        sets.push(`mikrotik_password_encrypted = $${params.length}`);
    }
    // FEATURE: أول انقطاع يدوي اليوم يُوسم؛ الوسم يبقى بعد العودة حتى تأكيد/تجاهل الصيانة
    // أي انقطاع جديد (من online إلى offline) يُلغي التجاهل السابق ويعيد الأزرار
    if (fields.status === 'offline') {
        sets.push(`offline_since = CASE WHEN status = 'online'
            THEN CASE WHEN offline_since IS NOT NULL AND offline_since >= CURRENT_DATE THEN offline_since ELSE NOW() END
            ELSE offline_since END`);
        sets.push(`offline_ignored_at = CASE WHEN status = 'online' THEN NULL ELSE offline_ignored_at END`);
    }
    if (sets.length === 0) return null;

    params.push(id);
    const result = await query(
        `UPDATE devices SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${params.length} RETURNING *`,
        params
    );
    return result.rows[0] ? sanitize(result.rows[0]) : null;
}

/** FEATURE: نقل جماعي لمجموعة أجهزة إلى مسار (أو إزالة الإسناد بـ route_id = null) */
async function bulkAssignRoute(deviceIds, routeId) {
    const ids = [...new Set((deviceIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (!ids.length) return { updated: 0 };
    let siteId = null;
    if (routeId != null && routeId !== '') {
        const res = await query('SELECT id, site_id FROM network_routes WHERE id = $1', [routeId]);
        if (!res.rowCount) {
            const err = new Error('المسار المحدد غير موجود');
            err.statusCode = 400;
            throw err;
        }
        siteId = res.rows[0].site_id;
    }
    const res = await query(
        `UPDATE devices
            SET route_id = $1, site_id = COALESCE($2, site_id), updated_at = NOW()
          WHERE id = ANY($3::int[])
          RETURNING id`,
        [routeId == null || routeId === '' ? null : routeId, siteId, ids]
    );
    if (res.rowCount) await analyzeTables(['devices']);
    return { updated: res.rowCount };
}

/** FEATURE: نقل جماعي للأجهزة إلى شبكة (وفك ربط المسار إذا كان تابعاً لشبكة مختلفة) */
async function bulkAssignBranch(deviceIds, branchId) {
    const ids = [...new Set((deviceIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (!ids.length) return { updated: 0 };
    let routeId = null; let siteId = null; let bId = null;
    if (branchId != null && branchId !== '') {
        const ctx = await resolveBranchContext(branchId, null, null);
        bId = ctx.branch_id; routeId = ctx.route_id; siteId = ctx.site_id;
    }
    const res = await query(
        `UPDATE devices
            SET branch_id = $1, route_id = COALESCE($2, route_id), site_id = COALESCE($3, site_id), updated_at = NOW()
          WHERE id = ANY($4::int[]) AND deleted_at IS NULL
          RETURNING id`,
        [bId, routeId, siteId, ids]
    );
    if (res.rowCount) await analyzeTables(['devices']);
    return { updated: res.rowCount };
}

async function bulkAssignSite(deviceIds, siteId) {
    const ids = [...new Set((deviceIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (!ids.length) return { updated: 0 };

    let normalizedSiteId = null;
    if (siteId != null && siteId !== '') {
        const sRes = await query('SELECT id FROM sites WHERE id = $1', [Number(siteId)]);
        if (!sRes.rowCount) {
            const err = new Error('الشبكة المحددة غير موجودة');
            err.statusCode = 400;
            throw err;
        }
        normalizedSiteId = sRes.rows[0].id;
    }

    const res = await query(
        `UPDATE devices d
            SET site_id = $1,
                route_id = CASE
                    WHEN $1::int IS NULL THEN (
                        SELECT CASE WHEN r.site_id IS NULL THEN d.route_id ELSE NULL END
                        FROM network_routes r WHERE r.id = d.route_id
                    )
                    WHEN d.route_id IS NULL THEN NULL
                    WHEN EXISTS (SELECT 1 FROM network_routes r WHERE r.id = d.route_id AND r.site_id = $1::int) THEN d.route_id
                    ELSE NULL
                END,
                updated_at = NOW()
          WHERE d.id = ANY($2::int[])
          RETURNING d.id`,
        [normalizedSiteId, ids]
    );
    if (res.rowCount) await analyzeTables(['devices']);
    return { updated: res.rowCount, site_id: normalizedSiteId };
}

/** FEATURE: تعيين تصنيف "منزلي" جماعي — مستثنى من الصيانة الميدانية (admin) */
async function bulkSetHome(deviceIds, isHome, assignedBy = null) {
    const ids = [...new Set((deviceIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (!ids.length) return { updated: 0 };
    if (isHome !== true && isHome !== false) {
        const err = new Error('قيمة تعيين المنزلي غير صالحة — يجب أن تكون true أو false');
        err.statusCode = 400;
        throw err;
    }
    const res = await query(
        `UPDATE devices
            SET is_home_device = $2,
                is_external_device = CASE WHEN $2 THEN false ELSE NULL END,
                home_assigned_at = CASE WHEN $2 THEN NOW() ELSE NULL END,
                home_assigned_by = CASE WHEN $2 THEN $3::integer ELSE NULL END,
                updated_at = NOW()
          WHERE id = ANY($1::int[])
          RETURNING id`,
        [ids, isHome, assignedBy == null ? null : Number(assignedBy)]
    );
    if (res.rowCount) await analyzeTables(['devices']);
    return { updated: res.rowCount };
}

/** FEATURE: تعيين تصنيف "خارجي" جماعي — admin */
async function bulkSetExternal(deviceIds, isExternal, assignedBy = null) {
    const ids = [...new Set((deviceIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (!ids.length) return { updated: 0 };
    if (isExternal !== true && isExternal !== false) {
        const err = new Error('قيمة تعيين الخارجي غير صالحة — يجب أن تكون true أو false');
        err.statusCode = 400;
        throw err;
    }
    const res = await query(
        `UPDATE devices
            SET is_home_device = CASE WHEN $2 THEN false ELSE NULL END,
                is_external_device = CASE WHEN $2 THEN true ELSE NULL END,
                external_assigned_at = CASE WHEN $2 THEN NOW() ELSE NULL END,
                external_assigned_by = CASE WHEN $2 THEN $3::integer ELSE NULL END,
                updated_at = NOW()
          WHERE id = ANY($1::int[])
          RETURNING id`,
        [ids, isExternal, assignedBy == null ? null : Number(assignedBy)]
    );
    if (res.rowCount) await analyzeTables(['devices']);
    return { updated: res.rowCount };
}

/** FEATURE: حذف جماعي للأجهزة (admin) */
async function bulkDelete(deviceIds, opts = {}) {
    const ids = [...new Set((Array.isArray(deviceIds) ? deviceIds : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (!ids.length) return { deleted: 0 };
    let deleted = 0;
    for (const id of ids) {
        const removed = await deleteDevice(id, opts);
        if (removed) deleted += 1;
    }
    if (deleted > 0) await analyzeTables(['devices']);
    return { deleted };
}

/** FEATURE: دمج جهازين (source يدمج بياناته في target) — admin فقط */
async function bulkMerge(deviceIds) {
    const ids = [...new Set((deviceIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (ids.length < 2) {
        const err = new Error('يجب تحديد جهازين للدمج');
        err.statusCode = 400;
        throw err;
    }
    const sourceId = Number(ids[0]);
    const targetId = Number(ids[1]);
    if (sourceId === targetId) {
        const err = new Error('لا يمكن دمج جهاز بنفسه');
        err.statusCode = 400;
        throw err;
    }
    const source = (await query('SELECT * FROM devices WHERE id = $1', [sourceId])).rows[0];
    const target = (await query('SELECT id, approval_status FROM devices WHERE id = $1', [targetId])).rows[0];
    if (!source || !target) {
        const err = new Error('حدد جهازين صحيحين للدمج');
        err.statusCode = 400;
        throw err;
    }
    if (target.approval_status === 'pending') {
        const err = new Error('لا يمكن دمج جهاز مع جهاز موكل به مراجعة');
        err.statusCode = 409;
        throw err;
    }
    const entry = await provisioning.findNeighborSnapshot(source).catch(() => null);
    const merged = await provisioning.mergeDeviceWithNeighbor(targetId, source, entry);
    if (!merged) {
        const err = new Error('تعذرت عملية الدمج');
        err.statusCode = 500;
        throw err;
    }
    // نقل المراجع ثم حذف المصدر لتجنب التكرار
    await query('UPDATE map_points SET device_id = $1 WHERE device_id = $2', [targetId, sourceId]);
    // ملاحظة: لا ربط جهازي في مخطط التذاكر (لا عمود device_id) — إعادة إسناد التذاكر عند الدمج غير ممكنة ولا لازمة
    await permanentDeleteDevice(sourceId); // merge: remove source permanently after moving relations
    // devices/map_points حُلّلت داخل permanentDeleteDevice — تبقى tickets التي نُقلت أعلاه
    await analyzeTables(['tickets']);
    return { merged: true, source_id: sourceId, target_id: targetId };
}

async function reviewApproval(id, action, reviewerId = null) {
    const current = await query('SELECT * FROM devices WHERE id = $1', [id]);
    if (!current.rowCount) return { notFound: true };
    const device = current.rows[0];
    if (device.approval_status !== 'pending') return { notPending: true, device: sanitize(device) };

    if (action === 'approve') {
        const res = await query(
            `UPDATE devices
                SET approval_status = 'approved', approved_by = $2, approved_at = NOW(),
                    rejection_reason = NULL, updated_at = NOW()
              WHERE id = $1 AND approval_status = 'pending' RETURNING *`,
            [id, reviewerId == null ? null : Number(reviewerId)]
        );
        return { device: sanitize(res.rows[0]) };
    }

    // الرفض يحذف الجهاز المعلّق — نُنظّف أولاً السجلات المرتبطة به حتى لا يمنع المفتاح الخارجي الحذف
    await query('DELETE FROM map_points WHERE device_id = $1', [id]);
    const removed = await deleteDevice(id);
    return { deleted: removed };
}

/** حذف جهاز */
async function deleteDevice(id, opts = {}) {
    const actor = opts && opts.actor ? opts.actor : null;
    const existing = await getDevice(id, { includeDeleted: false });
    if (!existing) return null;
    // Soft delete (سلة المهملات) + فك ارتباط الارتكاز
    await query('UPDATE network_routes SET anchor_device_id = NULL WHERE anchor_device_id = $1', [id]);
    const result = await query(
        'UPDATE devices SET deleted_at = NOW(), deleted_by = $2, updated_at = NOW() WHERE id = $1 AND deleted_at IS NULL RETURNING id',
        [id, actor?.id || null]
    );
    return result.rows[0] || null;
}

async function restoreDevice(id) {
    const result = await query(
        'UPDATE devices SET deleted_at = NULL, deleted_by = NULL, updated_at = NOW() WHERE id = $1 AND deleted_at IS NOT NULL RETURNING id',
        [id]
    );
    return result.rows[0] || null;
}

async function permanentDeleteDevice(id) {
    const rowRes = await query('SELECT id FROM devices WHERE id = $1', [id]);
    const row = rowRes.rows[0];
    if (!row) return null;
    await query('UPDATE network_routes SET anchor_device_id = NULL WHERE anchor_device_id = $1', [id]);
    await query('DELETE FROM map_points WHERE device_id = $1', [id]);
    const removed = await query('DELETE FROM devices WHERE id = $1 RETURNING id', [id]);
    if (removed.rows[0]) await analyzeTables(['devices', 'map_points']);
    return removed.rows[0] || null;
}

/** تحديث حالة الجهاز وآخر ظهور (يُستخدم بعد فحص MikroTik) */
async function markSeen(id, { ssid, status } = {}) {
    const result = await query(
        `UPDATE devices
         SET last_seen = NOW(),
             last_ssid = COALESCE($2, last_ssid),
             status = COALESCE($3, status),
             offline_since = CASE WHEN $3 = 'offline' AND status = 'online'
                 THEN CASE WHEN offline_since IS NOT NULL AND offline_since >= CURRENT_DATE THEN offline_since ELSE NOW() END
                 ELSE offline_since END,
             updated_at = NOW()
         WHERE id = $1
         RETURNING id, last_ssid, status, last_seen, offline_since, maintenance_at`,
        [id, ssid || null, status || null]
    );
    return result.rows[0] || null;
}

/** تأكيد الصيانة لأي جهاز غير متصل أو انقطع اليوم (عاد للاتصال أو لا) — admin فقط على مستوى المسار */
async function confirmMaintenance(id) {
    const existing = await query(
        'SELECT id, status, offline_since, maintenance_at, is_home_device, offline_ignored_at FROM devices WHERE id = $1',
        [id]
    );
    const row = existing.rows[0];
    if (!row) return { notFound: true };
    if (row.maintenance_at) return { alreadyConfirmed: true, device: sanitize(row) };
    if (row.is_home_device) return { notCandidate: true, device: sanitize(row) };
    // أي جهاز غير متصل الآن مقبول، لكن المتجاهَل يُرفض حتى انقطاع جديد
    if ((row.status !== 'offline' && !row.offline_since) || row.offline_ignored_at) {
        return { notCandidate: true, device: sanitize(row) };
    }

    const result = await query(
        `UPDATE devices
         SET maintenance_at = NOW(), offline_since = NULL, updated_at = NOW()
         WHERE id = $1 RETURNING *`,
        [id]
    );
    return { device: sanitize(result.rows[0]) };
}

/**
 * FEATURE: تجاهل مرشح الصيانة — يُخفي أزرار تأكيد الصيانة/التعيين المنزلي دون تغيير
 * حالة الاتصال أو إنشاء صيانة. يعود الزر عند انقطاع جديد فقط.
 */
async function ignoreMaintenance(id) {
    const existing = await query(
        'SELECT id, status, offline_since, maintenance_at, is_home_device, offline_ignored_at FROM devices WHERE id = $1',
        [id]
    );
    const row = existing.rows[0];
    if (!row) return { notFound: true };
    if (row.maintenance_at || row.is_home_device) return { notCandidate: true, device: sanitize(row) };
    if (row.offline_ignored_at) return { unchanged: true, device: sanitize(row) };
    if (row.status !== 'offline' && !row.offline_since) return { notCandidate: true, device: sanitize(row) };

    // يخفي أزرار الصيانة فقط — لا يلمس الحالة ولا offline_since ولا maintenance_at
    const result = await query(
        `UPDATE devices
         SET offline_ignored_at = NOW(), updated_at = NOW()
         WHERE id = $1 RETURNING *`,
        [id]
    );
    return { device: sanitize(result.rows[0]) };
}

/**
 * FEATURE: تعيين/إلغاء تصنيف "جهاز منزلي" (مستثنى من الصيانة الميدانية).
 * الجهاز يبقى في قائمة الأجهزة، لكنه يخرج من مرشح "طفت اليوم"/المرشحين للصيانة.
 */
async function setHomeStatus(id, isHome, assignedBy = null) {
    const existing = await query('SELECT id, is_home_device FROM devices WHERE id = $1', [id]);
    const row = existing.rows[0];
    if (!row) return { notFound: true };
    if (row.is_home_device === isHome) return { unchanged: true, device: sanitize(row) };

    const result = await query(
        `UPDATE devices
         SET is_home_device = $2,
             home_assigned_at = CASE WHEN $2 THEN NOW() ELSE NULL END,
             home_assigned_by = CASE WHEN $2 THEN $3::integer ELSE NULL END,
             updated_at = NOW()
         WHERE id = $1 RETURNING *`,
        [id, isHome, assignedBy == null ? null : Number(assignedBy)]
    );
    return { device: sanitize(result.rows[0]) };
}

/**
 * FEATURE: تعيين/إزالة تصنيف "جهاز خارجي" فقط — لا يوجد تصنيف "داخلي"؛
 * إلغاء الخارجي يعيد الجهاز إلى «بدون تحديد».
 */
async function setExternalStatus(id, isExternal, assignedBy = null) {
    const next = isExternal === true;
    const existing = await query('SELECT id, is_external_device FROM devices WHERE id = $1', [id]);
    const row = existing.rows[0];
    if (!row) return { notFound: true };
    if (row.is_external_device === next) return { unchanged: true, device: sanitize(row) };

    const result = await query(
        `UPDATE devices
         SET is_external_device = CASE WHEN $2 THEN true ELSE NULL END,
             external_assigned_at = CASE WHEN $2 THEN NOW() ELSE NULL END,
             external_assigned_by = CASE WHEN $2 THEN $3::integer ELSE NULL END,
             customer_name = CASE WHEN $2 THEN NULL ELSE customer_name END,
             customer_phone = CASE WHEN $2 THEN NULL ELSE customer_phone END,
             customer_id_photo_data = CASE WHEN $2 THEN NULL ELSE customer_id_photo_data END,
             is_home_device = CASE WHEN $2 THEN false ELSE is_home_device END,
             updated_at = NOW()
         WHERE id = $1 RETURNING *`,
        [id, next, assignedBy == null ? null : Number(assignedBy)]
    );
    return { device: sanitize(result.rows[0]) };
}

/** FEATURE: إتمام الصيانة — إعادة الجهاز إلى الحالة النشطة فعلياً بعد الإصلاح */
async function resumeFromMaintenance(id) {
    const existing = await query('SELECT id, maintenance_at FROM devices WHERE id = $1', [id]);
    const row = existing.rows[0];
    if (!row) return { notFound: true };
    if (!row.maintenance_at) return { notMaintenance: true, device: sanitize(row) };

    const result = await query(
        `UPDATE devices
         SET maintenance_at = NULL,
             status = 'online',
             offline_since = NULL,
             offline_ignored_at = NULL,
             last_seen = NOW(),
             updated_at = NOW()
         WHERE id = $1 RETURNING *`,
        [id]
    );
    return { device: sanitize(result.rows[0]) };
}

/** إخفاء الحقول الحساسة قبل إرجاع الجهاز للعميل */
function sanitize(row) {
    if (!row) return row;
    // eslint-disable-next-line no-unused-vars
    const { mikrotik_password_encrypted, ...safe } = row;
    return safe;
}

/** اختبار اتصال MikroTik لجهاز مخزن */

async function setDeviceReview(id, inReview = true) {
    const existing = await getDevice(id, { includeDeleted: false });
    if (!existing) return null;
    const result = await query(
        'UPDATE devices SET in_review = $2, review_moved_at = CASE WHEN $2 THEN NOW() ELSE NULL END, updated_at = NOW() WHERE id = $1 AND deleted_at IS NULL RETURNING id, in_review, review_moved_at',
        [id, !!inReview]
    );
    return result.rows[0] || null;
}

/**
 * FEATURE: نقل جماعي للمراجعة/إخراج منها بتحديث واحد ذرّي —
 * بديل إطلاق طلب لكل جهاز من الواجهة (فشل واحد كان يُفشل العملية كلها رغم نجاح الباقي)
 */
async function bulkSetReview(deviceIds, inReview = true) {
    const ids = [...new Set((deviceIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (!ids.length) return { updated: 0, in_review: !!inReview };
    const result = await query(
        'UPDATE devices SET in_review = $2, review_moved_at = CASE WHEN $2 THEN NOW() ELSE NULL END, updated_at = NOW() WHERE id = ANY($1) AND deleted_at IS NULL',
        [ids, !!inReview]
    );
    return { updated: result.rowCount, in_review: !!inReview };
}

/** إسناد جهاز قيد المراجعة (شبكة/مسار/فرع) وإخراجه من المراجعة في خطوة واحدة */
async function assignDeviceFromReview(id, assignment = {}) {
    const existing = await getDevice(id, { includeDeleted: false });
    if (!existing) return null;
    const ctx = await resolveBranchContext(assignment.branch_id ?? null, assignment.route_id ?? null, assignment.site_id ?? null);
    const siteId = await resolveRouteSite(ctx.route_id, ctx.site_id);
    const result = await query(
        `UPDATE devices
         SET site_id = $2, route_id = $3, branch_id = $4,
             in_review = false, review_moved_at = NULL, updated_at = NOW()
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING id, site_id, route_id, branch_id, in_review`,
        [id, siteId ?? null, ctx.route_id ?? null, ctx.branch_id ?? null]
    );
    return result.rows[0] || null;
}

async function testDeviceConnection(id) {
    const device = await getDeviceRaw(id);
    if (!device) return { notFound: true };
    const result = await mikrotik.testConnection(device);
    if (result.success) {
        await markSeen(id, { ssid: result.ssid, status: 'online' });
    } else {
        await markSeen(id, { status: 'offline' });
    }
    return { device: sanitize(device), ...result };
}

/** قراءة موارد حية من جهاز MikroTik */
async function getDeviceResources(id) {
    const device = await getDeviceRaw(id);
    if (!device) return { notFound: true };
    const resources = await mikrotik.getResources(device);
    const ssid = await mikrotik.getSSID(device);
    if (resources || ssid) {
        await markSeen(id, { ssid, status: 'online' });
    }
    return { device: sanitize(device), resources, ssid };
}

module.exports = {
    listDevices,
    countPendingApproval,
    countInstalledThisMonth,
    getDevice,
    getDeviceRaw,
    createDevice,
    updateDevice,
    bulkAssignRoute,
    bulkAssignBranch,
    bulkAssignSite,
    bulkSetHome,
    bulkSetExternal,
    bulkDelete,
    bulkMerge,
    deleteDevice,
    restoreDevice,
    permanentDeleteDevice,
    setDeviceReview,
    bulkSetReview,
    assignDeviceFromReview,
    reviewApproval,
    markSeen,
    confirmMaintenance,
    ignoreMaintenance,
    setHomeStatus,
    setExternalStatus,
    resumeFromMaintenance,
    testDeviceConnection,
    getDeviceResources,
    sanitize,
};
