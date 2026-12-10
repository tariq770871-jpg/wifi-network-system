const AuthService = require('./auth.service');
const jwt = require('jsonwebtoken');
const AuditService = require('../audit/audit.service');
const { success, respondError } = require('../../shared/utils/response');
const config = require('../../shared/config');
const logger = require('../../shared/utils/logger');

// خصائص كوكي الجلسة الآمن — HttpOnly (لا يقرأه JavaScript = محصن ضد سرقة XSS)
// SameSite: على Vercel الويب والـ API نطاقان مختلفان (cross-site) → الإنتاج يحتاج
// None+Secure حتى يُرفق الكوكي مع الطلبات عبر النطاق. التطوير (vite proxy نفس
// الأصل) يستخدم Lax. يمكن تجاوزه بـ AUTH_COOKIE_SAMESITE.
const AUTH_COOKIE = 'token';
const sameSite = (process.env.AUTH_COOKIE_SAMESITE || (config.env === 'production' ? 'none' : 'lax')).toLowerCase();
const normalizedSameSite = sameSite === 'none' ? 'none' : sameSite;
// Secure حسب بروتوكول الطلب الفعلي: عبر HTTPS (Funnel/Vercel) آمن، وعبر LAN ‏HTTP
// العادي يعمل بلا كسر جلسة. لا يُفرض من NODE_ENV وحده. sameSite=none يجبر Secure دائماً.
function cookieBaseFor(req) {
    return {
        httpOnly: true,
        secure: normalizedSameSite === 'none' || !!req?.secure,
        sameSite: normalizedSameSite,
        path: '/',
    };
}
const sessionTtlMs = config.jwt.ttlMs || (72 * 60 * 60 * 1000);

// تدقيق أحداث المصادقة في DB (يمنع الـ middleware العام من تسجيلها مكرراً)
async function auditAuthEvent(req, entry) {
    req._auditLogged = true;
    await AuditService.logAudit({
        method: req.method,
        path: String(req.originalUrl || req.path || '').split('?')[0],
        ip: req.ip,
        user_agent: req.headers?.['user-agent'],
        ...entry,
    });
}

/**
 * @swagger
 * /api/auth/register:
 *   post:
 *     tags: [Auth]
 *     summary: تسجيل مستخدم جديد
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [username, password, full_name]
 *             properties:
 *               username: { type: string, example: technician1 }
 *               password: { type: string, example: pass123 }
 *               full_name: { type: string, example: أحمد محمد }
 *               role: { type: string, enum: [admin, support, technician], default: technician }
 *               phone: { type: string }
 *               email: { type: string }
 *     responses:
 *       201: { description: تم إنشاء الحساب, content: { application/json: { schema: { $ref: '#/components/schemas/Success' } } } }
 *       409: { description: اسم المستخدم موجود, content: { application/json: { schema: { $ref: '#/components/schemas/Error' } } } }
 */
const register = async (req, res) => {
    try {
        const user = await AuthService.register(req.body);
        success(res, user, req.t('REGISTERED'), 201);
    } catch (err) {
        respondError(req, res, err);
    }
};

/**
 * @swagger
 * /api/auth/login:
 *   post:
 *     tags: [Auth]
 *     summary: تسجيل الدخول
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [username, password]
 *             properties:
 *               username: { type: string, example: admin }
 *               password: { type: string, example: admin123 }
 *     responses:
 *       200: { description: تم تسجيل الدخول, content: { application/json: { schema: { $ref: '#/components/schemas/Success' } } } }
 *       401: { description: بيانات خاطئة, content: { application/json: { schema: { $ref: '#/components/schemas/Error' } } } }
 */
const login = async (req, res) => {
    try {
        const result = await AuthService.login(req.body);
        // الكوكي هو الوسيلة الأساسية للواجهة (HttpOnly)؛ التوكن في الجسد يبقى
        // لتوافق تطبيق الجوال والاختبارات
        const remember = req.body.remember !== false;
        res.cookie(AUTH_COOKIE, result.token, {
            ...cookieBaseFor(req),
            ...(remember ? { maxAge: sessionTtlMs } : {}), // بلا maxAge = كوكي جلسة ينتهي بإغلاق المتصفح
        });
        await auditAuthEvent(req, {
            user_id: result.user?.id,
            username: result.user?.username,
            role: result.user?.role,
            action: 'auth.login',
            entity_type: 'auth',
            entity_id: null,
            status_code: 200,
            details: { remember },
        });
        logger.info('Login success', {
            ip: req.ip,
            user_id: result.user?.id,
            username: result.user?.username,
            role: result.user?.role,
        });
        success(res, result, req.t('LOGGED_IN'));
    } catch (err) {
        const statusCode = err.statusCode || 401;
        await auditAuthEvent(req, {
            user_id: null,
            username: String(req.body?.username || '').slice(0, 50) || null,
            role: null,
            action: 'auth.login_failed',
            entity_type: 'auth',
            entity_id: null,
            status_code: statusCode,
            details: null,
        });
        // تدقيق خفيف لمحاولات الدخول الفاشلة — بدون كلمات المرور
        logger.warn('Login failed', {
            ip: req.ip,
            username: String(req.body?.username || '').slice(0, 50),
            status: err.statusCode || 401,
        });
        respondError(req, res, err);
    }
};

/**
 * @swagger
 * /api/auth/logout:
 *   post:
 *     tags: [Auth]
 *     summary: تسجيل الخروج (حذف كوكي الجلسة)
 *     responses:
 *       200: { description: تم تسجيل الخروج }
 */
const logout = async (req, res) => {
    // هوية الفاعل من التوكن الموثّق (كوكي أو Bearer) — بلا توثيق تبقى مجهولة
    let actor = { user_id: null, username: null, role: null };
    try {
        const token = req.headers.authorization?.split(' ')[1] || req.cookies?.token;
        const decoded = token ? jwt.verify(token, config.jwt.secret) : null;
        if (decoded?.userId) {
            actor = { user_id: decoded.userId, username: decoded.username || null, role: decoded.role || null };
        }
    } catch { /* توكن منتهٍ/غير صالح — يُسجَّل بلا هوية */ }

    res.clearCookie(AUTH_COOKIE, { ...cookieBaseFor(req) });
    await auditAuthEvent(req, {
        ...actor,
        action: 'auth.logout',
        entity_type: 'auth',
        entity_id: null,
        status_code: 200,
        details: null,
    });
    success(res, null, req.t('OK'));
};

/**
 * @swagger
 * /api/auth/me:
 *   get:
 *     tags: [Auth]
 *     summary: معلومات المستخدم الحالي
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200: { description: بيانات المستخدم, content: { application/json: { schema: { $ref: '#/components/schemas/Success' } } } }
 *       401: { description: غير مصادق, content: { application/json: { schema: { $ref: '#/components/schemas/Error' } } } }
 */
const me = async (req, res) => {
    try {
        const user = await AuthService.getMe(req.user.id);
        success(res, user, req.t('OK'));
    } catch (err) {
        respondError(req, res, err);
    }
};

const changePassword = async (req, res) => {
    try {
        const { current_password, new_password } = req.body;
        await AuthService.changePassword(req.user.id, current_password, new_password);
        success(res, null, req.t('PASSWORD_CHANGED'));
    } catch (err) {
        respondError(req, res, err);
    }
};

const updateProfile = async (req, res) => {
    try {
        const user = await AuthService.updateProfile(req.user.id, req.body);
        success(res, user, req.t('PROFILE_UPDATED'));
    } catch (err) {
        respondError(req, res, err);
    }
};

module.exports = { register, login, logout, me, changePassword, updateProfile };
