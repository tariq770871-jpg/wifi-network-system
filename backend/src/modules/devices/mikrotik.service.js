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

// SECURITY: لا يوجد مفتاح افتراضي — الإنتاج يفشل فوراً بلا مفتاح صريح قوي
// (المفتاح الافتراضي القديم 'default_key_change_me' كان يسمح بفك تشفير كلمات المرور المخزنة)
const WEAK_DEFAULT_KEYS = ['default_key_change_me', 'change_me', 'secret'];
const rawKey = process.env.MIKROTIK_ENCRYPTION_KEY;
if (config.env === 'production') {
    if (!rawKey || rawKey.length < 16 || WEAK_DEFAULT_KEYS.includes(rawKey)) {
        console.error('FATAL: MIKROTIK_ENCRYPTION_KEY مفقود أو ضعيف (مطلوب 16 حرفاً على الأقل) — رفض بدء التشغيل');
        process.exit(1);
    }
} else if (!rawKey || WEAK_DEFAULT_KEYS.includes(rawKey)) {
    console.warn('[WARN] MIKROTIK_ENCRYPTION_KEY غير مضبوط — يستخدم مفتاح تطوير غير آمن (ممنوع في الإنتاج)');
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
 * قراءة SSID من جهاز MikroTik
 * @returns {Promise<string|null>} SSID الحالي أو null عند الفشل
 */
async function getSSID(device) {
    if (!device.is_mikrotik_linked || !device.ip_address) return null;

    if (!device.mikrotik_password_encrypted) {
        console.warn(`[MikroTik] لا توجد كلمة مرور للجهاز ${device.ip_address}`);
        return null;
    }

    if (deviceMode(device) === 'ssh') {
        try {
            return await sshTransport.getSSIDSsh(device);
        } catch (e) {
            console.error(`[MikroTik/SSH] خطأ SSID ${device.ip_address}: ${e.message}`);
            return null;
        }
    }

    const conn = buildConnection(device);
    try {
        await withTimeout(conn.connect(), OPERATION_TIMEOUT_MS, `connect ${device.ip_address}`);
        const interfaces = await withTimeout(
            conn.write('/interface/wireless/print'),
            OPERATION_TIMEOUT_MS,
            'wireless print'
        );
        const running = interfaces.find(
            (i) => i.status === 'running' || i.running === 'true' || i.disabled === 'false'
        );
        return (running && (running.ssid || running.name)) || null;
    } catch (e) {
        console.error(`[MikroTik] خطأ في الجهاز ${device.ip_address}: ${e.message}`);
        return null;
    } finally {
        await safeClose(conn);
    }
}

/**
 * قراءة موارد الجهاز الحية (CPU، الذاكرة، مدة التشغيل)
 * @returns {Promise<object|null>} موارد الجهاز أو null عند الفشل
 */
async function getResources(device) {
    if (!device.is_mikrotik_linked || !device.ip_address) return null;
    if (!device.mikrotik_password_encrypted) return null;

    if (deviceMode(device) === 'ssh') {
        try {
            return await sshTransport.getResourcesSsh(device);
        } catch (e) {
            console.error(`[MikroTik/SSH] خطأ قراءة الموارد ${device.ip_address}: ${e.message}`);
            return null;
        }
    }

    const conn = buildConnection(device);
    try {
        await withTimeout(conn.connect(), OPERATION_TIMEOUT_MS, `connect ${device.ip_address}`);
        const [res] = await withTimeout(
            conn.write('/system/resource/print'),
            OPERATION_TIMEOUT_MS,
            'resource print'
        );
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
    } catch (e) {
        console.error(`[MikroTik] خطأ قراءة الموارد ${device.ip_address}: ${e.message}`);
        return null;
    } finally {
        await safeClose(conn);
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
    if (deviceMode(device) === 'ssh') {
        // مثل فرع api: الفشل يعيد نتيجة لا ترمي — رسالة عربية واضحة
        try {
            return await sshTransport.testConnectionSsh(device);
        } catch (e) {
            return { success: false, error: e.message };
        }
    }
    try {
        const conn = buildConnection(device);
        try {
            await withTimeout(conn.connect(), OPERATION_TIMEOUT_MS, `connect ${device.ip_address}`);
            const [identity] = await withTimeout(
                conn.write('/system/identity/print'),
                OPERATION_TIMEOUT_MS,
                'identity print'
            );
            const ssid = await getSSID(device);
            return { success: true, identity: identity ? identity.name : undefined, ssid: ssid || undefined };
        } finally {
            await safeClose(conn);
        }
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

    // وضع ssh: نفس العقد (entries/errors) لكن عبر اتصال SSH مشفّر
    if (deviceMode(device) === 'ssh') return sshTransport.fetchDiscoveryDataSsh(device);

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

        // عناوين MAC للراوتر نفسه — لاستبعاد الراوتر من النتائج فقط (لا تضيف أي جهاز)
        const interfaces = await readTable('/interface/print', 'الواجهات');
        const ownMacs = new Set(
            interfaces.map((i) => String(i['mac-address'] || '').trim().toUpperCase().replace(/-/g, ':')).filter(Boolean)
        );

        // المصدر الوحيد: تبويب Neighbors (MNDP/LLDP) — حرفياً ما يظهر في Winbox
        const neighbors = await readTable('/ip/neighbor/print', 'Neighbors');

        const entries = [];
        for (const row of neighbors) {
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

        return { entries, errors };
    } finally {
        await safeClose(conn);
    }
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
    pingFromRouter,
};
