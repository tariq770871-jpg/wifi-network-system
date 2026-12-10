const express = require('express');
const router = express.Router();
const { param, query } = require('express-validator');
const { authenticate, authorize } = require('../../shared/middleware/auth');
const { validateRequest } = require('../../shared/middleware/validate');
const { getAll, getById } = require('./audit.controller');

// SECURITY: سجل التدقيق للمدير فقط — يكشف من فعل ماذا ومن أي IP
router.get('/',
    [
        query('page').optional().isInt({ min: 1 }),
        query('limit').optional().isInt({ min: 1, max: 100 }),
        query('user_id').optional().isInt({ min: 1 }),
        query('status_code').optional().isInt({ min: 100, max: 599 }),
        query('status_class').optional().isIn(['1xx', '2xx', '3xx', '4xx', '5xx']),
        query('action').optional().isString().trim().isLength({ max: 80 }),
        query('entity_type').optional().isString().trim().isLength({ max: 50 }),
        query('search').optional().isString().trim().isLength({ max: 100 }),
        query('from').optional().isISO8601(),
        query('to').optional().isISO8601(),
    ],
    validateRequest,
    authenticate,
    authorize('admin'),
    getAll
);

router.get('/:id',
    [param('id').isInt({ min: 1 })],
    validateRequest,
    authenticate,
    authorize('admin'),
    getById
);

module.exports = router;
