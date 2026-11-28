const express = require('express');
const router = express.Router();
const { body, param } = require('express-validator');
const { authenticate, authorize } = require('../../shared/middleware/auth');
const { validateRequest } = require('../../shared/middleware/validate');
const { serveTile, cacheArea, cacheAll, getStatus } = require('./map-tiles.controller');

// الصور نفسها عامة: عناصر <img> الخاصة بـ Leaflet لا تستطيع إرسال رأس Authorization.
// لا توجد بيانات حساسة في البلاطات — مسارات التخزين/الاعتماد محمية أدناه.
router.get('/:layer/:z/:x/:y.png',
    [
        param('layer').isIn(['street', 'satellite', 'offline']),
        param('z').isInt({ min: 0, max: 22 }),
        param('x').isInt({ min: 0, max: 4194303 }),
        param('y').isInt({ min: 0, max: 4194303 }),
    ],
    validateRequest,
    serveTile
);

router.get('/status', authenticate, getStatus);

router.post('/cache-area',
    [
        body('lat').isFloat({ min: -90, max: 90 }),
        body('lng').isFloat({ min: -180, max: 180 }),
        body('radius_m').optional().isInt({ min: 100, max: 5000 }),
        body('layer').optional().isIn(['street', 'satellite']),
        body('zoom_min').optional().isInt({ min: 8, max: 18 }),
        body('zoom_max').optional().isInt({ min: 8, max: 18 }),
    ],
    validateRequest,
    authenticate,
    cacheArea
);

router.post('/cache-all', validateRequest, authenticate, authorize('admin', 'support'), cacheAll);

module.exports = router;
