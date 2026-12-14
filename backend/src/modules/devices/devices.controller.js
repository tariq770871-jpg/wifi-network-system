/**
 * Devices Controller - وحدة الأجهزة مع دمج MikroTik
 */
const { success, error, respondError } = require('../../shared/utils/response');
const devicesService = require('./devices.service');
const { scheduleCoordinateCache } = require('../map-tiles/map-tiles.service');
const { emitToRoles } = require('../../shared/realtime');
const { evaluateAll: evaluateAllRoutes } = require('../network-routes/network-routes.service');
const { isValidTarget } = require('./ping.service');

const DEVICE_TYPES = ['router', 'switch', 'access_point', 'antenna', 'other'];
// حالة الاتصال الحقيقية فقط — الصيانة تُدار بعَلم maintenance_at منفصل
const DEVICE_STATUSES = ['online', 'offline'];
const COORDINATE_SOURCES = ['gps', 'manual', 'mikrotik', 'suggestion'];
// FEATURE: فلاتر عرض الأجهزة حسب حالة الاكتشاف من MikroTik
const DEVICE_FILTERS = ['active', 'offline_24h', 'offline_gt_24h', 'offline_today', 'maintenance_today', 'home_devices', 'external_devices', 'installed_this_month', 'pending_approval', 'duplicates'];
// MAC: تنسيقات Accepted: AA:BB:CC:DD:EE:FF أو AA-BB-CC-DD-EE-FF
const MAC_RE = /^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$/;
const PHONE_RE = /^[0-9+\-\s()]{5,30}$/;

// FEATURE: أي تغيير في عضوية/حالة الجهاز قد يغيّر حالة المسار — نُحدّث المسارات فوراً
const refreshRoutesAfterDeviceChange = () => { evaluateAllRoutes().catch(() => {}); };

/** GET /api/devices (paginated: ?page=1&limit=20&status=&device_type=&coordinate_source=&search=) */
const listDevices = async (req, res) => {
    try {
        const { status, device_type, coordinate_source } = req.query;
        if (status && !DEVICE_STATUSES.includes(status)) {
            return error(res, req.t('DEVICE_STATUS_INVALID'), 400);
        }
        if (device_type && !DEVICE_TYPES.includes(device_type)) {
            return error(res, req.t('DEVICE_TYPE_INVALID'), 400);
        }
        if (coordinate_source && !COORDINATE_SOURCES.includes(coordinate_source)) {
            return error(res, 'مصدر الإحداثية غير صالح (gps/manual/mikrotik/suggestion)', 400);
        }
        // FEATURE: تحقق فلتر عرض الأجهزة (الشغالة / المنقطعة خلال 24 ساعة / أكثر)
        if (req.query.device_filter && !DEVICE_FILTERS.includes(req.query.device_filter)) {
            return error(res, 'فلتر عرض الأجهزة غير صالح (active/offline_24h/offline_gt_24h/offline_today/maintenance_today/home_devices/external_devices/installed_this_month/pending_approval/duplicates)', 400);
        }
        if (req.query.approval_status && !['pending', 'approved'].includes(String(req.query.approval_status))) {
            return error(res, 'حالة الموافقة غير صالحة (pending/approved)', 400);
        }
        if (req.query.search && String(req.query.search).length > 100) {
            return error(res, 'نص البحث طويل جداً (الحد 100 حرف)', 400);
        }
        // FEATURE: تحقق معرف الشبكة في فلترة الأجهزة
        if (req.query.site_id && !Number.isInteger(Number(req.query.site_id))) {
            return error(res, 'معرف الشبكة غير صالح', 400);
        }
        // FEATURE: فلتر المسار — رقمي أو none للأجهزة غير المُسندة
        if (req.query.route_id && req.query.route_id !== 'none' && !/^\d+$/.test(String(req.query.route_id))) {
            return error(res, 'معرف المسار غير صالح', 400);
        }
        const devices = await devicesService.listDevices(req.query);
        success(res, devices, req.t('DEVICES_FETCHED'));
    } catch (err) {
        respondError(req, res, err);
    }
};

