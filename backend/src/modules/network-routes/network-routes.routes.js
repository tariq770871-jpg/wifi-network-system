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


// Branches (فروع) — شبكة > مسار > فرع
router.get('/branches',
    [query('route_id').optional().isInt({ min: 1 }), query('site_id').optional().isInt({ min: 1 })],
    validateRequest,
    controller.listBranches
);
router.post('/branches', authorize('admin', 'support'), [
    body('route_id').isInt({ min: 1 }),
    body('name').isString().trim().isLength({ min: 1, max: 120 }),
    body('notes').optional({ values: 'null' }).isString().isLength({ max: 2000 }),
    body('is_active').optional().isBoolean(),
], validateRequest, controller.createBranch);
router.get('/branches/:id', [param('id').isInt({ min: 1 })], validateRequest, controller.getBranch);
router.put('/branches/:id', authorize('admin', 'support'), [
    param('id').isInt({ min: 1 }),
    body('route_id').optional().isInt({ min: 1 }),
    body('name').optional().isString().trim().isLength({ min: 1, max: 120 }),
    body('notes').optional({ values: 'null' }).isString().isLength({ max: 2000 }),
    body('is_active').optional().isBoolean(),
], validateRequest, controller.updateBranch);
router.delete('/branches/:id', authorize('admin'), [param('id').isInt({ min: 1 })], validateRequest, controller.deleteBranch);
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
