/**
 * MikroTik RouterOS API Service
 * -----------------------------
 * منقول ومحوّل من مشروع ntsm-backend (NestJS) إلى نمط هذا المشروع
 * (CommonJS + Service Layer) ليخدم وحدة الأجهزة.
 *
 * الوظائف:
 *  - تشفير/فك تشفير كلمات مرور MikroTik (AES)
 *  - الاتصال بجهاز MikroTik عبر RouterOS API (المنفذ 8728) أو SSH (وضع ssh)
 *  - قراءة SSID للواجهات اللاسلكية
 *  - قراءة موارد الجهاز (CPU / الذاكرة / مدة التشغيل / الجهد إن وجد)
 *  - اختبار الاتصال
 *
 * وضع الاتصال (device.mikrotik_mode):
 *  - 'api' (افتراضي): RouterOS API عبر خدمة api — المنفذ الافتراضي 8728
 *  - 'ssh' : اتصال SSH مشفّر عبر خدمة ssh — المنفذ الافتراضي 22 — مخصص
 *    لإصدارات RouterOS 6 ولمن لا يريد تفعيل خدمة api إطلاقاً
 *    (قرار صاحب النظام: راوتره 6.48.6 ولا يريد تفعيل api)
 *  المصدر الوحيد لبيانات الاكتشاف في الوضعين: /ip neighbor فقط.
 */
const CryptoJS = require('crypto-js');
const { RouterOSAPI } = require('node-routeros');
const config = require('../../shared/config');
const sshTransport = require('./routeros-ssh.service');
const logger = require('../../shared/utils/logger');

// SECURITY: لا يوجد مفتاح افتراضي — الإنتاج يفشل فوراً بلا مفتاح صريح قوي
// (المفتاح الافتراضي القديم 'default_key_change_me' كان يسمح بفك تشفير كلمات المرور المخزنة)
const WEAK_DEFAULT_KEYS = ['default_key_change_me', 'change_me', 'secret'];
const rawKey = process.env.MIKROTIK_ENCRYPTION_KEY;
if (config.env === 'production') {
    if (!rawKey || rawKey.length < 16 || WEAK_DEFAULT_KEYS.includes(rawKey)) {
        logger.error('FATAL: MIKROTIK_ENCRYPTION_KEY مفقود أو ضعيف (مطلوب 16 حرفاً على الأقل) — رفض بدء التشغيل');
        process.exit(1);
    }
} else if (!rawKey || WEAK_DEFAULT_KEYS.includes(rawKey)) {
    logger.warn('[WARN] MIKROTIK_ENCRYPTION_KEY غير مضبوط — يستخدم مفتاح تطوير غير آمن (ممنوع في الإنتاج)');
}
const ENCRYPTION_KEY = rawKey || 'dev_only_insecure_mikrotik_key';

/** سقف زمني صارم لأي عملية MikroTik (يحل مشكلة تعليق TCP مع العناوين غير القابلة للوصول) */
const OPERATION_TIMEOUT_MS = Number(process.env.MIKROTIK_TIMEOUT_MS) || 8000;