/** FEATURE: GET /api/devices/pending-approval/count — عدّاد الأجهزة المعلّقة (طلب خفيف للمدير/الدعم) */
const getPendingApprovalCount = async (req, res) => {
    try {
        const count = await devicesService.countPendingApproval();
        success(res, { count }, 'تم جلب عدّاد الأجهزة بانتظار الموافقة');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** FEATURE: GET /api/devices/monthly-installs/count?site_id=N — عدّاد التركيب هذا الشهر (طلب خفيف) */
const getMonthlyInstallsCount = async (req, res) => {
    try {
        if (req.query.site_id && !Number.isInteger(Number(req.query.site_id))) {
            return error(res, 'معرف الشبكة غير صالح', 400);
        }
        const count = await devicesService.countInstalledThisMonth(req.query.site_id);
        success(res, { count }, 'تم جلب عدّاد التركيبات هذا الشهر');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** GET /api/devices/:id */
const getDevice = async (req, res) => {
    try {
        const device = await devicesService.getDevice(req.params.id);
        if (!device) return error(res, req.t('NOT_FOUND'), 404);
        success(res, device, 'تم جلب الجهاز بنجاح');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** تحقق مشترك من حقول بيانات الجهاز الموسعة — يُرجع رسالة الخطأ أو null */
function validateDeviceFields({ device_number, visible_network_number, customer_name, customer_phone,
                                location_address, mac_address, coordinate_source, gps_accuracy,
                                accessories, cable_length_m,
                                installed_at, installed_by, location_lat, location_lng }) {
    if (device_number != null && String(device_number).trim().length > 100) {
        return 'رقم الجهاز طويل جداً (الحد 100 حرف)';
    }
    if (visible_network_number != null && String(visible_network_number).trim().length > 100) {
        return 'رقم الشبكة الظاهرة طويل جداً (الحد 100 حرف)';
    }
    if (customer_name != null && String(customer_name).trim().length > 150) {
        return 'اسم العميل طويل جداً (الحد 150 حرف)';
    }
    if (customer_phone != null && String(customer_phone).trim() !== '' && !PHONE_RE.test(String(customer_phone).trim())) {
        return 'رقم تلفون العميل غير صالح';
    }
    if (location_address != null && String(location_address).trim().length > 500) {
        return 'العنوان طويل جداً (الحد 500 حرف)';
    }
    if (mac_address !== undefined && mac_address !== null && mac_address !== '' && !MAC_RE.test(mac_address)) {
        return 'عنوان MAC غير صالح — الصيغة المطلوبة AA:BB:CC:DD:EE:FF';
    }
    if (coordinate_source !== undefined && coordinate_source !== null && !COORDINATE_SOURCES.includes(coordinate_source)) {
        return 'مصدر الإحداثية غير صالح (gps/manual/mikrotik/suggestion)';
    }
    if (gps_accuracy !== undefined && gps_accuracy !== null && (!Number.isFinite(Number(gps_accuracy)) || Number(gps_accuracy) < 0 || Number(gps_accuracy) > 100000)) {
        return 'دقة GPS غير صالحة (بال أمتتر، 0 - 100000)';
    }
    if (accessories != null && String(accessories).trim().length > 500) {
        return 'توابع الجهاز طويلة جداً (الحد 500 حرف)';
    }
    if (cable_length_m !== undefined && cable_length_m !== null && cable_length_m !== '' && (!Number.isFinite(Number(cable_length_m)) || Number(cable_length_m) < 0 || Number(cable_length_m) > 100000)) {
        return 'طول السلك غير صالح (بالأمتار، 0 - 100000)';
    }
    if (installed_at !== undefined && installed_at !== null && installed_at !== '' && Number.isNaN(Date.parse(installed_at))) {
        return 'تاريخ التركيب غير صالح';
    }
    if (installed_by !== undefined && installed_by !== null && installed_by !== '' && !Number.isInteger(Number(installed_by))) {
        return 'معرّف الفني المركّب غير صالح';
    }
    if (location_lat !== undefined && location_lat !== null && (Number(location_lat) < -90 || Number(location_lat) > 90)) {
        return 'خط العرض خارج النطاق المسموح (-90 إلى 90)';
    }
    if (location_lng !== undefined && location_lng !== null && (Number(location_lng) < -180 || Number(location_lng) > 180)) {
        return 'خط الطول خارج النطاق المسموح (-180 إلى 180)';
    }
    return null;
}

/** POST /api/devices */
const MIKROTIK_MODES = ['api', 'ssh'];
const createDevice = async (req, res) => {
    try {
        const { name, device_number, visible_network_number, customer_name, customer_phone,
                device_type, model, manufacturer, serial_number, mac_address,
                ip_address, location_lat, location_lng, location_address,
                coordinate_source, gps_accuracy, accessories, cable_length_m, installed_at, installed_by, status,
                site_id, route_id, is_external_device, is_mikrotik_linked,
                mikrotik_username, mikrotik_api_port, mikrotik_mode,
                mikrotik_password, notes, device_photo_data, customer_id_photo_data, is_home_device } = req.body;

        const finalName = String(name || device_number || '').trim();
        if (!finalName) {
            return error(res, req.t('DEVICE_NAME_REQUIRED'), 400);
        }
        if (device_type && !DEVICE_TYPES.includes(device_type)) {
            return error(res, req.t('DEVICE_TYPE_INVALID'), 400);
        }
        if (status && !DEVICE_STATUSES.includes(status)) {
            return error(res, req.t('DEVICE_STATUS_INVALID'), 400);
        }
        if (is_mikrotik_linked && !ip_address) {
            return error(res, req.t('DEVICE_IP_REQUIRED_FOR_MIKROTIK'), 400);
        }
        if (mikrotik_mode !== undefined && mikrotik_mode !== null && !MIKROTIK_MODES.includes(mikrotik_mode)) {
            return error(res, 'وضع الاتصال بالراوتر غير صالح (القيم المسموحة: api أو ssh)', 400);
        }
        const fieldError = validateDeviceFields({ device_number, visible_network_number, customer_name,
            customer_phone, location_address, mac_address, coordinate_source, gps_accuracy, accessories, cable_length_m,
            installed_at, installed_by, location_lat, location_lng });
        if (fieldError) return error(res, fieldError, 400);
        // صور اختيارية (Data URL مضغوط من الواجهة) - حد حجم لحماية السيرفر
        const MAX_PHOTO_LEN = 2_800_000; // ~2MB base64 payload
        for (const [k, v] of [['صورة الجهاز', device_photo_data], ['صورة هوية العميل', customer_id_photo_data]]) {
            if (v === undefined || v === null || v === '') continue;
            if (typeof v !== 'string' || !v.startsWith('data:image/')) return error(res, k + ' غير صالحة', 400);
            if (v.length > MAX_PHOTO_LEN) return error(res, k + ' كبيرة جداً (الحد 2MB تقريباً)', 400);
        }
        if (route_id !== undefined && route_id !== null && route_id !== '' && !/^\d+$/.test(String(route_id))) {
            return error(res, 'معرف المسار غير صالح', 400);
        }

        const device = await devicesService.createDevice({
            name: finalName,
            device_number: device_number ? String(device_number).trim() : null,
            visible_network_number: visible_network_number ? String(visible_network_number).trim() : null,
            customer_name: customer_name ? String(customer_name).trim() : null,
            customer_phone: customer_phone ? String(customer_phone).trim() : null,
            device_type,
            model: model ? String(model).trim() : null,
            manufacturer: manufacturer ? String(manufacturer).trim() : null,
            serial_number: serial_number ? String(serial_number).trim() : null,
            mac_address: mac_address ? String(mac_address).trim() : null,
            ip_address,
            location_lat: location_lat ?? null,
            location_lng: location_lng ?? null,
            location_address: location_address ? String(location_address).trim() : null,
            coordinate_source,
            gps_accuracy: gps_accuracy ?? null,
            accessories: accessories ? String(accessories).trim() || null : null,
            cable_length_m: cable_length_m == null || cable_length_m === '' ? null : Number(cable_length_m),
            // تاريخ التركيب تلقائي دائماً ما لم يُرسل صراحةً (توافق مع التعديل)
            installed_at: installed_at || new Date().toISOString(),
            installed_by: installed_by || req.user.id,
            status,
            site_id: site_id || null,
            route_id: route_id || null,
            // أُزيل تصنيف «داخلي»: false/غياب التصنيف يُحفظان بلا تحديد، وtrue فقط يعني خارجي
            is_external_device: is_external_device === true ? true : null,
            is_mikrotik_linked,
            mikrotik_username,
            mikrotik_api_port,
            mikrotik_mode,
            mikrotik_password,
            notes,
            device_photo_data: device_photo_data || null,
            customer_id_photo_data: customer_id_photo_data || null,
            is_home_device: is_home_device === true,
            created_by: req.user.id,
            created_by_role: req.user.role,
        });
        if (device?.location_lat != null && device?.location_lng != null) {
            scheduleCoordinateCache({ lat: device.location_lat, lng: device.location_lng });
        }
        if (device?.approval_status === 'pending') {
            emitToRoles('device:approval-requested', {
                id: device?.id,
                name: device?.name,
                site_id: device?.site_id,
                created_by: req.user.id,
                message: `جهاز جديد بانتظار الموافقة: ${device?.name || 'جهاز'} — أضافه ${req.user.full_name || req.user.username || 'فني'}`,
            }, ['admin', 'support']);
        } else {
            emitToRoles('device:created', {
                id: device?.id,
                name: device?.name,
                site_id: device?.site_id,
                message: `تمت إضافة جهاز جديد: ${device?.name || 'جهاز'}`,
            });
        }
        if (device?.route_id != null) refreshRoutesAfterDeviceChange();
        success(res, device, req.t('DEVICE_CREATED'), 201);
    } catch (err) {
        respondError(req, res, err);
    }
};

/** PUT /api/devices/:id */
const updateDevice = async (req, res) => {
    try {
        const fields = req.body;
        if (fields.name !== undefined && !String(fields.name).trim()) {
            return error(res, req.t('DEVICE_NAME_EMPTY'), 400);
        }
        if (fields.device_type && !DEVICE_TYPES.includes(fields.device_type)) {
            return error(res, req.t('DEVICE_TYPE_INVALID'), 400);
        }
        if (fields.status && !DEVICE_STATUSES.includes(fields.status)) {
            return error(res, req.t('DEVICE_STATUS_INVALID'), 400);
        }
        const fieldError = validateDeviceFields(fields);
        if (fieldError) return error(res, fieldError, 400);
        // FEATURE: توابع الجهاز وطول السلك — تطبيع الفراغ إلى null (مسح صريح عند التعديل)
        if (fields.accessories !== undefined) fields.accessories = fields.accessories ? String(fields.accessories).trim() || null : null;
        if (fields.cable_length_m !== undefined) fields.cable_length_m = fields.cable_length_m == null || fields.cable_length_m === '' ? null : Number(fields.cable_length_m);
        const MAX_PHOTO_LEN_U = 2_800_000;
        for (const [k, key] of [['صورة الجهاز', 'device_photo_data'], ['صورة هوية العميل', 'customer_id_photo_data']]) {
            const v = fields[key];
            if (v === undefined || v === null || v === '') continue;
            if (typeof v !== 'string' || !v.startsWith('data:image/')) return error(res, k + ' غير صالحة', 400);
            if (v.length > MAX_PHOTO_LEN_U) return error(res, k + ' كبيرة جداً (الحد 2MB تقريباً)', 400);
        }
        if (fields.mikrotik_mode !== undefined && fields.mikrotik_mode !== null && !['api', 'ssh'].includes(fields.mikrotik_mode)) {
            return error(res, 'وضع الاتصال بالراوتر غير صالح (القيم المسموحة: api أو ssh)', 400);
        }
        if (fields.route_id !== undefined && fields.route_id !== null && fields.route_id !== '' && !/^\d+$/.test(String(fields.route_id))) {
            return error(res, 'معرف المسار غير صالح', 400);
        }
        const device = await devicesService.updateDevice(req.params.id, fields);
        if (!device) return error(res, req.t('NOT_FOUND'), 404);
        if (device.location_lat != null && device.location_lng != null) {
            scheduleCoordinateCache({ lat: device.location_lat, lng: device.location_lng });
        }
        if (fields.status === 'offline' || fields.status === 'online') {
            emitToRoles(fields.status === 'offline' ? 'device:offline' : 'device:online', {
                id: device.id,
                name: device.name,
                site_id: device.site_id,
                message: fields.status === 'offline'
                    ? `جهاز طفي (انقطع عن الاتصال): ${device.name}`
                    : `جهاز عاد للاتصال: ${device.name}`,
            });
            // FEATURE: تحديث حالة المسارات بعد تغيير يدوي في حالة الجهاز
            refreshRoutesAfterDeviceChange();
        }
        if (fields.route_id !== undefined || fields.site_id !== undefined) refreshRoutesAfterDeviceChange();
        success(res, device, req.t('DEVICE_UPDATED'));
    } catch (err) {
        respondError(req, res, err);
    }
};

/** PUT /api/devices/bulk-route — نقل جماعي إلى مسار (أو إزالة الإسناد) — admin فقط */
/** PUT /api/devices/bulk-route ? نقل مجموعة أجهزة إلى مسار (admin) */
const bulkAssignBranch = async (req, res) => {
    try {
        const data = await devicesService.bulkAssignBranch(req.body.device_ids, req.body.branch_id);
        success(res, data, data.updated ? `تم نقل ${data.updated} جهاز للفرع` : 'لم يتم تحديث أي جهاز');
    } catch (err) {
        respondError(req, res, err);
    }
};

const bulkAssignRoute = async (req, res) => {
    try {
        const ids = Array.isArray(req.body.device_ids) ? req.body.device_ids : [];
        if (!ids.length || ids.length > 500) return error(res, 'يجب تحديد جهاز واحد على الأقل وبحد أقصى 500', 400);
        if (ids.some((id) => !/^\d+$/.test(String(id)))) return error(res, 'معرّفات الأجهزة غير صالحة', 400);
        const routeId = req.body.route_id;
        if (routeId !== undefined && routeId !== null && routeId !== '' && !/^\d+$/.test(String(routeId))) {
            return error(res, 'معرّف المسار غير صالح', 400);
        }
        const result = await devicesService.bulkAssignRoute(ids, routeId ?? null);
        refreshRoutesAfterDeviceChange();
        emitToRoles('device:bulk-route', {
            count: result.updated,
            route_id: routeId ?? null,
            message: `تم نقل ${result.updated} جهاز إلى المسار المحدد`,
        });
        success(res, result, `تم نقل ${result.updated} جهاز بنجاح`);
    } catch (err) {
        respondError(req, res, err);
    }
};

/** PUT /api/devices/bulk-site ? نقل مجموعة أجهزة إلى شبكة (admin) */
const bulkAssignSite = async (req, res) => {
    try {
        const ids = Array.isArray(req.body.device_ids) ? req.body.device_ids : [];
        if (!ids.length || ids.length > 500) return error(res, 'يجب تحديد جهاز واحد على الأقل وبحد أقصى 500', 400);
        if (ids.some((id) => !/^\d+$/.test(String(id)))) return error(res, 'معرّفات الأجهزة غير صالحة', 400);
        const siteId = req.body.site_id;
        if (siteId !== undefined && siteId !== null && siteId !== '' && !/^\d+$/.test(String(siteId))) {
            return error(res, 'معرّف الشبكة غير صالح', 400);
        }
        const result = await devicesService.bulkAssignSite(ids, siteId ?? null);
        refreshRoutesAfterDeviceChange();
        emitToRoles('device:bulk-site', {
            count: result.updated,
            site_id: siteId ?? null,
            message: `تم نقل ${result.updated} جهاز إلى الشبكة المحددة`,
        });
        success(res, result, `تم نقل ${result.updated} جهاز بنجاح`);
    } catch (err) {
        respondError(req, res, err);
    }
};

/** FEATURE: وضع تصنيف "منزلي" جماعي — admin فقط */
const bulkSetHome = async (req, res) => {
    try {
        const ids = Array.isArray(req.body.device_ids) ? req.body.device_ids : [];
        if (!ids.length || ids.length > 500) return error(res, 'يجب تحديد جهاز واحد على الأقل وبحد أقصى 500', 400);
        if (ids.some((id) => !/^\d+$/.test(String(id)))) return error(res, 'معرّفات الأجهزة غير صالحة', 400);
        const isHome = req.body.is_home;
        if (typeof isHome !== 'boolean') return error(res, 'قيمة التعيين غير صالحة — يجب أن تكون true أو false', 400);
        const result = await devicesService.bulkSetHome(ids, isHome, req.user.id);
        refreshRoutesAfterDeviceChange();
        emitToRoles('device:bulk-home', { count: result.updated, is_home: isHome, message: `تم تعيين ${result.updated} جهاز كمنزلي` });
        success(res, result, `تم تعيين ${result.updated} جهاز كمنزلي`);
    } catch (err) {
        respondError(req, res, err);
    }
};

/** FEATURE: وضع تصنيف "خارجي" جماعي — admin فقط */
const bulkSetExternal = async (req, res) => {
    try {
        const ids = Array.isArray(req.body.device_ids) ? req.body.device_ids : [];
        if (!ids.length || ids.length > 500) return error(res, 'يجب تحديد جهاز واحد على الأقل وبحد أقصى 500', 400);
        if (ids.some((id) => !/^\d+$/.test(String(id)))) return error(res, 'معرّفات الأجهزة غير صالحة', 400);
        const isExternal = req.body.is_external;
        if (typeof isExternal !== 'boolean') return error(res, 'قيمة التعيين غير صالحة — يجب أن تكون true أو false', 400);
        const result = await devicesService.bulkSetExternal(ids, isExternal, req.user.id);
        refreshRoutesAfterDeviceChange();
        emitToRoles('device:bulk-external', { count: result.updated, is_external: isExternal, message: `تم تعيين ${result.updated} جهاز كخارجي` });
        success(res, result, `تم تعيين ${result.updated} جهاز كخارجي`);
    } catch (err) {
        respondError(req, res, err);
    }
};

/** FEATURE: حذف جماعي — admin فقط */
const bulkDelete = async (req, res) => {
    try {
        const ids = Array.isArray(req.body.device_ids) ? req.body.device_ids : [];
        if (!ids.length || ids.length > 500) return error(res, 'يجب تحديد جهاز واحد على الأقل وبحد أقصى 500', 400);
        if (ids.some((id) => !/^\d+$/.test(String(id)))) return error(res, 'معرّفات الأجهزة غير صالحة', 400);
        const result = await devicesService.bulkDelete(ids);
        emitToRoles('device:bulk-delete', { count: result.deleted, message: `تم حذف ${result.deleted} جهازاً` });
        success(res, result, `تم حذف ${result.deleted} جهازاً`);
    } catch (err) {
        respondError(req, res, err);
    }
};

/** FEATURE: دمج جهازين (source يدمج بياناته في target) — admin فقط */
const bulkMerge = async (req, res) => {
    try {
        const ids = Array.isArray(req.body.device_ids) ? req.body.device_ids : [];
        if (!ids.length || ids.length > 2) return error(res, 'يجب تحديد جهازين للدمج', 400);
        if (ids.some((id) => !/^\d+$/.test(String(id)))) return error(res, 'معرّفات الأجهاز غير صالحة', 400);
        const result = await devicesService.bulkMerge(ids);
        refreshRoutesAfterDeviceChange();
        emitToRoles('device:bulk-merge', { count: 1, source_id: result.source_id, target_id: result.target_id, message: 'تم دمج جهازين بنجاح' });
        success(res, result, 'تم دمج الجهازين بنجاح');
    } catch (err) {
        respondError(req, res, err);
    }
};

const confirmMaintenance = async (req, res) => {
    try {
        const result = await devicesService.confirmMaintenance(req.params.id);
        if (result.notFound) return error(res, req.t('NOT_FOUND'), 404);
        if (result.alreadyConfirmed || result.notCandidate) {
            return error(res, 'الجهاز ليس مرشحاً لتأكيد الصيانة (منزلي أو خارج دورة الصيانة)', 409);
        }
        refreshRoutesAfterDeviceChange();
        success(res, result.device, 'تم تأكيد الصيانة');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** POST /api/devices/:id/ignore-maintenance — تجاهل مرشح الصيانة حتى انقطاع جديد (admin فقط على مستوى المسار) */
const ignoreMaintenance = async (req, res) => {
    try {
        const result = await devicesService.ignoreMaintenance(req.params.id);
        if (result.notFound) return error(res, req.t('NOT_FOUND'), 404);
        if (result.notCandidate) return error(res, 'الجهاز ليس مرشحاً لتأكيد الصيانة', 409);
        refreshRoutesAfterDeviceChange();
        success(res, result.device, result.unchanged
            ? 'الجهاز متجاهل بالفعل'
            : 'تم تجاهل طلب الصيانة — تعود الأزرار عند انقطاع جديد');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** PUT /api/devices/:id/home — تعيين/إلغاء تصنيف "جهاز منزلي" (admin فقط على مستوى المسار) */
const setHome = async (req, res) => {
    try {
        const result = await devicesService.setHomeStatus(req.params.id, req.body.is_home, req.user.id);
        if (result.notFound) return error(res, req.t('NOT_FOUND'), 404);
        refreshRoutesAfterDeviceChange();
        success(res, result.device, result.unchanged
            ? 'تصنيف الجهاز لم يتغير'
            : (req.body.is_home ? 'تم تعيين الجهاز كمنزلي — مستثنى من الصيانة الميدانية' : 'تم إلغاء تصنيف الجهاز المنزلي'));
    } catch (err) {
        respondError(req, res, err);
    }
};

/** PUT /api/devices/:id/external — تعيين/إلغاء تصنيف "جهاز خارجي" (admin فقط على مستوى المسار) */
const setExternal = async (req, res) => {
    try {
        if (typeof req.body.is_external !== 'boolean') {
            return error(res, 'قيمة التصنيف غير صالحة — يجب أن تكون true أو false', 400);
        }
        const result = await devicesService.setExternalStatus(req.params.id, req.body.is_external, req.user.id);
        if (result.notFound) return error(res, req.t('NOT_FOUND'), 404);
        success(res, result.device, result.unchanged
            ? 'تصنيف الجهاز لم يتغير'
            : (req.body.is_external ? 'تم تعيين الجهاز كخارجي' : 'تمت إزالة تصنيف الجهاز الخارجي'));
    } catch (err) {
        respondError(req, res, err);
    }
};

/** POST /api/devices/:id/resume — إتمام الصيانة وإعادة الجهاز إلى الحالة النشطة (admin فقط) */
const resumeMaintenance = async (req, res) => {
    try {
        const result = await devicesService.resumeFromMaintenance(req.params.id);
        if (result.notFound) return error(res, req.t('NOT_FOUND'), 404);
        if (result.notMaintenance) return error(res, 'الجهاز ليس قيد الصيانة', 409);
        refreshRoutesAfterDeviceChange();
        success(res, result.device, 'تم إتمام الصيانة — الجهاز نشط الآن');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** FEATURE: POST /api/devices/:id/approve — موافقة المدير/الدعم على جهاز فني */
const approveDevice = async (req, res) => {
    try {
        const result = await devicesService.reviewApproval(req.params.id, 'approve', req.user.id);
        if (result.notFound) return error(res, req.t('NOT_FOUND'), 404);
        if (result.notPending) return error(res, 'الجهاز ليس بانتظار الموافقة', 409);
        refreshRoutesAfterDeviceChange();
        emitToRoles('device:approval-reviewed', {
            id: result.device.id,
            name: result.device.name,
            action: 'approved',
            message: `تمت الموافقة على الجهاز: ${result.device.name}`,
        }, ['technician', 'admin', 'support']);
        success(res, result.device, 'تمت الموافقة على الجهاز');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** FEATURE: POST /api/devices/:id/reject — رفض الجهاز المعلّق يحذفه */
const rejectDevice = async (req, res) => {
    try {
        const result = await devicesService.reviewApproval(req.params.id, 'reject', req.user.id);
        if (result.notFound) return error(res, req.t('NOT_FOUND'), 404);
        if (result.notPending) return error(res, 'الجهاز ليس بانتظار الموافقة', 409);
        refreshRoutesAfterDeviceChange();
        emitToRoles('device:approval-reviewed', {
            id: result.deleted?.id,
            name: result.deleted?.name,
            action: 'rejected',
            reason: req.body.reason || null,
            message: `تم رفض الجهاز: ${result.deleted?.name || 'جهاز'}${req.body.reason ? ` — ${String(req.body.reason).trim()}` : ''}`,
        }, ['technician', 'admin', 'support']);
        success(res, result.deleted, 'تم رفض الجهاز وحذفه');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** DELETE /api/devices/:id */
const restoreDevice = async (req, res) => {
    try {
        const result = await devicesService.restoreDevice(req.params.id);
        if (!result) return error(res, req.t('NOT_FOUND'), 404);
        success(res, result, 'تم استرجاع الجهاز من سلة المهملات');
    } catch (err) {
        respondError(req, res, err);
    }
};

const permanentDeleteDevice = async (req, res) => {
    try {
        const result = await devicesService.permanentDeleteDevice(req.params.id);
        if (!result) return error(res, req.t('NOT_FOUND'), 404);
        success(res, null, 'تم حذف الجهاز نهائياً');
    } catch (err) {
        respondError(req, res, err);
    }
};

const listReview = async (req, res) => {
    try {
        const data = await devicesService.listDevices({ ...req.query, review: true });
        success(res, data);
    } catch (err) {
        respondError(req, res, err);
    }
};

const setReview = async (req, res) => {
    try {
        const inReview = req.body?.in_review !== false;
        const result = await devicesService.setDeviceReview(req.params.id, inReview);
        if (!result) return error(res, req.t('NOT_FOUND'), 404);
        success(res, result, inReview ? 'تم نقل الجهاز إلى المراجعة' : 'تم إخراج الجهاز من المراجعة');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** PUT /api/devices/bulk-review — نقل جماعي للمراجعة/إخراج منها (طلب واحد ذرّي) */
const bulkSetReview = async (req, res) => {
    try {
        const inReview = req.body?.in_review !== false;
        const data = await devicesService.bulkSetReview(req.body?.device_ids, inReview);
        success(res, data, inReview ? 'تم نقل الأجهزة إلى المراجعة' : 'تم إخراج الأجهزة من المراجعة');
    } catch (err) {
        respondError(req, res, err);
    }
};

const assignReview = async (req, res) => {
    try {
        const result = await devicesService.assignDeviceFromReview(req.params.id, {
            site_id: req.body?.site_id ?? null,
            route_id: req.body?.route_id ?? null,
            branch_id: req.body?.branch_id ?? null,
        });
        if (!result) return error(res, req.t('NOT_FOUND'), 404);
        success(res, result, 'تم إسناد الجهاز وإخراجه من المراجعة');
    } catch (err) {
        respondError(req, res, err);
    }
};

const listTrash = async (req, res) => {
    try {
        const data = await devicesService.listDevices({ ...req.query, trash: true });
        success(res, data);
    } catch (err) {
        respondError(req, res, err);
    }
};

const deleteDevice = async (req, res) => {
    try {
        const deleted = await devicesService.deleteDevice(req.params.id);
        if (!deleted) return error(res, req.t('NOT_FOUND'), 404);
        refreshRoutesAfterDeviceChange();
        success(res, deleted, 'تم حذف الجهاز بنجاح');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** POST /api/devices/:id/test - اختبار اتصال MikroTik */
const testDeviceConnection = async (req, res) => {
    try {
        const result = await devicesService.testDeviceConnection(req.params.id);
        if (result.notFound) return error(res, req.t('NOT_FOUND'), 404);
        refreshRoutesAfterDeviceChange();
        success(res, result, result.success ? 'الاتصال بجهاز MikroTik ناجح' : 'فشل الاتصال بجهاز MikroTik');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** GET /api/devices/:id/status - قراءة الموارد الحية */
const getDeviceStatus = async (req, res) => {
    try {
        const result = await devicesService.getDeviceResources(req.params.id);
        if (result.notFound) return error(res, req.t('NOT_FOUND'), 404);
        success(res, result, 'تم جلب حالة الجهاز');
    } catch (err) {
        respondError(req, res, err);
    }
};




/** GET /api/devices/ping/routers - قائمة الراوترات المتاحة لتنفيذ Ping (مثل Winbox) */
const listPingRouters = async (req, res) => {
    try {
        const discovery = require('./discovery.service');
        const routers = await discovery.getMikrotikRouters();
        const data = (routers || []).map(r => ({
            id: r.id,
            name: r.name,
            ip_address: r.ip_address,
            site_id: r.site_id || null,
            mikrotik_mode: r.mikrotik_mode || 'api',
            router_source: r.router_source || 'device',
        }));
        return success(res, data, 'تم جلب الراوترات');
    } catch (err) {
        respondError(req, res, err);
    }
};

function normalizePingTarget(raw) {
    const target = String(raw || '').trim();
    if (!target) return { error: 'الهدف مطلوب (IP أو اسم مضيف)' };
    if (!isValidTarget(target)) return { error: 'هدف غير صالح. استخدم IP أو اسم مضيف فقط' };
    return { target };
}

async function resolveRouterForPing({ routerId, routerSource, device }) {
    const discovery = require('./discovery.service');
    const routers = await discovery.getMikrotikRouters();
    if (!routers.length) return { error: 'لا يوجد راوتر MikroTik مرتبط بالنظام. اربط راوتر أولاً.', status: 400, routers: [] };

    if (routerId) {
        const r = routers.find(x => Number(x.id) === Number(routerId) && (!routerSource || String(x.router_source) === String(routerSource))) || routers.find(x => Number(x.id) === Number(routerId));
        if (!r) return { error: 'الراوتر المحدد غير موجود أو غير مرتبط بـ MikroTik', status: 400, routers };
        return { router: r, routers };
    }

    const discoveredFrom = String(device?.discovered_from || '').trim().toLowerCase();
    if (discoveredFrom) {
        const byIp = routers.find(r => String(r.ip_address || '').trim().toLowerCase() === discoveredFrom);
        if (byIp) return { router: byIp, routers };
    }

    if (routers.length === 1) return { router: routers[0], routers };

    return { error: 'تعذر تحديد الراوتر تلقائياً. اختر الراوتر لتنفيذ النبض/ ping', status: 400, routers, needsRouterSelection: true };
}

/** POST /api/devices/ping - Ping يدوي من الراوتر (Winbox-like) */
const pingTarget = async (req, res) => {
    try {
        const norm = normalizePingTarget(req.body?.target);
        if (norm.error) return error(res, norm.error, 400);

        const picked = await resolveRouterForPing({ routerId: req.body?.router_id, routerSource: req.body?.router_source, device: null });
        if (picked.error) return error(res, picked.error, picked.status || 400, { needs_router_selection: !!picked.needsRouterSelection, routers: (picked.routers || []).map(r => ({ id: r.id, name: r.name, ip_address: r.ip_address, router_source: r.router_source })) });

        const mikrotik = require('./mikrotik.service');
        const count = Math.min(300, Math.max(10, Number(req.body?.count) || 60));
        const result = await mikrotik.pingFromRouter(picked.router, norm.target, { count });
        return success(res, { ...result, source_mode: 'router', count_used: count }, result.reachable ? 'الهدف يستجيب للنبض (Ping)' : 'لا يوجد رد من الهدف');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** POST /api/devices/:id/ping - Ping لجهاز موجود من الراوتر (Winbox-like) */
const pingDevice = async (req, res) => {
    try {
        const device = await devicesService.getDevice(req.params.id);
        if (!device) return error(res, req.t('NOT_FOUND'), 404);
        const target = String(device.ip_address || '').trim();
        const norm = normalizePingTarget(target);
        if (norm.error) return error(res, device.ip_address ? norm.error : 'لا يوجد IP لهذا الجهاز', 400);

        const picked = await resolveRouterForPing({ routerId: req.body?.router_id, routerSource: req.body?.router_source, device });
        if (picked.error) return error(res, picked.error, picked.status || 400, { needs_router_selection: !!picked.needsRouterSelection, routers: (picked.routers || []).map(r => ({ id: r.id, name: r.name, ip_address: r.ip_address, router_source: r.router_source })) });

        const mikrotik = require('./mikrotik.service');
        const count = Math.min(300, Math.max(10, Number(req.body?.count) || 60));
        const result = await mikrotik.pingFromRouter(picked.router, norm.target, { count });
        return success(res, { ...result, device_id: device.id, device_name: device.name, source_mode: 'router', count_used: count }, result.reachable ? 'الجهاز يستجيب للنبض (Ping)' : 'لا يوجد رد من الجهاز');
    } catch (err) {
        respondError(req, res, err);
    }
};
module.exports = {
    listDevices,
    getPendingApprovalCount,
    getMonthlyInstallsCount,
    getDevice,
    createDevice,
    updateDevice,
    bulkAssignBranch,
    bulkAssignRoute,
    bulkAssignSite,
    bulkSetHome,
    bulkSetExternal,
    bulkDelete,
    bulkMerge,
    confirmMaintenance,
    ignoreMaintenance,
    setHome,
    setExternal,
    resumeMaintenance,
    approveDevice,
    rejectDevice,
    deleteDevice,
    restoreDevice,
    permanentDeleteDevice,
    listReview,
    setReview,
    bulkSetReview,
    assignReview,
    listTrash,
    testDeviceConnection,
    getDeviceStatus,
    listPingRouters,
    pingTarget,
    pingDevice,
};
