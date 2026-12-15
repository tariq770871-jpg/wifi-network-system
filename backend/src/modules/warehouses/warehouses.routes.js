const express = require('express');
const router = express.Router();
const { body, param, query } = require('express-validator');
const { authenticate, authorize } = require('../../shared/middleware/auth');
const { validateRequest } = require('../../shared/middleware/validate');
const warehouses = require('./warehouses.controller');

router.use(authenticate);

// القراءة: جميع الأدوار — الكتابة: المدير فقط
router.get('/items',
    [
        query('search').optional().isString().trim().isLength({ max: 100 }),
        query('include_inactive').optional().isIn(['true', 'false']),
    ],
    validateRequest,
    warehouses.listItems
);
router.post('/items',
    [
        body('name').trim().notEmpty().withMessage('اسم الصنف مطلوب').isLength({ max: 150 }).withMessage('اسم الصنف طويل جداً (الحد 150)'),
        body('unit').optional({ values: 'falsy' }).isString().trim().isLength({ max: 30 }).withMessage('وحدة الصنف طويلة جداً'),
        body('notes').optional({ values: 'null' }).isString().trim().isLength({ max: 2000 }).withMessage('الملاحظات طويلة جداً'),
    ],
    validateRequest,
    authorize('admin'),
    warehouses.createItem
);

router.get('/',
    [
        query('search').optional().isString().trim().isLength({ max: 100 }),
        query('include_inactive').optional().isIn(['true', 'false']),
    ],
    validateRequest,
    warehouses.listWarehouses
);
router.get('/:id',
    [param('id').isInt({ min: 1 }).withMessage('معرف غير صالح')],
    validateRequest,
    warehouses.getWarehouse
);

const warehouseFieldChecks = [
    body('name').optional().trim().notEmpty().withMessage('اسم المخزن مطلوب').isLength({ max: 150 }).withMessage('اسم المخزن طويل جداً (الحد 150)'),
    body('site_id').optional({ values: 'null' }).isInt({ min: 1 }).withMessage('الشبكة غير صالحة'),
    body('location_address').optional({ values: 'null' }).isString().trim().isLength({ max: 255 }).withMessage('العنوان طويل جداً'),
    body('manager_name').optional({ values: 'null' }).isString().trim().isLength({ max: 120 }).withMessage('اسم المسؤول طويل جداً'),
    body('manager_phone').optional({ values: 'null' }).isString().trim().isLength({ max: 30 }).withMessage('رقم هاتف المسؤول طويل جداً'),
    body('notes').optional({ values: 'null' }).isString().trim().isLength({ max: 2000 }).withMessage('الملاحظات طويلة جداً'),
    body('is_active').optional().isBoolean().withMessage('الحالة يجب أن تكون منطقية'),
];

router.post('/',
    warehouseFieldChecks,
    validateRequest,
    authorize('admin'),
    warehouses.createWarehouse
);
router.put('/:id',
    [param('id').isInt({ min: 1 }).withMessage('معرف غير صالح'), ...warehouseFieldChecks],
    validateRequest,
    authorize('admin'),
    warehouses.updateWarehouse
);
router.delete('/:id',
    [param('id').isInt({ min: 1 }).withMessage('معرف غير صالح')],
    validateRequest,
    authorize('admin'),
    warehouses.deleteWarehouse
);
router.post('/:id/movements',
    [
        param('id').isInt({ min: 1 }).withMessage('معرف غير صالح'),
        body('item_id').isInt({ min: 1 }).withMessage('الصنف مطلوب'),
        body('type').isIn(['in', 'out', 'adjust']).withMessage('نوع الحركة غير صالح (in/out/adjust)'),
        body('quantity').isFloat({ min: 0, max: 1000000000 }).withMessage('كمية غير صالحة'),
        body('note').optional({ values: 'null' }).isString().trim().isLength({ max: 500 }).withMessage('ملاحظة الحركة طويلة جداً'),
    ],
    validateRequest,
    authorize('admin'),
    warehouses.createMovement
);

module.exports = router;
