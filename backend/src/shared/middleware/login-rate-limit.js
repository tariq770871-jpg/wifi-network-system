/**
 * حد محاولات تسجيل الدخول
 * -----------------------
 * - 10 محاولات فاشلة / 15 دقيقة افتراضياً (قابل للضبط عبر LOGIN_RATE_LIMIT_MAX).
 * - المحاولات الناجحة لا تُحتسب (skipSuccessfulRequests).
 * - المفتاح = username + IP: خلف Tailscale Funnel قد تصل كل الطلبات من 127.0.0.1،
 *   لذا إضافة اسم المستخدم تمنع مستخدماً واحداً من قفل الجميع (DoS).
 * - في الاختبارات يُرفع الحد تلقائياً كي لا تتأثر الحزم.
 */
const rateLimit = require('express-rate-limit');
const AuditService = require('../../modules/audit/audit.service');

const { ipKeyGenerator } = rateLimit;
const DEFAULT_MAX = 10;

function loginKey(req) {
    const ip = req.ip ? ipKeyGenerator(req.ip) : 'unknown';
    const username = String(req.body?.username || '').trim().toLowerCase().slice(0, 50);
    return `${ip}:${username}`;
}

function createLoginLimiter({ max } = {}) {
    const configured = parseInt(process.env.LOGIN_RATE_LIMIT_MAX, 10);
    const fallback = process.env.NODE_ENV === 'test' ? 10000 : DEFAULT_MAX;

    return rateLimit({
        windowMs: 15 * 60 * 1000,
        max: max ?? (configured || fallback),
        skipSuccessfulRequests: true,
        standardHeaders: true,
        legacyHeaders: false,
        keyGenerator: loginKey,
        message: { success: false, error: 'محاولات دخول كثيرة جداً، حاول بعد 15 دقيقة' },
        // كل محاولة محظورة تُدقَّق في سجل التدقيق قبل الرد (هجوم محتمل)
        handler: async (req, res, next, options) => {
            req._auditLogged = true;
            await AuditService.logAudit({
                user_id: null,
                username: String(req.body?.username || '').slice(0, 50) || null,
                role: null,
                action: 'auth.login_rate_limited',
                entity_type: 'auth',
                entity_id: null,
                method: req.method,
                path: String(req.originalUrl || req.path || '').split('?')[0],
                status_code: options.statusCode,
                ip: req.ip,
                user_agent: req.headers?.['user-agent'],
                details: null,
            });
            res.status(options.statusCode).json(options.message);
        },
    });
}

const loginLimiter = createLoginLimiter();

module.exports = { createLoginLimiter, loginKey, loginLimiter };
