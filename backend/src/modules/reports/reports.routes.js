const express = require('express');
const router = express.Router();
const { body, param } = require('express-validator');
const { authenticate, authorize } = require('../../shared/middleware/auth');
const { validateRequest } = require('../../shared/middleware/validate');
const reports = require('./reports.controller');

router.get('/dashboard', authenticate, reports.getDashboardStats);
router.get('/technicians', authenticate, authorize('admin', 'support'), reports.getTechnicianPerformance);
// جدول مهام الفنيين — كل الأدوار (الفني يرى مهامه فقط، النطاق يُفرض في المتحكم)
router.get('/technician-workload', authenticate, reports.getTechnicianWorkload);
router.get('/builder', authenticate, authorize('admin', 'support'), reports.buildReport);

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
