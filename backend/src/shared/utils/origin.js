/**
 * سياسة CORS الموحدة (Express + Socket.IO)
 * -----------------------------------------
 * الهدف: منع أي موقع عام من قراءة ردود API من متصفح المستخدم، مع إبقاء:
 *  - الوصول من نفس الخادم (same-origin) — لا يحتاج CORS أصلاً.
 *  - الوصول من أجهزة الشبكة المحلية (10.x / 172.16-31.x / 192.168.x).
 *  - التطوير عبر localhost وأي منفذ (Vite).
 *  - أي أصل صريح يُضاف في ALLOWED_ORIGINS (مثل رابط Tailscale Funnel).
 */

const { URL } = require('url');

const PRIVATE_HOST = /^(?:localhost|127(?:\.\d{1,3}){3}|::1|10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2})$/i;

function isPrivateHostname(hostname) {
    if (!hostname) return false;
    // URL.hostname يُرجع عناوين IPv6 بين أقواس
    const host = hostname.replace(/^\[|\]$/g, '');
    return PRIVATE_HOST.test(host) || host.endsWith('.local');
}

/**
 * @param {string|undefined} origin ترويسة Origin كما يرسلها المتصفح
 * @param {string[]|null} allowedOrigins قائمة صريحة من ALLOWED_ORIGINS
 * @returns {boolean}
 */
function isAllowedOrigin(origin, allowedOrigins) {
    // غير المتصفحات (curl/تطبيق الجوال) وطلبات same-origin بلا Origin
    if (!origin) return true;

    if (Array.isArray(allowedOrigins) && allowedOrigins.includes(origin)) return true;

    try {
        const url = new URL(origin);
        if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
        return isPrivateHostname(url.hostname);
    } catch {
        return false;
    }
}

module.exports = { isAllowedOrigin, isPrivateHostname };
