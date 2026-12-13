const express = require('express');
const router = express.Router();
const { body, param, query } = require('express-validator');
const { authenticate, authorize } = require('../../shared/middleware/auth');
const { validateRequest } = require('../../shared/middleware/validate');
const reports = require('./reports.controller');
const { DEVICE_STATUSES, TICKET_STATUSES } = require('./reports.service');

const siteIdCheck = [query('site_id').optional().isInt({ min: 1 }).withMessage('معامل الشبكة غير صالح')];
const dateCheck = (field, label) => query(field).optional().custom((v) => {
    if (Number.isNaN(Date.parse(v))) throw new Error(`صيغة ${label} غير صالحة`);
    return true;
});

router.get('/dashboard', siteIdCheck, validateRequest, authenticate, reports.getDashboardStats);
router.get('/technicians', siteIdCheck, validateRequest, authenticate, authorize('admin', 'support'), reports.getTechnicianPerformance);
// جدول مهام الفنيين — كل الأدوار (الفني يرى مهامه فقط، النطاق يُفرض في المتحكم)
router.get('/technician-workload', siteIdCheck, validateRequest, authenticate, reports.getTechnicianWorkload);
router.get('/builder', [
    query('sections').optional().isString().isLength({ max: 500 }),
    query('site_id').optional().isInt({ min: 1 }).withMessage('معامل الشبكة غير صالح'),
    query('route_id').optional().isInt({ min: 1 }).withMessage('معامل المسار غير صالح'),
    query('branch_id').optional().isInt({ min: 1 }).withMessage('معامل الفرع غير صالح'),
    query('status').optional().isIn([...DEVICE_STATUSES, ...TICKET_STATUSES]).withMessage('الحالة غير صالحة'),
    dateCheck('from', 'تاريخ من'),
    dateCheck('to', 'تاريخ إلى'),
], validateRequest, authenticate, authorize('admin', 'support'), reports.buildReport);
router.get('/disconnect-timeline', [
    query('days').optional().isInt({ min: 1, max: 90 }).withMessage('عدد الأيام يجب أن يكون بين 1 و90'),
], validateRequest, authenticate, authorize('admin', 'support'), reports.getDisconnectTimeline);

// التقارير المجدولة — توليد خادمي دوري + نتيجة محفوظة (admin/support كمنشئ التقارير)
const scheduledGuards = [authenticate, authorize('admin', 'support')];
router.get('/scheduled', scheduledGuards, reports.listScheduled);
router.post('/scheduled',
    [
        body('name').trim().isLength({ min: 1, max: 120 }).withMessage('اسم التقرير مطلوب'),
        body('sections').optional().custom((v) => Array.isArray(v) || typeof v === 'string').withMessage('الأقسام يجب أن تكون قائمة أو نصاً مفصولاً بفواصل'),
        body('interval_hours').optional().isInt({ min: 1, max: 8760 }).withMessage('فاصل التكرار بين ساعة و8760 ساعة'),
        body('site_id').optional({ values: 'falsy' }).isInt({ min: 1 }),
        body('enabled').optional().isBoolean(),
    ],
    validateRequest,
    scheduledGuards,
    reports.createScheduled
);
router.put('/scheduled/:id',
    [
        param('id').isInt({ min: 1 }),
        body('name').optional().trim().isLength({ min: 1, max: 120 }),
        body('sections').optional().custom((v) => Array.isArray(v) || typeof v === 'string'),
        body('interval_hours').optional().isInt({ min: 1, max: 8760 }),
        body('site_id').optional({ values: 'falsy' }).isInt({ min: 1 }),
        body('enabled').optional().isBoolean(),
    ],
    validateRequest,
    scheduledGuards,
    reports.updateScheduled
);
router.delete('/scheduled/:id', [param('id').isInt({ min: 1 })], validateRequest, scheduledGuards, reports.deleteScheduled);
router.post('/scheduled/:id/run', [param('id').isInt({ min: 1 })], validateRequest, scheduledGuards, reports.runScheduledNow);
router.get('/scheduled/:id/result', [param('id').isInt({ min: 1 })], validateRequest, scheduledGuards, reports.getScheduledResult);

module.exports = router;
