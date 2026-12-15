/**
 * Discovery Service — جلب الأجهزة تلقائياً من أجهزة MikroTik المرتبطة
 * -------------------------------------------------------------------
 * كيف تصل بيانات الأجهزة من الميكروتك إلى داخل التطبيق:
 *  1) يجلب من قاعدة البيانات كل راوتر مرتبط بـ MikroTik (له IP + مستخدم + كلمة مرور محفوظة)
 *  2) يتصل به عبر RouterOS API (منفذ 8728 — نفس بيانات Winbox) ويقرأ:
 *     - /ip neighbor → ما يظهر في تبويب Neighbors في Winbox — المصدر الوحيد
 *     قرار صريح بطلب صاحب النظام: لا الأكتيف (registration-table)، لا قوة الإشارة،
 *     لا ARP، لا DHCP — لا شيء يتدخل في هذا الموضوع غير النيبرز
 *  3) يحفظ النتائج حسب عنوان MAC في جدول devices
 *     (جديد → يضاف تلقائياً | موجود → يُحدَّث ويصبح online مع last_seen = الآن)
 *  4) الأجهزة التي كانت ظاهرة سابقاً ولم تعد تظهر في النيبرز → status = offline
 *     مع الاحتفاظ بـ last_seen حتى تعمل فلاتر "المنقطعة خلال 24 ساعة"
 *     و"المنقطعة أكثر من 24 ساعة" في تبويب الأجهزة
 *
 * المزامنة تعمل بطريقتين:
 *  - يدوياً: زر "جلب أجهزة MikroTik" في تبويب الأجهزة (POST /api/devices/discovery/sync)
 *  - تلقائياً: مجدول داخلي بالفترة المختارة (يُضبط من PUT /api/devices/discovery/settings)
 *
 * الفترات المسموحة: off | 5s | 10s | 15s | 30s | 1m | 3m | 5m | 10m | 30m | 1h
 * القيمة الافتراضية: 5s (كل 5 ثوانٍ — لمواكبة تبويب Neighbors).
 * تُحفظ في app_settings فتبقى بعد إعادة تشغيل الخادم.
 * قفل المزامنة يمنع بدء دورة جديدة قبل انتهاء الدورة الحالية (مهم مع الفترات القصيرة).
 */
const { query, pool } = require('../../shared/db');
const mikrotik = require('./mikrotik.service');
const { emitToRoles } = require('../../shared/realtime');
const { evaluateAll: evaluateAllRoutes } = require('../network-routes/network-routes.service');
const provisioning = require('./provisioning.service');
const logger = require('../../shared/utils/logger');
const crypto = require('crypto');

const SETTINGS_KEY = 'discovery_auto_interval_minutes';
const MAX_NAME_LEN = 100;

// الخيارات المعروضة في الواجهة — المفاتيح هي القيم المخزنة/المُرسلة
const INTERVAL_OPTIONS = [
    { value: 'off', label: 'متوقف (يدوي فقط)', minutes: 0, seconds: 0, ms: 0 },
    { value: '5s', label: 'كل 5 ثوانٍ', minutes: 0, seconds: 5, ms: 5000 },
    { value: '10s', label: 'كل 10 ثوانٍ', minutes: 0, seconds: 10, ms: 10000 },
    { value: '15s', label: 'كل 15 ثانية', minutes: 0, seconds: 15, ms: 15000 },
    { value: '30s', label: 'كل 30 ثانية', minutes: 0, seconds: 30, ms: 30000 },
    { value: '1m', label: 'كل دقيقة', minutes: 1, seconds: 60, ms: 60000 },
    { value: '3m', label: 'كل 3 دقائق', minutes: 3, seconds: 180, ms: 180000 },
    { value: '5m', label: 'كل 5 دقائق', minutes: 5, seconds: 300, ms: 300000 },
    { value: '10m', label: 'كل 10 دقائق', minutes: 10, seconds: 600, ms: 600000 },
    { value: '30m', label: 'كل نصف ساعة', minutes: 30, seconds: 1800, ms: 1800000 },
    { value: '1h', label: 'كل ساعة', minutes: 60, seconds: 3600, ms: 3600000 },
];
// BUGFIX: الافتراضي كان 5m بينما الاختبارات وmigrate.js وقيمة prod المحفوظة كلها تقول 5s
const DEFAULT_INTERVAL = '5s';

let syncTimer = null;
let syncBusy = false;
let syncRunning = false;
// قفل قصير حول «تطبيق» نتائج المزامنة على القاعدة فقط (المعاملة) — يفصل مرحلة جلب الشبكة الطويلة
// في السحب عن تطبيق الدفع، فلا تُرفض دفعات الراوترات لمجرد أن دورة سحب تجلب من راوترات بطيئة.
let applyBusy = false;
async function acquireApplyLock(timeoutMs) {
    const deadline = Date.now() + Math.max(0, timeoutMs || 0);
    while (applyBusy && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 100));
    }
    if (applyBusy) return false;
    applyBusy = true;
    return true;
}
function releaseApplyLock() { applyBusy = false; }
const STALE_SYNC_MS = 10 * 60 * 1000;

// FEATURE: الجلب التلقائي الخفيف — يبدأ بالفترة المختارة (5s افتراضياً)،
// وبعد دورتين متتاليتين بلا أي تغيير يهدأ إلى 30 ثانية لتوفير البيانات،
// وأي تغيير أو خطأ يعيده فوراً إلى الفترة الأسرع.
const QUIET_CYCLES_BEFORE_BACKOFF = 2;
const QUIET_INTERVAL_MS = 30000;
let baseDelay = 0;
let scheduledDelay = 0;
let quietCycles = 0;

/** تحويل أي قيمة مخزنة/قادمة من الواجهة إلى إعداد صالح (toxic-value safe) */
function normalizeInterval(value) {
    if (value === null || value === undefined || value === '') return DEFAULT_INTERVAL;
    const raw = String(value).trim().toLowerCase();
    const preset = INTERVAL_OPTIONS.find((o) => o.value === raw);
    if (preset) return preset.value;
    // توافق مع القيم الرقمية القديمة المخزنة سابقاً (بالدقائق)
    const n = Number(raw);
    if (Number.isFinite(n)) {
        const minutes = Math.max(0, Math.round(n));
        const match = INTERVAL_OPTIONS.find((o) => o.minutes === minutes);
        if (match) return match.value;
    }
    return null;
}

