const express = require('express');
const router = express.Router();
const { body, param, query } = require('express-validator');
const { authenticate, authorize } = require('../../shared/middleware/auth');
const { validateRequest } = require('../../shared/middleware/validate');
const devices = require('./devices.controller');
const discovery = require('./discovery.controller');

// FEATURE: استقبال النيبرز بالدفع من الراوتر — يُسجَّل قبل authenticate (مصادقته بتوكن البيئة فقط)
router.post('/discovery/push',
    [
        body('router_host').optional().isString().trim().isLength({ max: 253 }).withMessage('router_host غير صالح'),
        body('router_name').optional().isString().trim().isLength({ max: 150 }).withMessage('router_name غير صالح'),
        body('neighbors').isArray({ max: 5000 }).withMessage('neighbors يجب أن تكون مصفوفة (حتى 5000)'),
        body('own_macs').optional().isArray({ max: 100 }).withMessage('own_macs يجب أن تكون مصفوفة'),
        body('complete').optional().isBoolean().withMessage('complete يجب أن تكون true/false'),
        body('count').optional({ values: 'null' }).isInt({ min: 0, max: 5000 }).withMessage('count غير صالح'),
        body('sent_at').optional({ values: 'null' }).isISO8601().withMessage('sent_at غير صالح'),
    ],
    validateRequest,
    discovery.pushNeighbors
);

// جميع المسارات التالية تتطلب مصادقة
router.use(authenticate);

// ─── FEATURE: اكتشاف الأجهزة من MikroTik (Neighbors فقط — لا الأكتيف ولا قوة الإشارة ولا ARP/DHCP) ───
// مهم: تُسجَّل قبل مسارات /:id كي لا يبتلعها معرّف الجهاز
// زر "جلب أجهزة MikroTik" في تبويب الأجهزة — admin فقط
router.post('/discovery/sync', authorize('admin'), discovery.runSync);
// حالة المزامنة (آخر جلب + الإعداد التلقائي) — كل الأدوار
router.get('/discovery/status', discovery.getStatus);
// ضبط فترة الجلب التلقائي (off | 5s | 10s | 15s | 30s | 1m | 3m | 5m | 10m | 30m | 1h) — admin فقط
router.put('/discovery/settings',
    [body('interval')
        .optional()
        .isIn(['off', '5s', '10s', '15s', '30s', '1m', '3m', '5m', '10m', '30m', '1h'])
        .withMessage('فترة الجلب غير صالحة — اختر: off, 5s, 10s, 15s, 30s, 1m, 3m, 5m, 10m, 30m, 1h')],
    validateRequest,
    authorize('admin'),
    discovery.updateSettings
);

// قائمة الراوترات المتاحة للنبض/Ping (Admin/Support)
router.get('/ping/routers', authorize('admin', 'support'), devices.listPingRouters);

// Ping يدوي من الراوتر (Winbox-like) (Admin/Support)
router.post('/ping',
    [
        body('target').isString().trim().notEmpty().withMessage('الهدف مطلوب').isLength({ max: 253 }).withMessage('الهدف طويل جدًا'),
        body('router_id').optional({ nullable: true }).isInt({ min: 1 }).withMessage('router_id غير صالح'),
        body('router_source').optional({ nullable: true }).isIn(['device', 'site']).withMessage('router_source غير صالح'),
        body('count').optional({ nullable: true }).isInt({ min: 10, max: 300 }).withMessage('count غير صالح (10-300)'),
    ],
    validateRequest,
    authorize('admin', 'support'),
    devices.pingTarget
);

// FEATURE: نقل جماعي للمراجعة بطلب واحد ذرّي — نفس صلاحية النقل الفردي (admin/support)
router.put('/bulk-review', authorize('admin', 'support'), [
    body('device_ids').isArray({ min: 1 }).withMessage('يجب تحديد جهاز واحد على الأقل'),
    body('device_ids.*').isInt({ min: 1 }),
    body('in_review').optional().isBoolean().withMessage('قيمة المراجعة يجب أن تكون true أو false'),
], validateRequest, devices.bulkSetReview);

