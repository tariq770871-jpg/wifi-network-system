/**
 * Sites Controller — الشبكات/المواقع (مجموعات العمل)
 */
const { success, error, respondError } = require('../../shared/utils/response');
const sitesService = require('./sites.service');

/** GET /api/sites — القائمة مع عدادات البلاغات والأجهزة */
const listSites = async (req, res) => {
    try {
        const sites = await sitesService.listSites(req.query, req.user.role);
        success(res, sites, 'تم جلب قائمة الشبكات');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** GET /api/sites/:id */
const getSite = async (req, res) => {
    try {
        const site = await sitesService.getSite(req.params.id, req.user.role);
        if (!site) return error(res, 'الشبكة غير موجودة', 404);
        success(res, site, 'تم جلب الشبكة');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** POST /api/sites — المدير فقط */
const createSite = async (req, res) => {
    try {
        const { name, mikrotik_enabled, mikrotik_host, mikrotik_password } = req.body;
        if (!name || !String(name).trim()) {
            return error(res, 'اسم الشبكة مطلوب', 400);
        }
        if (mikrotik_enabled === true) {
            if (!String(mikrotik_host || '').trim()) {
                return error(res, 'عنوان MikroTik مطلوب عند تفعيل الربط', 400);
            }
            if (!String(mikrotik_password || '').trim()) {
                return error(res, 'كلمة مرور MikroTik مطلوبة عند تفعيل الربط', 400);
            }
        }
        const site = await sitesService.createSite(
            { ...req.body, name: String(name).trim() },
            req.user.id
        );
        success(res, site, 'تم إنشاء الشبكة بنجاح', 201);
    } catch (err) {
        respondError(req, res, err);
    }
};

/** PUT /api/sites/:id — المدير فقط */
const updateSite = async (req, res) => {
    try {
        if (req.body.name !== undefined && !String(req.body.name).trim()) {
            return error(res, 'اسم الشبكة مطلوب', 400);
        }
        if (req.body.mikrotik_enabled === true) {
            const current = await sitesService.getSite(req.params.id, 'admin');
            if (!current) return error(res, 'الشبكة غير موجودة', 404);
            const host = req.body.mikrotik_host !== undefined ? req.body.mikrotik_host : current.mikrotik_host;
            if (!String(host || '').trim()) {
                return error(res, 'عنوان MikroTik مطلوب عند تفعيل الربط', 400);
            }
            if (!String(req.body.mikrotik_password || '').trim() && !current.mikrotik_has_password) {
                return error(res, 'كلمة مرور MikroTik مطلوبة عند تفعيل الربط', 400);
            }
        }
        const site = await sitesService.updateSite(req.params.id, req.body);
        if (!site) return error(res, 'الشبكة غير موجودة', 404);
        success(res, site, 'تم تحديث الشبكة');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** DELETE /api/sites/:id — المدير فقط (مرفوض 409 إذا الشبكة مرتبطة بعناصر) */
const deleteSite = async (req, res) => {
    try {
        const deleted = await sitesService.deleteSite(req.params.id);
        if (!deleted) return error(res, 'الشبكة غير موجودة', 404);
        success(res, deleted, 'تم حذف الشبكة');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** POST /api/sites/test-connection — اختبار بيانات MikroTik قبل/أثناء الحفظ (المدير فقط) */
const testSiteConnection = async (req, res) => {
    try {
        const result = await sitesService.testSiteConnection(req.body);
        if (result.notFound) return error(res, 'الشبكة غير موجودة', 404);
        success(res, result, result.success ? 'الاتصال بـ MikroTik ناجح' : 'فشل الاتصال بـ MikroTik');
    } catch (err) {
        respondError(req, res, err);
    }
};

module.exports = { listSites, getSite, createSite, updateSite, deleteSite, testSiteConnection };