/** القراءة من قاعدة البيانات مع إرجاع الافتراضي 5s إن لم يُحفظ شيء بعد */
async function getAutoInterval() {
    try {
        const r = await query('SELECT value FROM app_settings WHERE key = $1', [SETTINGS_KEY]);
        const stored = r.rows[0] && r.rows[0].value;
        const normalized = normalizeInterval(stored);
        if (normalized) return normalized;
        if (stored !== null && stored !== undefined) {
            // قيمة قديمة غير معروفة: نُطبّعها في قاعدة البيانات مرة واحدة
            await query(
                `INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, NOW())
                 ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
                [SETTINGS_KEY, DEFAULT_INTERVAL]
            );
        }
    } catch {
        // الجدول قد لا يكون موجوداً بعد (قبل الترحيل) — نستخدم الافتراضي
    }
    return DEFAULT_INTERVAL;
}

/** فترة الإعداد الحالية بالدقائق (0 = موقفة) */
async function getAutoIntervalMinutes() {
    const value = await getAutoInterval();
    const preset = INTERVAL_OPTIONS.find((o) => o.value === value);
    return preset ? preset.minutes : 0;
}

/** الفترة بالملي ثانية — تدعم الخيارات بالثواني (5s/10s/15s/30s) */
async function getAutoIntervalMs() {
    const value = await getAutoInterval();
    const preset = INTERVAL_OPTIONS.find((o) => o.value === value);
    return preset ? preset.ms : 5000;
}

/** حفظ فترة الجلب وإعادة جدولة المؤقت فوراً — يرفض القيم غير المسموحة */
async function setAutoInterval(value) {
    const normalized = normalizeInterval(value);
    if (!normalized) {
        const err = new Error('فترة الجلب غير صالحة — اختر: off, 5s, 10s, 15s, 30s, 1m, 3m, 5m, 10m, 30m, 1h');
        err.statusCode = 400;
        throw err;
    }
    await query(
        `INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        [SETTINGS_KEY, normalized]
    );
    await startScheduler();
    return normalized;
}

// توافق مع الواجهة/الاختبارات القديمة التي تستخدم الدقائق كرقم
async function setAutoIntervalMinutes(minutes) {
    const numeric = Number(minutes);
    if (Number.isFinite(numeric)) {
        const match = INTERVAL_OPTIONS.find((o) => o.minutes === Math.max(0, Math.round(numeric)));
        if (match) return setAutoInterval(match.value);
    }
    return setAutoInterval(minutes);
}

/** إيقاف المؤقت (يُستخدم عند إغلاق الخادم / تنظيف الاختبارات) */
function stopScheduler() {
    if (syncTimer) {
        clearInterval(syncTimer);
        syncTimer = null;
    }
    scheduledDelay = 0;
    baseDelay = 0;
    quietCycles = 0;
}

/** هل حدث شيء يستحق إبقاء الجلب سريعاً؟ (أي تغيير أو خطأ في الراوترات) */
function hasAutoChanges(result) {
    if (!result || result.busy) return false;
    // updated_count يشمل "لمسة" وقت الظهور كل 30 ثانية — ليست تغييراً حقيقياً
    const changed = ['new_count', 'changed_count', 'matched_count', 'offline_count']
        .some((key) => Number(result[key]) > 0);
    return changed
        || Number(result.routers_failed) > 0
        || (Array.isArray(result.errors) && result.errors.length > 0);
}

/** الفترة التالية للمؤقت: سريعة عند التغيير، وهادئة بعد استقرار دورتين */
function nextAutoDelay(base, quiet, result) {
    if (!base || base <= 0) return 0;
    if (hasAutoChanges(result)) return base;
    if (quiet >= QUIET_CYCLES_BEFORE_BACKOFF && QUIET_INTERVAL_MS > base) return QUIET_INTERVAL_MS;
    return base;
}

function applySchedule(delay) {
    if (syncTimer) {
        clearInterval(syncTimer);
        syncTimer = null;
    }
    scheduledDelay = delay;
    if (!delay) return;
    syncTimer = setInterval(runAutoCycle, delay);
}

async function runAutoCycle() {
    let result;
    try {
        result = await syncAllRouters('auto');
    } catch (e) {
        quietCycles = 0;
        logger.error('[Discovery] فشلت المزامنة التلقائية:', e.message);
        if (baseDelay && scheduledDelay !== baseDelay) applySchedule(baseDelay);
        return;
    }
    if (!result || result.busy) return;

    quietCycles = hasAutoChanges(result) ? 0 : quietCycles + 1;
    const next = nextAutoDelay(baseDelay, quietCycles, result);
    if (scheduledDelay !== next) applySchedule(next);
}

/** سجلات "قيد التشغيل" المتروكة من إيقاف غير متوقع لا تظل معلّقة إلى الأبد */
async function cleanupStaleRuns() {
    await query(
        `UPDATE discovery_sync_log
            SET finished_at = NOW(), status = 'failed',
                error = COALESCE(error, 'انقطاع غير متوقع أثناء المزامنة — اعتُبرت فاشلة')
          WHERE status = 'running' AND started_at < NOW() - ($1 * INTERVAL '1 millisecond')`,
        [STALE_SYNC_MS]
    ).catch(() => {});
}

/** بدء/إعادة جدولة المؤقت حسب الإعداد المخزن — تُستدعى عند إقلاع الخادم وبعد تغيير الإعداد */
async function startScheduler() {
    stopScheduler();
    await cleanupStaleRuns();
    const value = await getAutoInterval();
    const preset = INTERVAL_OPTIONS.find((o) => o.value === value);
    baseDelay = preset && preset.ms > 0 ? preset.ms : 0;
    quietCycles = 0;
    if (baseDelay > 0) {
        applySchedule(baseDelay);
        logger.info(`[Discovery] المزامنة التلقائية: ${preset.label} — تهدأ إلى 30 ثانية عند الاستقرار`);
    } else {
        logger.info('[Discovery] المزامنة التلقائية موقفة — الجلب يدوي فقط');
    }
    return value;
}

/** اسم تلقائي للجهاز الجديد: اسم الشبكة (hostname) إن وجد وإلا IP أو MAC */
function buildAutoName(entry) {
    const base = (entry.hostname && String(entry.hostname).trim())
        || `جهاز ${entry.ip || entry.mac}`;
    return base.slice(0, MAX_NAME_LEN);
}

/**
 * تصنيف جهاز Neighbors حسب هويته (قاعدة المالك المعتمدة):
 * NanoStation/PowerBeam/NanoBeam/LiteBeam ← هوائي، MikroTik وهوية MK_ ← راوتر، وغيره ← نقطة وصول
 */
function classifyByIdentity(haystack) {
    const hay = String(haystack || '');
    if (/nano|powerbeam|nanobeam|litebeam/i.test(hay)) return 'antenna';
    if (/(^|\s)(mikro|mk_)/i.test(hay)) return 'router';
    return 'access_point';
}

function normalizePushedMac(value) {
    const mac = String(value || '').trim().toUpperCase().replace(/-/g, ':');
    return /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(mac) ? mac : null;
}

/**
 * مصادر الربط: إعدادات الشبكات (mikrotik_enabled) + أجهزة الراوتر المرتبطة قديماً.
 * عند تكرار نفس العنوان يُفضَّل جهاز الراوتر على إعداد الشبكة حتى لا يتصل الخادم مرتين.
 */
async function getMikrotikRouters() {
    const [devicesRes, sitesRes] = await Promise.all([
        query(
            `SELECT id, name, ip_address, site_id, mikrotik_api_port, mikrotik_username,
                    mikrotik_password_encrypted, mikrotik_mode, 'device' AS router_source
             FROM devices
             WHERE is_mikrotik_linked = true
               AND ip_address IS NOT NULL AND ip_address <> ''
               AND mikrotik_password_encrypted IS NOT NULL`
        ),
        query(
            `SELECT id, name, mikrotik_host AS ip_address, id AS site_id,
                    mikrotik_port AS mikrotik_api_port, mikrotik_username,
                    mikrotik_password_encrypted, mikrotik_mode, 'site' AS router_source
             FROM sites
             WHERE mikrotik_enabled = true
               AND mikrotik_host IS NOT NULL AND mikrotik_host <> ''
               AND mikrotik_password_encrypted IS NOT NULL`
        ),
    ]);

    const seenHosts = new Set();
    return [...devicesRes.rows, ...sitesRes.rows].filter((r) => {
        const key = String(r.ip_address).trim().toLowerCase();
        if (seenHosts.has(key)) return false;
        seenHosts.add(key);
        return true;
    });
}

/**
 * المزامنة الكاملة: كل راوتر مرتبط → قراءة الأجهزة → حفظ + تعليم المنقطعين
 * @param {'manual'|'auto'} trigger مصدر التشغيل
 * @returns {Promise<object>} ملخص العملية (إحصاءات + أخطاء كل راوتر)
 */
async function syncAllRouters(trigger = 'manual') {
    if (syncBusy) return { busy: true };
    // FEATURE: الجلب اليدوي يعيد الفترة السريعة فوراً ويلغي حالة الهدوء
    if (trigger !== 'auto') {
        quietCycles = 0;
        if (baseDelay && scheduledDelay && scheduledDelay !== baseDelay) applySchedule(baseDelay);
    }
    syncBusy = true;
    syncRunning = true;
    const started = Date.now();
    const summary = {
        trigger,
        routers_total: 0,
        routers_ok: 0,
        routers_failed: 0,
        seen_count: 0,
        new_count: 0,
        updated_count: 0,
        // تحديث بيانات فعلي ( حالة / IP / اسم / منفذ ) — باستثناء لمسة last_seen الدورية
        changed_count: 0,
        matched_count: 0,
        offline_count: 0,
        errors: [],
        log_id: null,
    };
    // الأجهزة التي انقطعت في هذه الجولة — تُبثّ كإشعارات بعد نجاح المعاملة
    const offlineDevices = [];
    const recoveredDevices = [];

    try {
        // الراوترات المرتبطة من إعدادات الشبكات + الأجهزة المرتبطة قديماً (IP + مستخدم + كلمة مرور)
        const routers = await getMikrotikRouters();
        summary.routers_total = routers.length;

        // سجل العملية — يظهر في GET /discovery/status وتبويب الأجهزة
        const logRes = await query(
            `INSERT INTO discovery_sync_log (status, trigger_type, routers_total)
             VALUES ('running', $1, $2) RETURNING id`,
            [trigger, routers.length]
        );
        summary.log_id = logRes.rows[0].id;

        if (routers.length === 0) {
            summary.errors.push('لا يوجد راوتر مرتبط بـ MikroTik — فعّل الربط من تعديل الشبكة أو أضف جهاز راوتر مرتبط (IP + مستخدم + كلمة مرور)');
        }

        // الاتصال بكل راوتر وجمع الأجهزة المكتشفة
        const allEntries = [];
        // FEATURE: فقط الراوترات التي استجابت تُستخدم لتعديل الحالة؛
        // راوتر متعطل لا يعني أن أجهزته طفت — يمنع تذبذب الحالات والتنبيهات.
        const okSources = [];
        const failedSources = [];
        for (const router of routers) {
            try {
                const { entries, errors } = await mikrotik.fetchDiscoveryData(router);
                summary.routers_ok += 1;
                okSources.push(router.ip_address);
                if (router.router_source === 'site') {
                    await query('UPDATE sites SET last_sync_at = NOW() WHERE id = $1', [router.id]);
                }
                for (const e of errors) summary.errors.push(`${router.ip_address} → ${e}`);
                for (const entry of entries) {
                    allEntries.push({
                        ...entry,
                        router_site_id: router.site_id,
                        discovered_from: router.ip_address,
                    });
                }
            } catch (e) {
                summary.routers_failed += 1;
                failedSources.push(router.ip_address);
                summary.errors.push(`${router.ip_address} (${router.name}): ${e.message}`);
            }
        }

        // حماية مهمة: إذا فشل الاتصال بكل الراوترات لا نعلّم الأجهزة بالانقطاع
        // (قد يكون الانقطاع في اتصال الخادم بالراوتر وليس في الشبكة نفسها)
        if (summary.routers_ok > 0 && okSources.length > 0) {
            const client = await pool.connect();
            let applyHeld = false;
            try {
                applyHeld = await acquireApplyLock(15000);
                if (!applyHeld) throw new Error('قفل تطبيق المزامنة مشغول — ستعاد المحاولة في الدورة التالية');
                await client.query('BEGIN');
                const recoveredTransitionIds = [];
                for (const entry of allEntries) {
                    const mac = entry.mac;
                    const ip = entry.ip ? String(entry.ip).slice(0, 45) : null;
                    const host = entry.hostname ? String(entry.hostname).trim().slice(0, 100) || null : null;
                    const iface = entry.interface ? String(entry.interface).slice(0, 100) : null;
                    // لا قوة إشارة نهائياً (قرار صاحب النظام) — أي قيمة قديمة محفوظة تُمسح عند كل مزامنة

                    const entryContext = {
                        discovered_from: entry.discovered_from,
                        router_site_id: entry.router_site_id,
                    };
                    // لقطة Neighbors تُحفظ دائماً لتُستخدم في المطابقة الفورية عند إضافة جهاز
                    await provisioning.recordObservation(entry, entryContext, client).catch(() => null);

                    // جهاز محضّر مسبقاً يظهر الآن أول مرة → يُفعّل ويُدمج بلا جهاز مكرر
                    const activated = await provisioning
                        .activatePreProvisioned(entry, entryContext, client)
                        .catch(() => null);
                    if (activated) {
                        summary.matched_count += 1;
                        summary.changed_count += 1;
                        summary.updated_count += 1;
                        recoveredDevices.push(activated);
                        recoveredTransitionIds.push(activated.id);
                        summary.seen_count += 1;
                        continue;
                    }

                    const existing = await client.query(
                        `SELECT id, name, site_id, status, ip_address, hostname, interface_name,
                                discovery_source, discovered_from
                         FROM devices WHERE UPPER(mac_address) = $1 LIMIT 1`,
                        [mac]
                    );

                    if (existing.rows.length > 0) {
                        const prev = existing.rows[0];
                        // FEATURE: الفرق بين "تغيير حقيقي" و"لمسة last_seen" — الثانية لا تُخرج الجلب من الهدوء
                        // IP/اسم فارغان في Neighbors لا يُلغيان القيمة المحفوظة (COALESCE في UPDATE)
                        const ipChanged = ip != null && (prev.ip_address || null) !== ip;
                        const hostChanged = host != null && (prev.hostname || null) !== host;
                        // FEATURE: interface/discovered_from وسوم رصد تتغير حسب الراوتر الذي
                        // رأى الجهاز أولاً في كل دورة — ليست تغييراً حقيقياً في الجهاز،
                        // لذلك لا تُخرج الجلب التلقائي من حالة الهدوء.
                        const realChange = prev.status !== 'online'
                            || ipChanged
                            || hostChanged
                            || (prev.discovery_source || null) !== (entry.source || null);

                        // FEATURE: لا نكتب إلا عند تغيير فعلي أو انقضاء 30 ثانية على آخر ظهور،
                        // حتى لا تُستهلك مساحة/زمن قاعدة البيانات بتحديث 500 جهاز كل 5 ثوانٍ.
                        const upd = await client.query(
                            `UPDATE devices SET
                                ip_address = COALESCE($2, ip_address),
                                hostname = COALESCE($3, hostname),
                                interface_name = COALESCE(interface_name, $4),
                                signal_strength = NULL,
                                discovery_source = COALESCE(discovery_source, $5),
                                discovered_from = COALESCE(discovered_from, $6),
                                site_id = COALESCE(site_id, $7),
                                status = 'online',
                                offline_ignored_at = NULL,
                                last_seen = CASE WHEN last_seen IS NULL OR last_seen < NOW() - INTERVAL '30 seconds'
                                    THEN NOW() ELSE last_seen END,
                                first_seen_at = COALESCE(first_seen_at, NOW()),
                                discovery_updated_at = CASE WHEN last_seen IS NULL OR last_seen < NOW() - INTERVAL '30 seconds'
                                    THEN NOW() ELSE discovery_updated_at END,
                                updated_at = NOW()
                             WHERE id = $1 AND approval_status = 'approved' AND (
                                 status <> 'online'
                                 OR ip_address IS DISTINCT FROM COALESCE($2, ip_address)
                                 OR hostname IS DISTINCT FROM COALESCE($3, hostname)
                                 OR interface_name IS NULL
                                 OR discovery_source IS NULL
                                 OR discovered_from IS NULL
                                 OR last_seen IS NULL
                                 OR last_seen < NOW() - INTERVAL '30 seconds'
                             )`,
                            [existing.rows[0].id, ip, host, iface,
                             entry.source, entry.discovered_from, entry.router_site_id]
                        );
                        if (upd.rowCount > 0) summary.updated_count += 1;
                        if (realChange) summary.changed_count += 1;
                        if (prev.status === 'offline') {
                            recoveredDevices.push(prev);
                            if (upd.rowCount > 0) recoveredTransitionIds.push(existing.rows[0].id);
                        }
                    } else {
                        // جهاز جديد لم يُسجل في التطبيق — يضاف تلقائياً (IP أو MAC يظهران في البطاقة)
                        await client.query(
                            `INSERT INTO devices (name, device_type, mac_address, ip_address, hostname,
                                                  interface_name, discovery_source,
                                                  discovered_from, site_id, status, is_auto_discovered,
                                                  last_seen, discovery_updated_at, first_seen_at)
                             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'online', true, NOW(), NOW(), NOW())`,
                            [buildAutoName(entry),
                             // تصنيف النيبرز حسب الهوية: MikroTik/MK راوتر، وNano/PowerBeam هوائي، وغيره نقطة وصول
                             classifyByIdentity(`${host || ''} ${buildAutoName(entry)} ${entry.model || ''}`),
                             mac, ip, host, iface,
                             entry.source, entry.discovered_from, entry.router_site_id]
                        );
                        summary.new_count += 1;
                    }
                    summary.seen_count += 1;
                }

                // تعليم الأجهزة المكتشفة سابقاً ولم تعد تظهر في هذا المسح — انقطعت الآن
                // (last_seen تبقى كما هي — منها تُبنى فلاتر الانقطاع 24 ساعة / أكثر)
                const macs = summary.seen_count > 0
                    ? allEntries.map((e) => e.mac)
                    : ['__none__'];
                const offRes = await client.query(
                    `UPDATE devices SET
                         status = 'offline',
                         offline_since = CASE WHEN offline_since IS NOT NULL AND offline_since >= CURRENT_DATE
                             THEN offline_since ELSE NOW() END,
                         offline_ignored_at = NULL,
                         updated_at = NOW()
                     WHERE status = 'online'
                       AND (is_auto_discovered = true OR discovery_source IS NOT NULL)
                       AND (discovered_from IS NULL OR discovered_from <> ALL($2::text[]))
                        AND (mac_address IS NULL OR UPPER(mac_address) <> ALL($1::text[]))
                      RETURNING id, name, site_id`,
                    [macs, failedSources]
                );
                summary.offline_count = offRes.rowCount || 0;
                if (Array.isArray(offRes.rows)) offlineDevices.push(...offRes.rows);

                // أحداث الانقطاع/العودة لتقرير «كثيرة الانقطاع» — داخل نفس المعاملة قبل الالتزام
                if (recoveredTransitionIds.length) {
                    await client.query(
                        `INSERT INTO device_disconnect_events (device_id, event_type, source) SELECT unnest($1::int[]), 'online', 'discovery'`,
                        [recoveredTransitionIds]
                    );
                }
                if (offRes.rowCount > 0) {
                    await client.query(
                        `INSERT INTO device_disconnect_events (device_id, event_type, source) SELECT id, 'offline', 'discovery' FROM devices WHERE id = ANY($1::int[])`,
                        [offRes.rows.map((r) => r.id)]
                    );
                }

                await client.query('COMMIT');
                releaseApplyLock();
                applyHeld = false;
                // إشعارات الانقطاع بعد الحفظ — حد أقصى 15 حتى لا نُغرق صندوق الإشعارات
                                // إثراء الإشعارات باسم الشبكة/المسار (للمستخدم النهائي)
                const notifyIds = [...new Set([...offlineDevices, ...recoveredDevices].map((d) => Number(d.id)).filter((n) => Number.isInteger(n) && n > 0))];
                let notifyMetaById = new Map();
                if (notifyIds.length > 0) {
                    const metaRes = await client.query(
                        `SELECT d.id, d.name, d.site_id, s.name AS site_name, r.name AS route_name\n                           FROM devices d\n                           LEFT JOIN sites s ON s.id = d.site_id\n                           LEFT JOIN network_routes r ON r.id = d.route_id\n                          WHERE d.id = ANY($1::int[])`,
                        [notifyIds]
                    ).catch(() => ({ rows: [] }));
                    notifyMetaById = new Map(metaRes.rows.map((r) => [Number(r.id), r]));
                }
                const enrich = (d) => {
                    const m = notifyMetaById.get(Number(d.id)) || {};
                    return { ...d, site_id: d.site_id ?? m.site_id ?? null, site_name: m.site_name || null, route_name: m.route_name || null, name: d.name || m.name || d.name };
                };
                const label = (d) => {
                    const parts = [d.name];
                    if (d.site_name) parts.push(`الشبكة: ${d.site_name}`);
                    if (d.route_name) parts.push(`المسار: ${d.route_name}`);
                    return parts.join(' — ');
                };

                // إشعارات الانقطاع/العودة بعد الحفظ — حد أقصى 15
                                // إشعارات الانقطاع/العودة بعد الحفظ — حد أقصى 15 (منع التكرار + سكون ليلي)
                const dayKey = new Date().toISOString().slice(0, 10);
                const quietEnabled = !['0','false','no','off'].includes(String(process.env.NOTIFY_NIGHT_QUIET_ENABLED ?? 'true').toLowerCase());
                const quietStart = Number(process.env.NOTIFY_NIGHT_QUIET_START_HOUR ?? 23);
                const quietEnd = Number(process.env.NOTIFY_NIGHT_QUIET_END_HOUR ?? 6);
                const hh = new Date().getHours();
                const nightQuiet = quietEnabled && (quietStart === quietEnd ? false : (quietStart < quietEnd ? (hh >= quietStart && hh < quietEnd) : (hh >= quietStart || hh < quietEnd)));
                for (const d of offlineDevices.slice(0, 15).map(enrich)) {
                    try {
                        const dedupe = `device-offline:${d.id}:${dayKey}`;
                        const seen = await client.query('SELECT 1 FROM notification_log WHERE dedupe_key=$1 LIMIT 1', [dedupe]);
                        if (seen.rowCount || nightQuiet) continue;
                        emitToRoles('device:offline', { id: d.id, name: d.name, site_id: d.site_id, site_name: d.site_name, route_name: d.route_name, message: `جهاز طفي (انقطع عن الاتصال): ${label(d)}` });
                        await client.query(`INSERT INTO notification_log (dedupe_key,event_type,entity_type,entity_id,payload) VALUES ($1,'device_offline','device',$2,$3::jsonb) ON CONFLICT (dedupe_key) DO NOTHING`, [dedupe, d.id, JSON.stringify({ site_id: d.site_id, site_name: d.site_name, route_name: d.route_name, source: 'discovery' })]);
                    } catch { /* لا نُفشل المزامنة */ }
                }
                for (const d of recoveredDevices.slice(0, 15).map(enrich)) {
                    try {
                        const dedupe = `device-online:${d.id}:${dayKey}`;
                        const seen = await client.query('SELECT 1 FROM notification_log WHERE dedupe_key=$1 LIMIT 1', [dedupe]);
                        if (seen.rowCount || nightQuiet) continue;
                        emitToRoles('device:online', { id: d.id, name: d.name, site_id: d.site_id, site_name: d.site_name, route_name: d.route_name, message: `جهاز عاد للاتصال: ${label(d)}` });
                        await client.query(`INSERT INTO notification_log (dedupe_key,event_type,entity_type,entity_id,payload) VALUES ($1,'device_online','device',$2,$3::jsonb) ON CONFLICT (dedupe_key) DO NOTHING`, [dedupe, d.id, JSON.stringify({ site_id: d.site_id, site_name: d.site_name, route_name: d.route_name, source: 'discovery' })]);
                    } catch { /* لا نُفشل المزامنة */ }
                }
            } catch (e) {
                await client.query('ROLLBACK').catch(() => {});
                throw e;
            } finally {
                if (applyHeld) releaseApplyLock();
                client.release();
            }
        }

        // FEATURE: تقييم المسارات عند تغيّر حالة الأجهزة فقط — الجلب التلقائي الهادئ لا يُثقله
        // (التأكيد الموجود في الخدمة يمنع التنبيهات اللحظية الكاذبة)
        const statusChanged = summary.new_count + summary.changed_count
            + summary.matched_count + summary.offline_count > 0;
        if (trigger !== 'auto' || statusChanged) {
            try {
                await evaluateAllRoutes();
            } catch (e) {
                summary.errors.push(`تقييم المسارات: ${e.message}`);
            }
        }

        // تحديث سجل العملية: فشل تام إذا لم يستجب أي راوتر، جزئي إذا استجاب بعضها
        const logStatus = (summary.routers_total > 0 && summary.routers_ok === 0)
            ? 'failed'
            : (summary.routers_failed === 0 ? 'success' : 'partial');
        await query(
            `UPDATE discovery_sync_log SET
                finished_at = NOW(), status = $2, routers_ok = $3, routers_failed = $4,
                seen_count = $5, new_count = $6, updated_count = $7, offline_count = $8,
                error = $9, details = $10
             WHERE id = $1`,
            [summary.log_id, logStatus,
             summary.routers_ok, summary.routers_failed,
             summary.seen_count, summary.new_count, summary.updated_count, summary.offline_count,
             summary.errors.length ? summary.errors.join(' | ').slice(0, 2000) : null,
             JSON.stringify({ duration_ms: Date.now() - started, matched_count: summary.matched_count, changed_count: summary.changed_count })]
        );

        // FEATURE: سجل محدود بعدد ثابت — الجلب كل 5 ثوانٍ لا يُكبّر قاعدة البيانات بلا نهاية
        await query(
            `DELETE FROM discovery_sync_log WHERE id NOT IN
                (SELECT id FROM discovery_sync_log ORDER BY id DESC LIMIT 300)`
        ).catch(() => {});
        logger.info(`[Discovery] مزامنة (${trigger}): ${summary.routers_ok}/${summary.routers_total} راوتر — ` +
            `${summary.seen_count} جهاز ظاهر، ${summary.new_count} جديد، ${summary.matched_count} مُطابق، ${summary.offline_count} انقطع`);
        return summary;
    } catch (e) {
        // فشل غير متوقع (قاعدة بيانات مثلاً) — يُسجل في السجل ثم يُعاد رميه
        if (summary.log_id) {
            await query(
                `UPDATE discovery_sync_log SET finished_at = NOW(), status = 'failed', error = $2 WHERE id = $1`,
                [summary.log_id, String(e.message).slice(0, 2000)]
            ).catch(() => {});
        }
        throw e;
    } finally {
        syncBusy = false;
        syncRunning = false;
    }
}

/**
 * FEATURE: استقبال قائمة النيبرز بالدفع من الراوتر نفسه (بديل الوصول عن بُعد):
 * الراوتر يرسل لقطة كاملة فقط عند تغيّر قائمته (سكربت RouterOS يقارن البصمة محليًا)،
 * والخادم يعالجها بنفس منطق السحب: مطابقة بالـ MAC + تفعيل المحضّر + تعليم الغائبين منقطعين.
 * التعريف بالراوتر عبر router_host (DDNS الشبكة في sites) أو router_name.
 */
async function ingestPushedNeighbors({ router_host, router_name, own_macs, neighbors, token, complete, count, sent_at } = {}) {
    if (applyBusy) return { busy: true };
    if (!Array.isArray(neighbors)) return { invalid: true };
    let site = null;
    if (router_host) {
        const r = await query(
            `SELECT id, name, mikrotik_host, discovery_push_token_hash FROM sites
              WHERE mikrotik_enabled = true AND LOWER(mikrotik_host) = LOWER($1) LIMIT 1`,
            [String(router_host).trim()]
        );
        site = r.rows[0] || null;
    }
    if (!site && router_name) {
        const r = await query(
            `SELECT id, name, mikrotik_host, discovery_push_token_hash FROM sites
              WHERE mikrotik_enabled = true AND LOWER(name) = LOWER($1) LIMIT 1`,
            [String(router_name).trim()]
        );
        site = r.rows[0] || null;
    }
    if (!site) return { unknownRouter: true };
    // توكن مستقل لكل راوتر: يُقارن مجزّأً (SHA-256) مع المجزّأ المخزّن لهذا الراوتر حصرًا
    const expectedHash = site.discovery_push_token_hash ? String(site.discovery_push_token_hash) : '';
    const providedHash = token ? crypto.createHash('sha256').update(String(token)).digest('hex') : '';
    const ha = Buffer.from(providedHash);
    const hb = Buffer.from(expectedHash);
    if (!expectedHash || ha.length !== hb.length || !crypto.timingSafeEqual(ha, hb)) {
        return { unauthorized: true };
    }
    // رفض القوائم الناقصة: علامة اكتمال + عدّاد معلن يطابق طول المصفوفة الفعلي
    if (complete !== true) return { invalid: true };
    if (count !== undefined && count !== null && Number(count) !== neighbors.length) return { invalid: true };
    // حماية الإعادة: sent_at يجب أن يتجاوز آخر دفعة مقبولة من هذا الراوتر
    const sentMs = sent_at ? Date.parse(sent_at) : null;
    if (sent_at && !Number.isFinite(sentMs)) return { invalid: true };
    const lastKey = `discovery_push_last_${site.id}`;
    if (sentMs) {
        const lastRes = await query('SELECT value FROM app_settings WHERE key = $1', [lastKey]).catch(() => ({ rows: [] }));
        const lastMs = lastRes.rows[0] ? Number(lastRes.rows[0].value) : null;
        if (Number.isFinite(lastMs) && sentMs <= lastMs) return { replay: true };
    }
    const discoveredFrom = site.mikrotik_host || String(router_host || site.name).trim();

    const ownMacs = new Set((Array.isArray(own_macs) ? own_macs : []).map(normalizePushedMac).filter(Boolean));
    const byMac = new Map();
    for (const raw of neighbors) {
        const mac = normalizePushedMac(raw?.mac_address || raw?.mac);
        if (!mac || ownMacs.has(mac)) continue;
        byMac.set(mac, {
            mac,
            ip: raw.ip_address || raw.ip || null,
            hostname: raw.identity || raw.hostname || null,
            interface: raw.interface || null,
            source: 'neighbor',
        });
    }
    const entries = [...byMac.values()];

    const started = Date.now();
    const summary = {
        trigger: 'push', routers_total: 1, routers_ok: 1, routers_failed: 0,
        seen_count: 0, new_count: 0, updated_count: 0, changed_count: 0,
        matched_count: 0, offline_count: 0, errors: [], log_id: null,
    };
    const offlineDevices = [];
    const recoveredDevices = [];
    let client;
    let applyHeld = false;
    try {
        const logRes = await query(
            `INSERT INTO discovery_sync_log (status, trigger_type, routers_total)
             VALUES ('running', 'push', 1) RETURNING id`
        );
        summary.log_id = logRes.rows[0].id;
        client = await pool.connect();
        applyHeld = await acquireApplyLock(0);
        if (!applyHeld) return { busy: true };
        await client.query('BEGIN');
        const recoveredTransitionIds = [];
        for (const entry of entries) {
            const mac = entry.mac;
            const ip = entry.ip ? String(entry.ip).slice(0, 45) : null;
            const host = entry.hostname ? String(entry.hostname).trim().slice(0, 100) || null : null;
            const iface = entry.interface ? String(entry.interface).slice(0, 100) : null;
            const entryContext = { discovered_from: discoveredFrom, router_site_id: site.id };
            await provisioning.recordObservation(entry, entryContext, client).catch(() => null);
            const activated = await provisioning
                .activatePreProvisioned(entry, entryContext, client)
                .catch(() => null);
            if (activated) {
                summary.matched_count += 1;
                summary.changed_count += 1;
                summary.updated_count += 1;
                recoveredDevices.push(activated);
                recoveredTransitionIds.push(activated.id);
                summary.seen_count += 1;
                continue;
            }
            const existing = await client.query(
                `SELECT id, name, site_id, status, ip_address, hostname
                   FROM devices WHERE UPPER(mac_address) = $1 LIMIT 1`,
                [mac]
            );
            if (existing.rows.length > 0) {
                const prev = existing.rows[0];
                const realChange = prev.status !== 'online'
                    || (ip != null && (prev.ip_address || null) !== ip)
                    || (host != null && (prev.hostname || null) !== host);
                const upd = await client.query(
                    `UPDATE devices SET
                        ip_address = COALESCE($2, ip_address),
                        hostname = COALESCE($3, hostname),
                        interface_name = COALESCE(interface_name, $4),
                        signal_strength = NULL,
                        discovery_source = COALESCE(discovery_source, $5),
                        discovered_from = COALESCE(discovered_from, $6),
                        site_id = COALESCE(site_id, $7),
                        status = 'online',
                        offline_ignored_at = NULL,
                        last_seen = NOW(),
                        first_seen_at = COALESCE(first_seen_at, NOW()),
                        discovery_updated_at = NOW(),
                        updated_at = NOW()
                     WHERE id = $1 AND approval_status = 'approved'`,
                    [prev.id, ip, host, iface, entry.source, discoveredFrom, site.id]
                );
                if (upd.rowCount > 0) summary.updated_count += 1;
                if (realChange) summary.changed_count += 1;
                if (prev.status === 'offline' && upd.rowCount > 0) {
                    recoveredDevices.push(prev);
                    recoveredTransitionIds.push(prev.id);
                }
            } else {
                await client.query(
                    `INSERT INTO devices (name, device_type, mac_address, ip_address, hostname,
                                          interface_name, discovery_source,
                                          discovered_from, site_id, status, is_auto_discovered,
                                          last_seen, discovery_updated_at, first_seen_at)
                     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'online', true, NOW(), NOW(), NOW())`,
                    [buildAutoName(entry),
                     classifyByIdentity(`${host || ''} ${buildAutoName(entry)}`),
                     mac, ip, host, iface,
                     entry.source, discoveredFrom, site.id]
                );
                summary.new_count += 1;
            }
            summary.seen_count += 1;
        }
        // الغائبون عن هذه اللقطة من هذا الراوتر تحديدًا → منقطعون (نفس دلالة السحب)
        const macs = entries.length > 0 ? entries.map((e) => e.mac) : ['__none__'];
        const offRes = await client.query(
            `UPDATE devices SET
                status = 'offline',
                offline_since = CASE WHEN offline_since IS NOT NULL AND offline_since >= CURRENT_DATE
                    THEN offline_since ELSE NOW() END,
                offline_ignored_at = NULL,
                updated_at = NOW()
             WHERE status = 'online'
               AND (is_auto_discovered = true OR discovery_source IS NOT NULL)
               AND discovered_from = $2
               AND (mac_address IS NULL OR UPPER(mac_address) <> ALL($1::text[]))
             RETURNING id, name, site_id`,
            [macs, discoveredFrom]
        );
        summary.offline_count = offRes.rowCount || 0;
        if (Array.isArray(offRes.rows)) offlineDevices.push(...offRes.rows);
        if (recoveredTransitionIds.length) {
            await client.query(
                `INSERT INTO device_disconnect_events (device_id, event_type, source) SELECT unnest($1::int[]), 'online', 'discovery-push'`,
                [recoveredTransitionIds]
            );
        }
        if (offRes.rowCount > 0) {
            await client.query(
                `INSERT INTO device_disconnect_events (device_id, event_type, source) SELECT id, 'offline', 'discovery-push' FROM devices WHERE id = ANY($1::int[])`,
                [offRes.rows.map((r) => r.id)]
            );
        }
        await client.query('COMMIT');
        releaseApplyLock();
        applyHeld = false;

        // إشعارات الانقطاع/العودة بنفس dedupe اليومي والهدوء الليلي للمزامنة العادية
        const notifyIds = [...new Set([...offlineDevices, ...recoveredDevices].map((d) => Number(d.id)).filter((n) => Number.isInteger(n) && n > 0))];
        let notifyMetaById = new Map();
        if (notifyIds.length > 0) {
            const metaRes = await client.query(
                `SELECT d.id, d.name, d.site_id, s.name AS site_name, r.name AS route_name
                   FROM devices d
                   LEFT JOIN sites s ON s.id = d.site_id
                   LEFT JOIN network_routes r ON r.id = d.route_id
                  WHERE d.id = ANY($1::int[])`
            ).catch(() => ({ rows: [] }));
            notifyMetaById = new Map(metaRes.rows.map((r) => [Number(r.id), r]));
        }
        const enrich = (d) => {
            const m = notifyMetaById.get(Number(d.id)) || {};
            return { ...d, site_id: d.site_id ?? m.site_id ?? null, site_name: m.site_name || null, route_name: m.route_name || null, name: d.name || m.name };
        };
        const label = (d) => [d.name, d.site_name ? `الشبكة: ${d.site_name}` : null, d.route_name ? `المسار: ${d.route_name}` : null].filter(Boolean).join(' — ');
        const dayKey = new Date().toISOString().slice(0, 10);
        const quietEnabled = !['0', 'false', 'no', 'off'].includes(String(process.env.NOTIFY_NIGHT_QUIET_ENABLED ?? 'true').toLowerCase());
        const quietStart = Number(process.env.NOTIFY_NIGHT_QUIET_START_HOUR ?? 23);
        const quietEnd = Number(process.env.NOTIFY_NIGHT_QUIET_END_HOUR ?? 6);
        const hh = new Date().getHours();
        const nightQuiet = quietEnabled && (quietStart === quietEnd ? false : (quietStart < quietEnd ? (hh >= quietStart && hh < quietEnd) : (hh >= quietStart || hh < quietEnd)));
        const notify = async (list, eventType, dedupePrefix, buildMsg) => {
            for (const d of list.slice(0, 15).map(enrich)) {
                try {
                    const dedupe = `${dedupePrefix}:${d.id}:${dayKey}`;
                    const seen = await client.query('SELECT 1 FROM notification_log WHERE dedupe_key=$1 LIMIT 1', [dedupe]);
                    if (seen.rowCount || nightQuiet) continue;
                    emitToRoles(eventType, { id: d.id, name: d.name, site_id: d.site_id, site_name: d.site_name, route_name: d.route_name, message: buildMsg(d) });
                    await client.query(
                        `INSERT INTO notification_log (dedupe_key,event_type,entity_type,entity_id,payload) VALUES ($1,$2,'device',$3,$4::jsonb) ON CONFLICT (dedupe_key) DO NOTHING`,
                        [dedupe, eventType === 'device:offline' ? 'device_offline' : 'device_online', d.id, JSON.stringify({ site_id: d.site_id, site_name: d.site_name, route_name: d.route_name, source: 'discovery-push' })]
                    );
                } catch { /* لا نُفشل الاستقبال */ }
            }
        };
        await notify(offlineDevices, 'device:offline', 'device-offline', (d) => `جهاز طفي (انقطع عن الاتصال): ${label(d)}`);
        await notify(recoveredDevices, 'device:online', 'device-online', (d) => `جهاز عاد للاتصال: ${label(d)}`);

        // حرّر عميل المعاملة قبل أي استعلام Pool آخر (تقييم المسارات/السجل) — وإلا جمود مع DB_POOL_MAX=1
        client.release();
        client = null;
        const statusChanged = summary.new_count + summary.changed_count + summary.matched_count + summary.offline_count > 0;
        if (statusChanged) {
            try { await evaluateAllRoutes(); } catch (e) { summary.errors.push(`تقييم المسارات: ${e.message}`); }
        }
        await query(
            `UPDATE discovery_sync_log SET
                finished_at = NOW(), status = 'success', routers_ok = 1, routers_failed = 0,
                seen_count = $2, new_count = $3, updated_count = $4, offline_count = $5,
                details = $6
             WHERE id = $1`,
            [summary.log_id, summary.seen_count, summary.new_count, summary.updated_count, summary.offline_count,
             JSON.stringify({ via: 'push', router_host: discoveredFrom, duration_ms: Date.now() - started, matched_count: summary.matched_count, changed_count: summary.changed_count })]
        );
        if (sentMs) {
            await query(
                `INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, NOW())
                 ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
                [lastKey, String(sentMs)]
            ).catch(() => {});
        }
        logger.info(`[Discovery] دفع من (${discoveredFrom}): ${summary.seen_count} ظاهر، ${summary.new_count} جديد، ${summary.offline_count} انقطع`);
        return summary;
    } catch (e) {
        if (client) await client.query('ROLLBACK').catch(() => {});
        if (summary.log_id) {
            await query(
                `UPDATE discovery_sync_log SET finished_at = NOW(), status = 'failed', error = $2 WHERE id = $1`,
                [summary.log_id, String(e.message).slice(0, 2000)]
            ).catch(() => {});
        }
        throw e;
    } finally {
        if (applyHeld) releaseApplyLock();
        if (client) client.release();
    }
}

/** حالة المزامنة للعرض: الإعداد التلقائي + آخر عملية + عدد الراوترات المرتبطة */
async function getDiscoveryStatus() {
    const [interval, intervalValue, intervalMs, routers, last] = await Promise.all([
        getAutoIntervalMinutes(),
        getAutoInterval(),
        getAutoIntervalMs(),
        getMikrotikRouters(),
        query(
            `SELECT id, started_at, finished_at, status, trigger_type, routers_total, routers_ok,
                    routers_failed, seen_count, new_count, updated_count, offline_count, error
             FROM discovery_sync_log ORDER BY id DESC LIMIT 1`
        ),
    ]);
    const preset = INTERVAL_OPTIONS.find((o) => o.value === intervalValue);
    return {
        interval_minutes: interval,
        interval_seconds: preset ? preset.seconds : 0,
        interval_ms: intervalMs,
        interval: intervalValue,
        interval_options: INTERVAL_OPTIONS.map(({ value, label, minutes, seconds }) => ({ value, label, minutes, seconds })),
        linked_routers: routers.length,
        scheduler_active: intervalMs > 0 && !!syncTimer,
        // الفترة الفعلية الحالية: قد تهدأ إلى 30s بعد الاستقرار مع بقاء الإعداد 5s
        effective_interval_ms: syncTimer ? scheduledDelay : 0,
        quiet_mode: !!syncTimer && scheduledDelay > baseDelay,
        sync_running: syncRunning,
        last_sync: last.rows[0] || null,
    };
}

module.exports = {
    getMikrotikRouters,
    syncAllRouters,
    ingestPushedNeighbors,
    classifyByIdentity,
    startScheduler,
    stopScheduler,
    hasAutoChanges,
    nextAutoDelay,
    QUIET_CYCLES_BEFORE_BACKOFF,
    QUIET_INTERVAL_MS,
    getDiscoveryStatus,
    getAutoInterval,
    getAutoIntervalMinutes,
    getAutoIntervalMs,
    setAutoInterval,
    setAutoIntervalMinutes,
};