function withTimeout(promise, ms = OPERATION_TIMEOUT_MS, label = 'MikroTik operation') {
    let timer;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** إغلاق آمن للاتصال مع حارس مهلة */
async function safeClose(conn) {
    try {
        await withTimeout(conn.close(), 2000, 'close');
    } catch { /* تجاهل أخطاء الإغلاق */ }
}

/** تشفير كلمة المرور قبل تخزينها في قاعدة البيانات */
function encryptPassword(plain) {
    if (!plain) return '';
    return CryptoJS.AES.encrypt(String(plain), ENCRYPTION_KEY).toString();
}

/** فك تشفير كلمة المرور المخزنة */
function decryptPassword(encrypted) {
    if (!encrypted) return '';
    try {
        const bytes = CryptoJS.AES.decrypt(encrypted, ENCRYPTION_KEY);
        return bytes.toString(CryptoJS.enc.Utf8) || '';
    } catch {
        return '';
    }
}

/** وضع اتصال الجهاز: 'api' أو 'ssh' — أي قيمة غير معروفة تعامل كـ api */
function deviceMode(device) {
    return String(device && device.mikrotik_mode) === 'ssh' ? 'ssh' : 'api';
}

/** استخراج المضيف والمنفذ في حال تم إدخال رابط يحوي منفذاً (host:port) */
function parseHostAndPort(rawHost, currentPort, defaultPort) {
    if (!rawHost) return { host: '', port: Number(currentPort) || defaultPort };
    let host = String(rawHost).trim();
    let port = Number(currentPort) || defaultPort;
    if (host.includes(':') && !host.includes('::') && host.split(':').length === 2) {
        const parts = host.split(':');
        host = parts[0].trim();
        const p = parseInt(parts[1], 10);
        if (p > 0 && p <= 65535) port = p;
    }
    return { host, port };
}

/** إنشاء اتصال RouterOS من بيانات جهاز مخزنة */
function buildConnection(device) {
    const { host, port } = parseHostAndPort(device.ip_address, device.mikrotik_api_port, 8728);
    const conn = new RouterOSAPI({
        host,
        port,
        user: device.mikrotik_username || 'monitor',
        password: decryptPassword(device.mikrotik_password_encrypted),
        timeout: 5000,
    });
    // منع انهيار الخادم: المكتبة تُصدر 'error' على EventEmitter بلا مستمع بعد نجاح الاتصال،
    // وأي انقطاع مفاجئ للراوتر كان يسبب Uncaught Exception ويُوقف كل المراقبة.
    conn.on('error', () => {});
    conn.on('timeout', () => {});
    return conn;
}

/**
 * لقطة راوتر واحدة مجمّعة (PERFORMANCE): كل أوامر القراءة في جلسة اتصال واحدة + كاش 30 ثانية.
 * كانت testConnection تفتح جلستين (اتصالها + getSSID بجلسته)، وكل دالة قراءة تفتح جلستها.
 * الآن getSSID/getResources/testConnection/fetchDiscoveryData كلها تستهلك نفس اللقطة المخزّنة.
 */
const SNAPSHOT_TTL_MS = (() => {
    const raw = parseInt(process.env.MIKROTIK_CACHE_TTL_MS, 10);
    return Number.isFinite(raw) ? Math.max(0, raw) : 30000;
})();
const snapshotCache = new Map(); // key -> { at, value?, promise? }
let snapshotFetcher = null; // seam للاختبارات فقط (_setSnapshotFetcherForTests)

function snapshotKey(device) {
    return `${device.id || ''}|${device.ip_address || ''}|${device.mikrotik_api_port || ''}|${device.mikrotik_username || ''}|${deviceMode(device)}`;
}

function pickSSID(interfaces) {
    const list = Array.isArray(interfaces) ? interfaces : [];
    const running = list.find(
        (i) => i.status === 'running' || i.running === 'true' || i.disabled === 'false'
    );
    return (running && (running.ssid || running.name)) || null;
}

function mapResources(res) {
    if (!res) return null;
    return {
        cpu_load: res['cpu-load'],
        free_memory_mb: res['free-memory'] ? Math.round(Number(res['free-memory']) / 1048576) : null,
        total_memory_mb: res['total-memory'] ? Math.round(Number(res['total-memory']) / 1048576) : null,
        uptime: res.uptime,
        version: res.version,
        board_name: res['board-name'],
        architecture: res.architectureName || res['architecture-name'],
    };
}

function discoveryEntriesFromRows(interfaces, neighbors) {
    const ownMacs = new Set(
        (interfaces || []).map((i) => String(i['mac-address'] || '').trim().toUpperCase().replace(/-/g, ':')).filter(Boolean)
    );
    const entries = [];
    for (const row of neighbors || []) {
        const mac = String(row['mac-address'] || '').trim().toUpperCase().replace(/-/g, ':');
        if (!/^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(mac) || ownMacs.has(mac)) continue;
        entries.push({
            mac,
            ip: row.address || null,
            identity: row.identity || null,
            hostname: row.identity || row['board-name'] || null,
            interface: row.interface || null,
            source: 'neighbor',
        });
    }
    return entries;
}

/** حرارة المعالج من /system/health (قد تغيب في أجهزة بلا حساس) */
function parseTemperature(rows) {
    const row = (rows || []).find((r) => String(r.name || '').toLowerCase().includes('temperature'));
    if (!row) return null;
    const n = Number(String(row.value || '').replace(/[^0-9.-]/g, ''));
    return Number.isFinite(n) ? n : null;
}

/** حالة WAN من المسار الافتراضي وواجهته في /interface/print */
function findWan(interfaces, routes) {
    const def = (routes || []).find((r) => String(r['dst-address'] || '') === '0.0.0.0/0');
    if (!def) return { status: 'no_default_route', gateway: null, interface: null };
    const gateway = def.gateway || null;
    let ifaceName = def.interface || null;
    if (!ifaceName && def['immediate-gw'] && String(def['immediate-gw']).includes('%')) {
        ifaceName = String(def['immediate-gw']).split('%')[1].split('#')[0] || null;
    }
    const ifaceRow = ifaceName ? (interfaces || []).find((i) => i.name === ifaceName) : null;
    if (ifaceName && ifaceRow && ifaceRow.disabled === 'true') {
        return { status: 'interface_down', gateway, interface: ifaceName };
    }
    return { status: 'ok', gateway, interface: ifaceName };
}

async function fetchSnapshotApi(device) {
    const conn = buildConnection(device);
    const errors = [];
    try {
        await withTimeout(conn.connect(), OPERATION_TIMEOUT_MS, `connect ${device.ip_address}`);
        const readTable = async (cmd, label) => {
            try {
                const rows = await withTimeout(conn.write(cmd), OPERATION_TIMEOUT_MS, label);
                return Array.isArray(rows) ? rows : [];
            } catch (e) {
                errors.push(`${label}: ${e.message}`);
                return [];
            }
        };
        const [identity] = await readTable('/system/identity/print', 'الهوية');
        const resourceRows = await readTable('/system/resource/print', 'الموارد');
        const wireless = await readTable('/interface/wireless/print', 'اللاسلكي');
        const interfaces = await readTable('/interface/print', 'الواجهات');
        const neighbors = await readTable('/ip/neighbor/print', 'Neighbors');
        const healthRows = await readTable('/system/health/print', 'الحرارة');
        const routes = await readTable('/ip/route/print', 'المسارات');
        const temperatureC = parseTemperature(healthRows);
        const wan = findWan(interfaces, routes);
        const mapped = mapResources(resourceRows[0]);
        return {
            identityName: identity ? identity.name : undefined,
            resources: mapped ? { ...mapped, temperature_c: temperatureC, wan } : null,
            temperature_c: temperatureC,
            wan,
            ssid: pickSSID(wireless),
            entries: discoveryEntriesFromRows(interfaces, neighbors),
            errors,
        };
    } finally {
        await safeClose(conn);
    }
}

async function fetchSnapshotSsh(device) {
    const errors = [];
    // اختبار الاتصال عبر SSH أولاً — يرمي عند فشل الاتصال نفسه (نفس دلالة testConnection)
    const test = await sshTransport.testConnectionSsh(device);
    if (!test.success) throw new Error(test.error || 'فشل الاتصال بالراوتر');
    let resources = null;
    try { resources = await sshTransport.getResourcesSsh(device); } catch (e) { errors.push(e.message); }
    let ssid = test.ssid || null;
    if (!ssid) {
        try { ssid = await sshTransport.getSSIDSsh(device); } catch (e) { errors.push(e.message); }
    }
    let entries = [];
    try {
        const discovered = await sshTransport.fetchDiscoveryDataSsh(device);
        entries = discovered.entries || [];
        errors.push(...(discovered.errors || []));
    } catch (e) { errors.push(e.message); }
    return { identityName: test.identity, resources, ssid, entries, errors, temperature_c: null, wan: { status: 'unknown', gateway: null, interface: null } };
}

async function getRouterSnapshot(device) {
    const key = snapshotKey(device);
    const now = Date.now();
    const hit = snapshotCache.get(key);
    if (hit && SNAPSHOT_TTL_MS > 0 && now - hit.at < SNAPSHOT_TTL_MS && hit.value) return hit.value;
    if (hit && hit.promise) return hit.promise;
    if (snapshotCache.size > 100) {
        for (const [k, v] of snapshotCache) {
            if (!v.promise && now - v.at >= SNAPSHOT_TTL_MS) snapshotCache.delete(k);
        }
    }
    const promise = (async () => {
        const snap = snapshotFetcher
            ? await snapshotFetcher(device)
            : (deviceMode(device) === 'ssh' ? await fetchSnapshotSsh(device) : await fetchSnapshotApi(device));
        snapshotCache.set(key, { at: Date.now(), value: snap });
        return snap;
    })();
    snapshotCache.set(key, { at: now, promise });
    try {
        return await promise;
    } catch (e) {
        const current = snapshotCache.get(key);
        if (current && current.promise === promise) snapshotCache.delete(key);
        throw e;
    }
}

/**
 * قراءة SSID من جهاز MikroTik
 * @returns {Promise<string|null>} SSID الحالي أو null عند الفشل
 */
async function getSSID(device) {
    if (!device.is_mikrotik_linked || !device.ip_address) return null;

    if (!device.mikrotik_password_encrypted) {
        logger.warn(`[MikroTik] لا توجد كلمة مرور للجهاز ${device.ip_address}`);
        return null;
    }

    try {
        const snapshot = await getRouterSnapshot(device);
        return snapshot.ssid || null;
    } catch (e) {
        const tag = deviceMode(device) === 'ssh' ? '[MikroTik/SSH]' : '[MikroTik]';
        logger.error(`${tag} خطأ في الجهاز ${device.ip_address}: ${e.message}`);
        return null;
    }
}

/**
 * قراءة موارد الجهاز الحية (CPU، الذاكرة، مدة التشغيل)
 * @returns {Promise<object|null>} موارد الجهاز أو null عند الفشل
 */
async function getResources(device) {
    if (!device.is_mikrotik_linked || !device.ip_address) return null;
    if (!device.mikrotik_password_encrypted) return null;

    try {
        const snapshot = await getRouterSnapshot(device);
        return snapshot.resources;
    } catch (e) {
        const tag = deviceMode(device) === 'ssh' ? '[MikroTik/SSH]' : '[MikroTik]';
        logger.error(`${tag} خطأ قراءة الموارد ${device.ip_address}: ${e.message}`);
        return null;
    }
}

/**
 * اختبار الاتصال بجهاز MikroTik
 * @returns {Promise<{success: boolean, ssid?: string, error?: string}>}
 */
async function testConnection(device) {
    if (!device.ip_address) {
        return { success: false, error: 'لا يوجد عنوان IP للجهاز' };
    }
    if (!device.mikrotik_password_encrypted) {
        return { success: false, error: 'لا توجد كلمة مرور MikroTik محفوظة' };
    }
    try {
        // لقطة واحدة مجمّعة بدل الاتصال ثم getSSID بجلسته الخاصة (كانت جلستين لكل اختبار)
        const snapshot = await getRouterSnapshot(device);
        return { success: true, identity: snapshot.identityName, ssid: snapshot.ssid || undefined };
    } catch (e) {
        return { success: false, error: e.message };
    }
}

/**
 * FEATURE: قراءة بيانات اكتشاف الأجهزة من الراوتر
 * ------------------------------------------------
 * المصدر الوحيد للبيانات: تبويب Neighbors في Winbox
 * (/ip neighbor — اكتشاف MNDP/LLDP، نفس القائمة التي يراها المستخدم).
 *
 * قرار صريح بطلب صاحب النظام — لا يُقرأ نهائياً ولا يتدخل في هذا الموضوع:
 *  - جدول التسجيلات اللاسلكية (Active / registration-table)
 *  - قوة الإشارة بأي شكل
 *  - جدول ARP ومستأجرو DHCP
 *
 * تُقرأ /interface/print فقط لاستخراج عناوين MAC الخاصة بالراوتر نفسه
 * واستبعادها من النتائج كي لا يظهر الراوتر كجهاز مكتشَف — لا تضيف أي جهاز.
 *
 * @param {object} device صف الجهاز المرتبط من قاعدة البيانات (ip/port/user/password مشفرة)
 * @returns {Promise<{entries: Array, errors: string[]}>} entries = أجهزة Neighbors، errors = أخطاء غير قاتلة
 */
async function fetchDiscoveryData(device) {
    if (!device.ip_address) throw new Error('لا يوجد عنوان IP للراوتر');
    if (!device.mikrotik_password_encrypted) throw new Error('لا توجد كلمة مرور MikroTik محفوظة للراوتر');

    // نفس عقد entries/errors — لكن عبر اللقطة المجمّعة المخزّنة (جلستا Neighbors+Interfaces المحفوظة)
    const snapshot = await getRouterSnapshot(device);
    return { entries: snapshot.entries, errors: snapshot.errors };
}

async function pingFromRouter(device, target, { count = 60 } = {}) {
    if (!device || !device.ip_address) throw new Error('لا يوجد IP للراوتر');
    if (!device.mikrotik_password_encrypted) throw new Error('لا توجد كلمة مرور MikroTik للراوتر');
    const host = String(target || '').trim();
    if (!host) throw new Error('الهدف مطلوب');
    const safeCount = Math.min(120, Math.max(10, Number(count) || 60));

    if (deviceMode(device) === 'ssh') return sshTransport.pingFromRouterSsh(device, host, { count: safeCount });

    const conn = buildConnection(device);
    try {
        await withTimeout(conn.connect(), OPERATION_TIMEOUT_MS, `connect ${device.ip_address}`);
        const rows = await withTimeout(
            conn.write('/ping', [`=address=${host}`, `=count=${safeCount}`, '=interval=1s']),
            Math.max(OPERATION_TIMEOUT_MS, (safeCount * 1500) + 10000),
            'ping'
        );
        const arr = Array.isArray(rows) ? rows : [];
        const replies = arr.filter(r => r && (r.time || r['avg-rtt'] || r.host || r.seq !== undefined));
        const times = replies.map(r => {
            const raw = String(r.time || r['avg-rtt'] || '').trim();
            if (!raw) return null;
            let ms = 0; let m;
            m = raw.match(/(\d+)s/); if (m) ms += Number(m[1]) * 1000;
            m = raw.match(/(\d+)ms/); if (m) ms += Number(m[1]);
            m = raw.match(/(\d+)us/); if (m) ms += Number(m[1]) / 1000;
            if (ms === 0) { const n = Number(raw.replace(/[^0-9.]/g,'')); return Number.isFinite(n) ? n : null; }
            return Math.round(ms * 10) / 10;
        }).filter(v => v != null);
        const sent = arr.length || safeCount;
        const received = replies.filter(r => !r.status || r.status === 'echo reply' || r.time).length;
        const packet_loss_pct = sent > 0 ? Math.round(((sent - received) / sent) * 100) : 100;
        const avg_ms = times.length ? Math.round((times.reduce((a,b)=>a+b,0)/times.length) * 10) / 10 : null;
        return {
            ok: received > 0,
            reachable: received > 0,
            target: host,
            source: 'router-api',
            router_id: device.id,
            router_name: device.name,
            router_ip: device.ip_address,
            sent,
            received,
            packet_loss_pct,
            avg_ms,
            min_ms: times.length ? Math.min(...times) : null,
            max_ms: times.length ? Math.max(...times) : null,
            replies: arr.slice(0, 10).map(r => ({ host: r.host, time: r.time, ttl: r.ttl, size: r.size, seq: r.seq, status: r.status })),
        };
    } finally {
        await safeClose(conn);
    }
}

module.exports = {
    encryptPassword,
    decryptPassword,
    parseHostAndPort,
    deviceMode,
    getSSID,
    getResources,
    testConnection,
    fetchDiscoveryData,
    getRouterSnapshot,
    pingFromRouter,
    // للاختبارات فقط: كاش اللقطات وحقن منتجها
    _snapshotCache: snapshotCache,
    _clearMikrotikCache: () => snapshotCache.clear(),
    _setSnapshotFetcherForTests: (fn) => { snapshotFetcher = fn || null; },
    _pickSSID: pickSSID,
    _mapResources: mapResources,
    _parseTemperature: parseTemperature,
    _findWan: findWan,
};
