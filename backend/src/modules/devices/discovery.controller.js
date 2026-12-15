/**
 * Discovery Controller — نقاط النهاية لجلب الأجهزة من MikroTik
 * POST /api/devices/discovery/sync     → جلب الأجهزة الآن (admin)
 * GET  /api/devices/discovery/status   → آخر مزامنة + الإعداد التلقائي (كل الأدوار)
 * PUT  /api/devices/discovery/settings → ضبط فترة الجلب التلقائي (admin)
 */
const { success, error, respondError } = require('../../shared/utils/response');
const discovery = require('./discovery.service');

const INTERVAL_OPTIONS = [
    { value: 'off', label: 'متوقف (يدوي فقط)', minutes: 0, seconds: 0 },
    { value: '5s', label: 'كل 5 ثوانٍ', minutes: 0, seconds: 5 },
    { value: '10s', label: 'كل 10 ثوانٍ', minutes: 0, seconds: 10 },
    { value: '15s', label: 'كل 15 ثانية', minutes: 0, seconds: 15 },
    { value: '30s', label: 'كل 30 ثانية', minutes: 0, seconds: 30 },
    { value: '1m', label: 'كل دقيقة', minutes: 1, seconds: 60 },
    { value: '3m', label: 'كل 3 دقائق', minutes: 3, seconds: 180 },
    { value: '5m', label: 'كل 5 دقائق', minutes: 5, seconds: 300 },
    { value: '10m', label: 'كل 10 دقائق', minutes: 10, seconds: 600 },
    { value: '30m', label: 'كل نصف ساعة', minutes: 30, seconds: 1800 },
    { value: '1h', label: 'كل ساعة', minutes: 60, seconds: 3600 },
];

/** POST /api/devices/discovery/sync — المزامنة اليدوية (زر "جلب أجهزة MikroTik") */
const runSync = async (req, res) => {
    try {
        const result = await discovery.syncAllRouters('manual');
        if (result.busy) {
            return error(res, 'توجد مزامنة قيد التنفيذ حالياً — انتظر انتهاءها ثم أعد المحاولة', 409);
        }
        if (result.routers_total === 0) {
            return error(res, 'لا يوجد راوتر مرتبط بـ MikroTik — اربط الراوتر أولاً من تعديل الشبكة أو فعّل "ربط MikroTik" على الجهاز (IP + مستخدم + كلمة مرور + المنفذ المناسب)', 400);
        }
        const message = result.routers_failed > 0
            ? `تم الجلب من ${result.routers_ok} من ${result.routers_total} راوتر — بعض الراوترات لم تستجب`
            : `تم جلب ${result.seen_count} جهاز من ${result.routers_ok} راوتر`;
        success(res, result, message);
    } catch (err) {
        respondError(req, res, err);
    }
};

/** GET /api/devices/discovery/status — حالة المزامنة (تُعرض أسفل تبويب الأجهزة) */
const getStatus = async (req, res) => {
    try {
        success(res, await discovery.getDiscoveryStatus(), 'تم جلب حالة المزامنة');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** PUT /api/devices/discovery/settings — ضبط فترة الجلب التلقائي (off | 5s | 10s | 15s | 30s | 1m | 3m | 5m | 10m | 30m | 1h) */
const updateSettings = async (req, res) => {
    try {
        const value = await discovery.setAutoInterval(req.body.interval ?? req.body.interval_minutes);
        const preset = INTERVAL_OPTIONS.find((o) => o.value === value);
        success(res, {
            interval: value,
            interval_minutes: preset ? preset.minutes : 0,
            interval_seconds: preset ? preset.seconds : 0,
            label: preset ? preset.label : value,
        }, value === 'off' ? 'تم إيقاف الجلب التلقائي' : `تم ضبط الجلب التلقائي: ${preset.label}`);
    } catch (err) {
        respondError(req, res, err);
    }
};

/** POST /api/devices/discovery/push — استقبال قائمة النيبرز بالدفع من الراوتر (توكن خاص بكل راوتر، بلا جلسة مستخدم) */
const pushNeighbors = async (req, res) => {
    try {
        const { router_host, router_name, own_macs, neighbors, complete, count, sent_at } = req.body || {};
        if (!Array.isArray(neighbors)) {
            return error(res, 'قائمة neighbors مطلوبة (مصفوفة)', 400);
        }
        if (neighbors.length > 5000) {
            return error(res, 'قائمة neighbors كبيرة جداً (الحد 5000)', 400);
        }
        const result = await discovery.ingestPushedNeighbors({
            router_host, router_name, own_macs, neighbors, complete, count, sent_at,
            token: req.get('x-discovery-token'),
        });
        if (result.busy) {
            return error(res, 'توجد مزامنة قيد التنفيذ حالياً — أعد المحاولة بعد قليل', 409);
        }
        if (result.unknownRouter) {
            return error(res, 'الراوتر المرسل غير معروف — router_host يجب أن يطابق عنوان الشبكة المضبوط في النظام', 400);
        }
        if (result.unauthorized) {
            return error(res, 'توكن الدفع غير صالح لهذا الراوتر', 401);
        }
        if (result.replay) {
            return error(res, 'دفعة قديمة مرفوضة (أعيد إرسال لقطة سابقة)', 409);
        }
        if (result.invalid) {
            return error(res, 'بيانات الاستقبال ناقصة أو غير صالحة', 400);
        }
        success(res, result, `تم استلام قائمة النيبرز: ${result.seen_count} ظاهر، ${result.new_count} جديد، ${result.offline_count} انقطع`);
    } catch (err) {
        respondError(req, res, err);
    }
};

module.exports = { runSync, getStatus, updateSettings, pushNeighbors };