router.put('/bulk-branch', authorize('admin'), [
    body('device_ids').isArray({ min: 1 }),
    body('device_ids.*').isInt({ min: 1 }),
    body('branch_id').optional({ values: 'null' }).isInt({ min: 1 }),
], validateRequest, devices.bulkAssignBranch);

// BUGFIX: مسار النقل الجماعي للمسارات كان غير مسجّل — الطلبات كانت تسقط على PUT /:id وترجع 400
router.put('/bulk-route', authorize('admin'), [
    body('device_ids').isArray({ min: 1 }).withMessage('يجب تحديد جهاز واحد على الأقل'),
    body('device_ids.*').isInt({ min: 1 }),
    body('route_id').optional({ values: 'null' }).isInt({ min: 1 }).withMessage('معرف المسار غير صالح'),
], validateRequest, devices.bulkAssignRoute);

router.post('/bulk-merge',
    [
        body('device_ids').isArray({ min: 2, max: 2 }).withMessage('يجب تحديد جهازين للدمج'),
    ],
    validateRequest,
    authorize('admin'),
    devices.bulkMerge
);
router.post('/:id/confirm-maintenance',
    [param('id').isInt({ min: 1 })],
    validateRequest,
    authorize('admin'),
    devices.confirmMaintenance
);
// FEATURE: تجاهل مرشح الصيانة — يُخفي الأزرار حتى انقطاع جديد — admin فقط
router.post('/:id/ignore-maintenance',
    [param('id').isInt({ min: 1 })],
    validateRequest,
    authorize('admin'),
    devices.ignoreMaintenance
);
// FEATURE: تعيين/إلغاء تصنيف "جهاز منزلي" (مستثنى من الصيانة الميدانية) — admin فقط
router.put('/:id/home',
    [param('id').isInt({ min: 1 }), body('is_home').isBoolean().toBoolean()],
    validateRequest,
    authorize('admin'),
    devices.setHome
);
// FEATURE: تعيين/إلغاء تصنيف "جهاز خارجي" — admin فقط
router.put('/:id/external',
    [param('id').isInt({ min: 1 }), body('is_external').isBoolean().toBoolean()],
    validateRequest,
    authorize('admin'),
    devices.setExternal
);
// Ping جهاز موجود بالنظام (Admin/Support)
router.post('/:id/ping',
    [
        param('id').isInt({ min: 1 }),
        body('router_id').optional({ nullable: true }).isInt({ min: 1 }).withMessage('router_id غير صالح'),
        body('router_source').optional({ nullable: true }).isIn(['device', 'site']).withMessage('router_source غير صالح'),
        body('count').optional({ nullable: true }).isInt({ min: 10, max: 300 }).withMessage('count غير صالح (10-300)'),
    ],
    validateRequest,
    authorize('admin', 'support'),
    devices.pingDevice
);

router.post('/:id/resume',
    [param('id').isInt({ min: 1 })],
    validateRequest,
    authorize('admin'),
    devices.resumeMaintenance
);

// القراءة: admin / support / technician
// مراجعة / قيد المراجعة (نقل يدوي)
router.get('/review', authorize('admin', 'support'), devices.listReview);
router.post('/:id/review', [param('id').isInt({ min: 1 }), body('in_review').optional().isBoolean()], validateRequest, authorize('admin', 'support'), devices.setReview);
// إسناد + خروج من المراجعة في خطوة واحدة (تبويب المراجعة)
router.put('/:id/review-assign',
    [
        param('id').isInt({ min: 1 }),
        body('site_id').optional({ values: 'falsy' }).isInt({ min: 1 }),
        body('route_id').optional({ values: 'falsy' }).isInt({ min: 1 }),
        body('branch_id').optional({ values: 'falsy' }).isInt({ min: 1 }),
    ],
    validateRequest,
    authorize('admin', 'support'),
    devices.assignReview
);

// سلة المهملات (Admin)
router.get('/trash', authorize('admin'), devices.listTrash);
router.post('/:id/restore', [param('id').isInt({ min: 1 })], validateRequest, authorize('admin'), devices.restoreDevice);
router.delete('/:id/permanent', [param('id').isInt({ min: 1 })], validateRequest, authorize('admin'), devices.permanentDeleteDevice);

