const express = require('express');
const router = express.Router();
const { body, param, query } = require('express-validator');
const { authenticate, authorize } = require('../../shared/middleware/auth');
const { validateRequest } = require('../../shared/middleware/validate');
const warehouses = require('./warehouses.controller');

router.use(authenticate);

// القراءة: جميع الأدوار — الكتابة: المدير فقط
router.put('/items/:id',
    [
        param('id').isInt({ min: 1 }).withMessage('معرف غير صالح'),
        body('name').optional().trim().notEmpty().withMessage('اسم الصنف مطلوب').isLength({ max: 150 }).withMessage('اسم الصنف طويل جداً (الحد 150)'),
        body('unit').optional({ values: 'falsy' }).isString().trim().isLength({ max: 30 }).withMessage('وحدة الصنف طويلة جداً'),
        body('unit_id').optional({ values: 'null' }).isInt({ min: 1 }).withMessage('الوحدة غير صالحة'),
        body('category_id').optional({ values: 'null' }).isInt({ min: 1 }).withMessage('الفرع التصنيفي غير صالح'),
        body('min_quantity').optional({ values: 'null' }).isFloat({ min: 0, max: 1000000000 }).withMessage('الحد الأدنى للكمية غير صالح'),
        body('is_active').optional().isBoolean().withMessage('الحالة يجب أن تكون منطقية'),
        body('notes').optional({ values: 'null' }).isString().trim().isLength({ max: 2000 }).withMessage('الملاحظات طويلة جداً'),
    ],
    validateRequest,
    authorize('admin'),
    warehouses.updateItem
);
router.post('/movements/:id/void',
    [
        param('id').isInt({ min: 1 }).withMessage('معرف غير صالح'),
        body('reason').optional({ values: 'null' }).isString().trim().isLength({ max: 500 }).withMessage('سبب الإلغاء طويل جداً'),
    ],
    validateRequest,
    authorize('admin'),
    warehouses.voidMovement
);
router.post('/:id/transfer',
    [
        param('id').isInt({ min: 1 }).withMessage('معرف غير صالح'),
        body('item_id').isInt({ min: 1 }).withMessage('الصنف مطلوب'),
        body('to_warehouse_id').isInt({ min: 1 }).withMessage('مخزن الوجهة مطلوب'),
        body('quantity').isFloat({ gt: 0, max: 1000000000 }).withMessage('كمية التحويل يجب أن تكون أكبر من صفر'),
        body('note').optional({ values: 'null' }).isString().trim().isLength({ max: 500 }).withMessage('ملاحظة التحويل طويلة جداً'),
    ],
    validateRequest,
    authorize('admin'),
    warehouses.transferStock
);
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
        body('category_id').optional({ values: 'null' }).isInt({ min: 1 }).withMessage('الفرع التصنيفي غير صالح'),
        body('unit_id').optional({ values: 'null' }).isInt({ min: 1 }).withMessage('الوحدة غير صالحة'),
        body('min_quantity').optional({ values: 'null' }).isFloat({ min: 0, max: 1000000000 }).withMessage('الحد الأدنى للكمية غير صالح'),
    ],
    validateRequest,
    authorize('admin'),
    warehouses.createItem
);

// وحدات القياس للأصناف (قطعة/متر/علبة...) — تُدار من المدير وتظهر في اختيار وحدة الصنف
router.get('/units',
    [query('include_inactive').optional().isIn(['true', 'false'])],
    validateRequest,
    warehouses.listUnits
);
router.post('/units',
    [
        body('name').trim().notEmpty().withMessage('اسم الوحدة مطلوب').isLength({ max: 50 }).withMessage('اسم الوحدة طويل جداً (الحد 50)'),
        body('sort_order').optional().isInt({ min: 0, max: 10000 }).withMessage('الترتيب غير صالح'),
    ],
    validateRequest,
    authorize('admin'),
    warehouses.createUnit
);
router.put('/units/:id',
    [
        param('id').isInt({ min: 1 }).withMessage('معرف غير صالح'),
        body('name').optional().trim().notEmpty().withMessage('اسم الوحدة مطلوب').isLength({ max: 50 }).withMessage('اسم الوحدة طويل جداً (الحد 50)'),
        body('is_active').optional().isBoolean().withMessage('الحالة يجب أن تكون منطقية'),
        body('sort_order').optional().isInt({ min: 0, max: 10000 }).withMessage('الترتيب غير صالح'),
    ],
    validateRequest,
    authorize('admin'),
    warehouses.updateUnit
);
router.delete('/units/:id',
    [param('id').isInt({ min: 1 }).withMessage('معرف غير صالح')],
    validateRequest,
    authorize('admin'),
    warehouses.archiveUnit
);

