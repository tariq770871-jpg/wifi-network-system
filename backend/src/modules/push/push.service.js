/**
 * Push Service — إشعارات Web Push الحقيقية (تصل للهاتف والمتصفح والتاب مغلق)
 * ---------------------------------------------------------------------------
 * الاشتراكات محفوظة في جدول push_subscriptions مرتبطة بالمستخدم،
 * والمفاتيح (VAPID) تُقرأ من .env فقط — لا تُكتب في الكود أبداً.
 * الإرسال يتم عبر نفس أحداث Socket_IO، فيصل الإشعار لمن لديه اشتراك حتى وهو غير متصل بالتطبيق.
 */
const webpush = require('web-push');
const { query } = require('../../shared/db');
const logger = require('../../shared/utils/logger');

const DEFAULT_SUBJECT = 'mailto:admin@wifi-network.local';
let configured = false;

function isConfigured() {
    if (configured) return true;
    const publicKey = process.env.VAPID_PUBLIC_KEY;
    const privateKey = process.env.VAPID_PRIVATE_KEY;
    if (!publicKey || !privateKey) return false;
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || DEFAULT_SUBJECT, publicKey, privateKey);
    configured = true;
    return true;
}

function getPublicKey() {
    return process.env.VAPID_PUBLIC_KEY || null;
}

/** حفظ/تحديث اشتراك جهاز للمستخدم (نفس الـ endpoint يُحدَّث ولا يتكرر) */
async function subscribe(userId, subscription, deviceLabel) {
    const endpoint = subscription?.endpoint;
    const p256dh = subscription?.keys?.p256dh;
    const auth = subscription?.keys?.auth;
    if (!endpoint || !p256dh || !auth) {
        const err = new Error('بيانات اشتراك الإشعارات غير صالحة');
        err.statusCode = 400;
        throw err;
    }
    await query(
        `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, device_label)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (user_id, endpoint) DO UPDATE
             SET p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth,
                 device_label = EXCLUDED.device_label, created_at = NOW()`,
        [userId, endpoint, String(p256dh), String(auth), deviceLabel || null]
    );
    const res = await query('SELECT COUNT(*)::int AS count FROM push_subscriptions WHERE user_id = $1', [userId]);
    return { count: res.rows[0]?.count || 0 };
}

/** إلغاء اشتراك جهاز واحد أو كل أجهزة المستخدم */
async function unsubscribe(userId, endpoint) {
    if (endpoint) {
        await query('DELETE FROM push_subscriptions WHERE user_id = $1 AND endpoint = $2', [userId, endpoint]);
    } else {
        await query('DELETE FROM push_subscriptions WHERE user_id = $1', [userId]);
    }
    const res = await query('SELECT COUNT(*)::int AS count FROM push_subscriptions WHERE user_id = $1', [userId]);
    return { count: res.rows[0]?.count || 0 };
}

async function status(userId) {
    const res = await query('SELECT COUNT(*)::int AS count FROM push_subscriptions WHERE user_id = $1', [userId]);
    return { supported: isConfigured(), count: res.rows[0]?.count || 0 };
}