router.get('/',
    [
        query('status').optional().isIn(['online', 'offline']),
        query('device_type').optional().isIn(['router', 'switch', 'access_point', 'antenna', 'other']),
        query('coordinate_source').optional().isIn(['gps', 'manual', 'mikrotik', 'suggestion']),
        query('has_location').optional().isBoolean().toBoolean(),
        // FEATURE: فلتر عرض الأجهزة — الشغالة / المنقطعة خلال 24 ساعة / المنقطعة أكثر / طفت اليوم / صيانة اليوم
        query('device_filter').optional().isIn(['active', 'offline_24h', 'offline_gt_24h', 'offline_today', 'maintenance_today', 'home_devices', 'external_devices', 'installed_this_month', 'pending_approval', 'duplicates']),
        query('approval_status').optional().isIn(['pending', 'approved']),
        // FEATURE: فلتر المسار — 'none' للأجهزة غير المُصنّفة
        query('route_id').optional().custom((val) => /^\d+$/.test(String(val)) || val === 'none').withMessage('معرف المسار غير صالح'),
        query('search').optional().isString().trim().isLength({ max: 100 }),
        // FEATURE: ترتيب تفاعلي — الحقول المسموحة فقط، والاتجاه asc/desc
        query('sort_by').optional().isIn(['name', 'ip', 'mac', 'status', 'last_seen', 'route']),
        query('sort_dir').optional().isIn(['asc', 'desc']),
        query('page').optional().isInt({ min: 1 }),
        // FEATURE: عرض كل الأجهزة المطابقة بلا سقف (?all=true) — يتجاوز الحدود السابقة 100/500
        query('all').optional().isBoolean().toBoolean(),
        query('limit').optional().isInt({ min: 1 }),
    ],
    validateRequest,
    devices.listDevices
);
// FEATURE: عدّاد خفيف للأجهزة بانتظار الموافقة — طلب COUNT فقط بلا حمولة
router.get('/pending-approval/count', validateRequest, devices.getPendingApprovalCount);
// FEATURE: عدّاد خفيف للمركّبة هذا الشهر — يُسجَّل قبل /:id، ويلتزم بشبكة المبدّل إن أُرسلت
router.get('/monthly-installs/count',
    [query('site_id').optional().isInt({ min: 1 }).withMessage('معرف الشبكة غير صالح')],
    validateRequest,
    devices.getMonthlyInstallsCount
);
router.get('/:id', [param('id').isInt({ min: 1 })], validateRequest, devices.getDevice);
router.get('/:id/status', [param('id').isInt({ min: 1 })], validateRequest, devices.getDeviceStatus);
router.post('/:id/test', [param('id').isInt({ min: 1 })], validateRequest, devices.testDeviceConnection);

// FEATURE: مراجعة أجهزة الفني — admin/support فقط (الرفض يحذف الجهاز المعلّق)
router.post('/:id/approve', [param('id').isInt({ min: 1 })], validateRequest, authorize('admin', 'support'), devices.approveDevice);
router.post('/:id/reject',
    [param('id').isInt({ min: 1 }), body('reason').optional({ values: 'falsy' }).isString().trim().isLength({ max: 500 }).withMessage('سبب الرفض طويل جداً')],
    validateRequest,
    authorize('admin', 'support'),
    devices.rejectDevice);

