const express = require('express');
const router = express.Router();
const { body, param, query } = require('express-validator');
const { authenticate, authorize } = require('../../shared/middleware/auth');
const { validateRequest } = require('../../shared/middleware/validate');
const controller = require('./network-routes.controller');

router.use(authenticate);

const idCheck = [param('id').isInt({ min: 1 }).withMessage('معرف غير صالح')];

// القراءة: جميع الأدوار
router.get('/',
    [
        query('site_id').optional().isInt({ min: 1 }),
        query('status').optional().isIn(['healthy', 'partial_outage', 'full_outage']),
    ],
    validateRequest,
    controller.listRoutes
);

router.get('/:id', idCheck, validateRequest, controller.getRoute);

router.get('/:id/alerts',
    [param('id').isInt({ min: 1 }), query('limit').optional().isInt({ min: 1, max: 200 })],
    validateRequest,
    controller.getAlerts
);

// FEATURE: تقييم كل المسارات (أو مسار واحد) — يطبّق التأكيد قبل إصدار التنبيه
router.post('/evaluate',
    authorize('admin', 'support'),
    [body('route_id').optional({ values: 'null' }).isInt({ min: 1 })],
    validateRequest,
    controller.evaluate
);

// الكتابة: مدير ودعم فقط
const routeFields = [
    body('name').isString().trim().isLength({ min: 1, max: 120 }).withMessage('اسم المسار مطلوب'),
    body('site_id').optional({ values: 'null' }).isInt({ min: 1 }),
    body('anchor_device_id').optional({ values: 'null' }).isInt({ min: 1 }),
    body('outage_threshold_pct').optional({ values: 'null' }).isFloat({ min: 1, max: 100 }),
    body('confirm_cycles').optional({ values: 'null' }).isInt({ min: 2, max: 50 }),
    body('confirm_seconds').optional({ values: 'null' }).isInt({ min: 0, max: 3600 }),
    body('notes').optional({ values: 'null' }).isString().isLength({ max: 2000 }),
];

router.post('/', authorize('admin', 'support'), routeFields, validateRequest, controller.createRoute);

router.put('/:id',
    authorize('admin', 'support'),
    [
        param('id').isInt({ min: 1 }),
        body('name').optional().isString().trim().isLength({ min: 1, max: 120 }),
        body('site_id').optional({ values: 'null' }).isInt({ min: 1 }),
        body('anchor_device_id').optional({ values: 'null' }).isInt({ min: 1 }),
        body('outage_threshold_pct').optional({ values: 'null' }).isFloat({ min: 1, max: 100 }),
        body('confirm_cycles').optional({ values: 'null' }).isInt({ min: 2, max: 50 }),
        body('confirm_seconds').optional({ values: 'null' }).isInt({ min: 0, max: 3600 }),
        body('notes').optional({ values: 'null' }).isString().isLength({ max: 2000 }),
    ],
    validateRequest,
    controller.updateRoute
);

router.delete('/:id', authorize('admin'), idCheck, validateRequest, controller.deleteRoute);

module.exports = router;