/** إرسال إشعار لاشتراك واحد؛ الاشتراكات الميتة (410/404) تُحذف تلقائياً */
async function deliver(row, payload) {
    try {
        await webpush.sendNotification(
            { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
            JSON.stringify(payload)
        );
        return 'sent';
    } catch (err) {
        if (err.statusCode === 410 || err.statusCode === 404) {
            await query('DELETE FROM push_subscriptions WHERE id = $1', [row.id]).catch(() => {});
            return 'removed';
        }
        return 'failed';
    }
}

/** إرسال لكل مشتركي الأدوار المسموحة — لا يُفشل أبداً مسار العمل الأساسي */
async function sendToRoles(roles, payload) {
    if (!isConfigured()) return 0;
    if (!Array.isArray(roles) || roles.length === 0) return 0;
    try {
        const res = await query(
            `SELECT p.id, p.endpoint, p.p256dh, p.auth
               FROM push_subscriptions p
               JOIN users u ON u.id = p.user_id
              WHERE u.role = ANY($1::text[])`,
            [roles]
        );
        const seen = new Set();
        const rows = (res.rows || []).filter((r) => {
            if (!r.endpoint || seen.has(r.endpoint)) return false;
            seen.add(r.endpoint);
            return true;
        });
        if (!rows.length) return 0;
        const results = await Promise.allSettled(rows.map((row) => deliver(row, payload)));
        return results.filter((r) => r.status === 'fulfilled' && r.value === 'sent').length;
    } catch (err) {
        logger.error('push sendToRoles failed:', err.message);
        return 0;
    }
}

/** تحويل حدث Socket إلى إشعار Push يحمل معرّف الجهاز ورابطه المباشر */
function buildNotification(event, payload = {}) {
    // أحداث البلاغات ترسل المعرّف في id (أو data.id) — لا نعتبره device_id
    const isTicketEvent = String(event).startsWith('ticket:');
    const ticketId = isTicketEvent
        ? (payload.ticket_id ?? payload.id ?? payload.data?.id ?? null)
        : (payload.ticket_id ?? null);
    const deviceId = payload.device_id ?? (isTicketEvent ? null : (payload.id ?? null));
    const routeId = payload.route_id ?? null;
    const name = payload.name || '';
    const message = payload.message || '';
    let title = 'تنبيه من نظام الشبكة';
    const body = message;
    let url = '/devices';

    if (event === 'device:offline') {
        title = 'تنبيه: جهاز طفي';
        url = deviceId != null ? `/devices?device=${deviceId}` : '/devices';
    } else if (event === 'device:online') {
        title = 'جهاز عاد للاتصال';
        url = deviceId != null ? `/devices?device=${deviceId}` : '/devices';
    } else if (event === 'device:created') {
        title = 'تمت إضافة جهاز جديد';
        url = deviceId != null ? `/devices?device=${deviceId}` : '/devices';
    } else if (event === 'device:approval-requested') {
        title = 'جهاز جديد بانتظار الموافقة';
        url = deviceId != null ? `/devices?device=${deviceId}` : '/devices?device_filter=pending_approval';
    } else if (event === 'device:approval-reviewed') {
        title = payload.action === 'rejected' ? 'تم رفض جهاز' : 'تمت الموافقة على جهاز';
        url = '/devices';
    } else if (event === 'device:missing') {
        title = 'جهاز مفقود لم يُرَ منذ أيام';
        url = deviceId != null ? `/devices?device=${deviceId}` : '/devices';
    } else if (event === 'device:maintenance-stale') {
        title = 'جهاز قيد الصيانة منذ فترة';
        url = deviceId != null ? `/devices?device=${deviceId}` : '/devices';
    } else if (event === 'ticket:stale') {
        title = 'تذكرة عالقة بدون حركة';
        url = ticketId != null ? `/tickets?ticket=${ticketId}` : '/tickets';
    } else if (event === 'router:down') {
        title = 'راوتر لا يستجيب';
        url = deviceId != null ? `/devices?device=${deviceId}` : '/devices';
    } else if (event === 'router:overheat') {
        title = 'حرارة راوتر مرتفعة';
        url = deviceId != null ? `/devices?device=${deviceId}` : '/devices';
    } else if (event === 'router:overloaded') {
        title = 'حمل راوتر مرتفع (CPU/ذاكرة)';
        url = deviceId != null ? `/devices?device=${deviceId}` : '/devices';
    } else if (event === 'router:wan-down') {
        title = 'اتصال WAN للراوتر منقطع';
        url = deviceId != null ? `/devices?device=${deviceId}` : '/devices';
    } else if (event === 'signal:degraded') {
        title = 'تدهور إشارة WiFi';
        url = '/map-points';
    } else if (event === 'report:morning') {
        title = 'تقرير الصباح';
        url = '/reports';
    } else if (event === 'route:alert') {
        const status = payload.status;
        title = status === 'full_outage' ? 'سقوط مسار كامل'
            : status === 'partial_outage' ? 'انقطاع جزئي في مسار'
                : status === 'healthy' ? 'عودة مسار للعمل' : 'تنبيه مسار';
        const first = Array.isArray(payload.offline_devices) && payload.offline_devices[0];
        if (first?.id != null) {
            url = `/devices?device=${first.id}`;
        } else {
            url = routeId != null ? `/network-routes?route=${routeId}` : '/network-routes';
        }
    } else if (event === 'ticket:created' || event === 'ticket:updated' || event === 'ticket:deleted') {
        title = event === 'ticket:created' ? 'تذكرة دعم جديدة'
            : event === 'ticket:deleted' ? 'حُذفت تذكرة دعم' : 'تحديث على تذكرة دعم';
        url = ticketId != null && event !== 'ticket:deleted' ? `/tickets?ticket=${ticketId}` : '/tickets';
    }

    return {
        title,
        body: body || title,
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        tag: `wifi-${event}-${ticketId ?? deviceId ?? routeId ?? ''}`,
        renotify: true,
        data: {
            event,
            ticket_id: ticketId != null ? Number(ticketId) : null,
            device_id: deviceId != null ? Number(deviceId) : null,
            route_id: routeId != null ? Number(routeId) : null,
            name,
            url,
        },
    };
}

/** تُستدعى من realtime.emitToRoles — fire-and-forget حتى لا يُعطّل الإرسال الفوري */
function emitPushForEvent(event, payload, roles) {
    if (!isConfigured()) return;
    const notification = buildNotification(event, payload);
    void sendToRoles(roles, notification);
}

module.exports = {
    getPublicKey,
    subscribe,
    unsubscribe,
    status,
    sendToRoles,
    buildNotification,
    emitPushForEvent,
};