// الكتابة: admin فقط (الفني يستطيع إضافة جهاز يخضع للمراجعة)
router.post('/',
    [
        // الاسم يُشتق تلقائياً من رقم الجهاز في النموذج المبسّط — لا يُشترط إرساله صراحةً
        body('name').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }).withMessage('اسم الجهاز طويل جداً (الحد 100)'),
        body('device_number').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }).withMessage('رقم الجهاز طويل جداً'),
        body('visible_network_number').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }).withMessage('رقم الشبكة الظاهرة طويل جداً'),
        body('customer_name').optional({ values: 'falsy' }).isString().trim().isLength({ max: 150 }).withMessage('اسم العميل طويل جداً'),
        body('customer_phone').optional({ values: 'falsy' }).matches(/^[0-9+\-\s()]{5,30}$/).withMessage('رقم تلفون العميل غير صالح'),
        body('device_type').optional().isIn(['router', 'switch', 'access_point', 'antenna', 'other']).withMessage('نوع الجهاز غير صالح'),
        body('model').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }).withMessage('الموديل طويل جداً'),
        body('manufacturer').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }).withMessage('اسم المصنّع طويل جداً'),
        body('serial_number').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }).withMessage('الرقم التسلسلي طويل جداً'),
        body('mac_address').optional({ values: 'falsy' }).matches(/^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$/).withMessage('عنوان MAC غير صالح — الصيغة AA:BB:CC:DD:EE:FF'),
        body('ip_address').optional({ values: 'falsy' }).custom((val) => {
            const validator = require('validator');
            if (!validator.isIP(val) && !validator.isFQDN(val)) {
                throw new Error('عنوان IP أو رابط الوصول غير صالح (يقبل IP أو دومين مثل xxxx.sn.mynetname.net)');
            }
            return true;
        }),
        body('location_lat').optional({ values: 'null' }).isFloat({ min: -90, max: 90 }).withMessage('خط العرض بين -90 و 90'),
        body('location_lng').optional({ values: 'null' }).isFloat({ min: -180, max: 180 }).withMessage('خط الطول بين -180 و 180'),
        body('location_address').optional({ values: 'falsy' }).isString().trim().isLength({ max: 500 }).withMessage('العنوان طويل جداً'),
        // values: 'null' — النموذج يرسل null عند عدم اختيار موقع، بدونها isIn(null) يعطي "Invalid value"
        body('coordinate_source').optional({ values: 'null' }).isIn(['gps', 'manual', 'mikrotik', 'suggestion']).withMessage('مصدر الإحداثية غير صالح (gps/manual/mikrotik/suggestion)'),
        body('gps_accuracy').optional({ values: 'null' }).isFloat({ min: 0, max: 100000 }).withMessage('دقة GPS غير صالحة'),
        body('accessories').optional({ values: 'falsy' }).isString().trim().isLength({ max: 500 }).withMessage('توابع الجهاز طويلة جداً (الحد 500 حرف)'),
        body('cable_length_m').optional({ values: 'null' }).isFloat({ min: 0, max: 100000 }).withMessage('طول السلك غير صالح (بالأمتار)'),
        body('installed_at').optional({ values: 'falsy' }).isISO8601().withMessage('تاريخ التركيب غير صالح'),
        body('installed_by').optional({ values: 'falsy' }).isInt({ min: 1 }).withMessage('معرّف الفني غير صالح'),
        body('status').optional().isIn(['online', 'offline']).withMessage('الحالة غير صالحة'),
        // FEATURE: الشبكة/الموقع عند رفع جهاز جديد من الخريطة أو تبويب الأجهزة
        body('site_id').optional({ values: 'null' }).isInt({ min: 1 }).withMessage('الشبكة غير صالحة'),
        body('route_id').optional({ values: 'null' }).isInt({ min: 1 }).withMessage('المسار غير صالح'),
        body('is_external_device').optional({ values: 'null' }).isBoolean().withMessage('تصنيف الجهاز يجب أن يكون true أو false أو غير محدد'),
        body('is_mikrotik_linked').optional().isBoolean().withMessage('قيمة ربط MikroTik يجب أن تكون true أو false'),
        body('mikrotik_username').optional({ values: 'falsy' }).isString().trim().isLength({ max: 50 }).withMessage('مستخدم MikroTik طويل جداً'),
        body('mikrotik_api_port').optional({ values: 'null' }).isInt({ min: 1, max: 65535 }).withMessage('منفذ MikroTik بين 1 و 65535'),
        body('mikrotik_password').optional({ values: 'falsy' }).isString().isLength({ max: 200 }).withMessage('كلمة المرور طويلة جداً'),
        body('notes').optional({ values: 'falsy' }).isString().trim().isLength({ max: 2000 }).withMessage('الملاحظات طويلة جداً (الحد 2000)'),
    ],
    validateRequest,
    authorize('admin', 'technician'),
    devices.createDevice
);
router.put('/:id',
    [
        param('id').isInt({ min: 1 }),
        body('name').optional().trim().notEmpty().withMessage('اسم الجهاز لا يمكن أن يكون فارغاً').isLength({ max: 100 }).withMessage('اسم الجهاز طويل جداً'),
        body('device_number').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }).withMessage('رقم الجهاز طويل جداً'),
        body('visible_network_number').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }).withMessage('رقم الشبكة الظاهرة طويل جداً'),
        body('customer_name').optional({ values: 'falsy' }).isString().trim().isLength({ max: 150 }).withMessage('اسم العميل طويل جداً'),
        body('customer_phone').optional({ values: 'falsy' }).matches(/^[0-9+\-\s()]{5,30}$/).withMessage('رقم تلفون العميل غير صالح'),
        body('status').optional().isIn(['online', 'offline']).withMessage('الحالة غير صالحة'),
        body('device_type').optional().isIn(['router', 'switch', 'access_point', 'antenna', 'other']).withMessage('نوع الجهاز غير صالح'),
        body('model').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }).withMessage('الموديل طويل جداً'),
        body('manufacturer').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }).withMessage('اسم المصنّع طويل جداً'),
        body('serial_number').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }).withMessage('الرقم التسلسلي طويل جداً'),
        body('mac_address').optional({ values: 'falsy' }).matches(/^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$/).withMessage('عنوان MAC غير صالح'),
        body('ip_address').optional({ values: 'falsy' }).custom((val) => {
            const validator = require('validator');
            if (!validator.isIP(val) && !validator.isFQDN(val)) {
                throw new Error('عنوان IP أو رابط الوصول غير صالح (يقبل IP أو دومين مثل xxxx.sn.mynetname.net)');
            }
            return true;
        }),
        body('location_lat').optional({ values: 'null' }).isFloat({ min: -90, max: 90 }).withMessage('خط العرض بين -90 و 90'),
        body('location_lng').optional({ values: 'null' }).isFloat({ min: -180, max: 180 }).withMessage('خط الطول بين -180 و 180'),
        body('location_address').optional({ values: 'falsy' }).isString().trim().isLength({ max: 500 }).withMessage('العنوان طويل جداً'),
        // values: 'null' — "إزالة الموقع" في النموذج ترسل null لتفريغ الحقول عمداً
        body('coordinate_source').optional({ values: 'null' }).isIn(['gps', 'manual', 'mikrotik', 'suggestion']).withMessage('مصدر الإحداثية غير صالح'),
        body('gps_accuracy').optional({ values: 'null' }).isFloat({ min: 0, max: 100000 }).withMessage('دقة GPS غير صالحة'),
        body('accessories').optional({ values: 'falsy' }).isString().trim().isLength({ max: 500 }).withMessage('توابع الجهاز طويلة جداً (الحد 500 حرف)'),
        body('cable_length_m').optional({ values: 'null' }).isFloat({ min: 0, max: 100000 }).withMessage('طول السلك غير صالح (بالأمتار)'),
        body('installed_at').optional({ values: 'falsy' }).isISO8601().withMessage('تاريخ التركيب غير صالح'),
        body('installed_by').optional({ values: 'falsy' }).isInt({ min: 1 }).withMessage('معرّف الفني غير صالح'),
        body('site_id').optional({ values: 'null' }).isInt({ min: 1 }).withMessage('الشبكة غير صالحة'),
        body('route_id').optional({ values: 'null' }).isInt({ min: 1 }).withMessage('المسار غير صالح'),
        body('is_external_device').optional({ values: 'null' }).isBoolean().withMessage('تصنيف الجهاز يجب أن يكون true أو false أو غير محدد'),
        body('is_mikrotik_linked').optional().isBoolean().withMessage('قيمة ربط MikroTik يجب أن تكون true أو false'),
        body('mikrotik_password').optional({ values: 'falsy' }).isString().isLength({ max: 200 }).withMessage('كلمة المرور طويلة جداً'),
    ],
    validateRequest,
    authorize('admin'),
    devices.updateDevice
);
router.delete('/:id', [param('id').isInt({ min: 1 })], validateRequest, authorize('admin'), devices.deleteDevice);

module.exports = router;