// شجرة التصنيفات: جذور ← فروع تُضاف يدويًا من الواجهة (الكتابة للمدير فقط)
router.get('/categories',
    [query('include_inactive').optional().isIn(['true', 'false'])],
    validateRequest,
    warehouses.listCategories
);
router.post('/categories',
    [
        body('name').trim().notEmpty().withMessage('اسم التصنيف مطلوب').isLength({ max: 120 }).withMessage('اسم التصنيف طويل جداً (الحد 120)'),
        body('parent_id').optional({ values: 'null' }).isInt({ min: 1 }).withMessage('التصنيف الأب غير صالح'),
        body('sort_order').optional().isInt({ min: 0, max: 10000 }).withMessage('الترتيب غير صالح'),
    ],
    validateRequest,
    authorize('admin'),
    warehouses.createCategory
);
router.put('/categories/:id',
    [
        param('id').isInt({ min: 1 }).withMessage('معرف غير صالح'),
        body('name').optional().trim().notEmpty().withMessage('اسم التصنيف مطلوب').isLength({ max: 120 }).withMessage('اسم التصنيف طويل جداً (الحد 120)'),
        body('is_active').optional().isBoolean().withMessage('الحالة يجب أن تكون منطقية'),
        body('sort_order').optional().isInt({ min: 0, max: 10000 }).withMessage('الترتيب غير صالح'),
    ],
    validateRequest,
    authorize('admin'),
    warehouses.updateCategory
);
router.delete('/categories/:id',
    [param('id').isInt({ min: 1 }).withMessage('معرف غير صالح')],
    validateRequest,
    authorize('admin'),
    warehouses.archiveCategory
);

// عهد الفنيين: تسليم (يخصم من المخزن) وإرجاع (يعيد للمخزن) — الكتابة للمدير فقط
router.get('/custody',
    [
        query('technician_id').optional().isInt({ min: 1 }),
        query('active').optional().isIn(['true', 'false']),
    ],
    validateRequest,
    warehouses.listCustody
);
router.post('/custody',
    [
        body('technician_id').isInt({ min: 1 }).withMessage('الفني مطلوب'),
        body('warehouse_id').isInt({ min: 1 }).withMessage('المخزن مطلوب'),
        body('item_id').isInt({ min: 1 }).withMessage('الصنف مطلوب'),
        body('quantity').isFloat({ gt: 0, max: 1000000000 }).withMessage('كمية العهدة يجب أن تكون أكبر من صفر'),
        body('notes').optional({ values: 'null' }).isString().trim().isLength({ max: 500 }).withMessage('ملاحظة العهدة طويلة جداً'),
    ],
    validateRequest,
    authorize('admin'),
    warehouses.issueCustody
);
router.post('/custody/:id/return',
    [param('id').isInt({ min: 1 }).withMessage('معرف غير صالح')],
    validateRequest,
    authorize('admin'),
    warehouses.returnCustody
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
        body('type').isIn(['in', 'out', 'adjust', 'damage']).withMessage('نوع الحركة غير صالح (in/out/adjust/damage)'),
        body('quantity').isFloat({ min: 0, max: 1000000000 }).withMessage('كمية غير صالحة'),
        body('note').optional({ values: 'null' }).isString().trim().isLength({ max: 500 }).withMessage('ملاحظة الحركة طويلة جداً'),
    ],
    validateRequest,
    authorize('admin'),
    warehouses.createMovement
);

module.exports = router;
