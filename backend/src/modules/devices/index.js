const devicesRoutes = require('./devices.routes');
const discovery = require('./discovery.service');
const logger = require('../../shared/utils/logger');

// FEATURE: بدء المجدول التلقائي لجلب الأجهزة من MikroTik عند إقلاع الخادم
// الفترة تُقرأ من app_settings (الافتراضي 5s، off = موقفة) — لا يعمل في بيئة الاختبار
if (process.env.NODE_ENV !== 'test') {
    discovery.startScheduler().catch((e) =>
        logger.warn('[Discovery] تعذر بدء مجدول المزامنة:', e.message)
    );
}

module.exports = { devicesRoutes };
