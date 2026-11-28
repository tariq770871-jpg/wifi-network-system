const express = require('express');
const router = express.Router();
const { body, param, query } = require('express-validator');
const { authenticate, authorize } = require('../../shared/middleware/auth');
const { validateRequest } = require('../../shared/middleware/validate');
const { getAll, getById, create, review, update, getMyRequests, delete: deletePoint } = require('./map-points.controller');

router.get('/',
    [
        query('status').optional().isIn(['pending', 'approved', 'rejected']),
        query('device_id').optional().isInt({ min: 1 }),
        query('site_id').optional().isInt({ min: 1 }),
        query('page').optional().isInt({ min: 1 }),
        query('limit').optional().isInt({ min: 1, max: 100 }),
    ],
    validateRequest,
    authenticate,
    getAll
);
router.get('/my-requests', authenticate, authorize('technician'), getMyRequests);
router.get('/:id', [param('id').isInt({ min: 1 })], validateRequest, authenticate, getById);
router.post('/',
    [
        body('name').optional({ values: 'falsy' }).trim().isLength({ max: 200 }),
        body('note').optional().isString().trim().isLength({ max: 2000 }),
        body('device_id').custom((value, { req }) => {
            const provided = value !== undefined && value !== null && value !== '';
            if (!provided && !(req.body.name || '').trim()) {
                throw new Error('اسم النقطة أو الجهاز مطلوب');
            }
            if (provided && (!Number.isInteger(Number(value)) || Number(value) < 1)) {
                throw new Error('معرّف الجهاز غير صالح');
            }
            return true;
        }),
        body('site_id').optional({ values: 'null' }).isInt({ min: 1 }),
        body('location_lat').isFloat({ min: -90, max: 90 }).withMessage('lat غير صالح'),
        body('location_lng').isFloat({ min: -180, max: 180 }).withMessage('lng غير صالح'),
    ],
    validateRequest,
    authenticate,
    authorize('technician', 'admin', 'support'),
    create
);
router.post('/:id/review',
    [
        param('id').isInt({ min: 1 }),
        body('status').isIn(['approved', 'rejected']).withMessage('قرار المراجعة غير صالح'),
    ],
    validateRequest,
    authenticate,
    authorize('admin', 'support'),
    review
);
// تعديل إحداثية معلّقة: صاحب المقترح أو جهة مخوّلة (الخدمة تتحقق من الملكية/الحالة)
router.put('/:id',
    [
        param('id').isInt({ min: 1 }),
        body('name').optional().trim().isLength({ max: 200 }),
        body('note').optional().isString().trim().isLength({ max: 2000 }),
        body('location_lat').optional().isFloat({ min: -90, max: 90 }).withMessage('lat غير صالح'),
        body('location_lng').optional().isFloat({ min: -180, max: 180 }).withMessage('lng غير صالح'),
        body('site_id').optional({ values: 'null' }).isInt({ min: 1 }).withMessage('الشبكة غير صالحة'),
    ],
    validateRequest,
    authenticate,
    authorize('technician', 'admin', 'support'),
    update
);
router.delete('/:id',
    [param('id').isInt({ min: 1 })],
    validateRequest,
    authenticate,
    authorize('technician', 'admin', 'support'),
    deletePoint
);

module.exports = router;
