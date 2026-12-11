const express = require('express');
const router = express.Router();
const rateLimit = require('express-rate-limit');
const { body, query } = require('express-validator');
const { authenticate, authorize } = require('../../shared/middleware/auth');
const { validateRequest } = require('../../shared/middleware/validate');
const { recordVital, getVitals } = require('./telemetry.controller');

const { ipKeyGenerator } = rateLimit;
const METRICS = ['LCP', 'CLS', 'INP', 'FCP', 'TTFB'];

// حد إرسال القياسات: صفحة واحدة تولّد عادة ≤5 قياسات (مع تحديثات نفس المقياس)،
// 120/دقيقة لكل مستخدم سقف سخي للاستخدام البشري ويمنع الإغراق. في الاختبارات يُرفع.
const vitalsLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: process.env.NODE_ENV === 'test' ? 10000 : 120,
    keyGenerator: (req) => (req.user?.id ? `u:${req.user.id}` : ipKeyGenerator(req.ip || 'unknown')),
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'طلبات قياس كثيرة جداً' },
});

// الاستقبال: لأي مستخدم مسجل دخوله (كوكي الواجهة أو Bearer الجوال/الاختبارات).
// المسار مستثنى من سجل التدقيق في audit-log.js (عالي التكرار وليس إجراءً تعديلياً على البيانات).
router.post('/vitals',
    authenticate,
    vitalsLimiter,
    [
        body('name').isIn(METRICS).withMessage('اسم المقياس غير صالح'),
        body('value').isFloat({ min: 0 }).withMessage('قيمة القياس غير صالحة')
            .custom((value, { req }) => {
                const max = req.body?.name === 'CLS' ? 10000 : 60000;
                if (Number(value) > max) throw new Error('قيمة القياس خارج النطاق المسموح');
                return true;
            }),
        body('id').isString().trim().isLength({ min: 1, max: 100 })
            .matches(/^[A-Za-z0-9._-]+$/).withMessage('معرّف القياس غير صالح'),
        body('page').isString().trim().isLength({ min: 1, max: 255 })
            .custom((value) => {
                if (!value.startsWith('/') || value.includes('://') || /[<>\s]/.test(value)) {
                    throw new Error('مسار الصفحة غير صالح');
                }
                return true;
            }),
        body('ts').optional().isInt({ min: 0 }),
    ],
    validateRequest,
    recordVital
);

// العرض: مدير فقط — القياسات تكشف أنماط/أجهزة المستخدمين فلا تُعرض للفنيين
router.get('/vitals',
    [
        query('days').optional().isInt({ min: 1, max: 90 }),
        query('name').optional().isIn(METRICS),
    ],
    validateRequest,
    authenticate,
    authorize('admin'),
    getVitals
);

module.exports = router;
