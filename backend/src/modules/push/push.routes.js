const express = require('express');
const router = express.Router();
const { body } = require('express-validator');
const { authenticate } = require('../../shared/middleware/auth');
const { validateRequest } = require('../../shared/middleware/validate');
const push = require('./push.controller');

// المفتاح العام عام — لا كلمات مرور ولا مفاتيح خاصة في الواجهة
router.get('/public-key', push.publicKey);

router.use(authenticate);

router.get('/status', push.status);

router.post('/subscribe', [
    body('subscription.endpoint').isString().trim().notEmpty().withMessage('نقطة الإشعار مطلوبة'),
    body('subscription.keys.p256dh').isString().notEmpty().withMessage('مفتاح الإشعار غير صالح'),
    body('subscription.keys.auth').isString().notEmpty().withMessage('مفتاح الإشعار غير صالح'),
    body('device_label').optional({ values: 'falsy' }).isString().trim().isLength({ max: 120 }),
], validateRequest, push.subscribe);

router.post('/unsubscribe', [
    body('endpoint').optional({ values: 'falsy' }).isString().trim(),
], validateRequest, push.unsubscribe);

module.exports = router;
