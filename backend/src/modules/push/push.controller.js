/** Push Controller — مفاتيح الاشتراك وحفظه في قاعدة البيانات */
const { success, error, respondError } = require('../../shared/utils/response');
const pushService = require('./push.service');

/** GET /api/push/public-key — عام: المفتاح العام آمن ونحتاجه لطلب الإذن */
const publicKey = (req, res) => {
    const key = pushService.getPublicKey();
    if (!key) return error(res, 'الإشعارات غير مفعّلة على الخادم', 503);
    success(res, { publicKey: key });
};

/** GET /api/push/status — عدد أجهزة المستخدم المشتركة */
const status = async (req, res) => {
    try {
        success(res, await pushService.status(req.user.id));
    } catch (err) {
        respondError(req, res, err);
    }
};

/** POST /api/push/subscribe — حفظ اشتراك الجهاز (الهاتف/المتصفح) */
const subscribe = async (req, res) => {
    try {
        const result = await pushService.subscribe(req.user.id, req.body.subscription, req.body.device_label);
        success(res, result, 'تم تفعيل الإشعارات على هذا الجهاز');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** POST /api/push/unsubscribe — إيقاف الإشعارات على جهاز واحد أو كل الأجهزة */
const unsubscribe = async (req, res) => {
    try {
        const result = await pushService.unsubscribe(req.user.id, req.body.endpoint || null);
        success(res, result, 'تم إيقاف الإشعارات');
    } catch (err) {
        respondError(req, res, err);
    }
};

module.exports = { publicKey, status, subscribe, unsubscribe };
