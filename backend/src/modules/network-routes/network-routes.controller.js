/**
 * Network Routes Controller — مسارات الشبكة
 */
const { success, error, respondError } = require('../../shared/utils/response');
const service = require('./network-routes.service');

/** GET /api/network-routes */
const listRoutes = async (req, res) => {
    try {
        success(res, await service.listRoutes(req.query), 'تم جلب المسارات');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** GET /api/network-routes/:id */
const getRoute = async (req, res) => {
    try {
        const route = await service.getRoute(req.params.id);
        if (!route) return error(res, 'المسار غير موجود', 404);
        success(res, route, 'تم جلب المسار');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** POST /api/network-routes */
const createRoute = async (req, res) => {
    try {
        const route = await service.createRoute(req.body, req.user?.id);
        success(res, route, 'تم إنشاء المسار بنجاح', 201);
    } catch (err) {
        respondError(req, res, err);
    }
};

/** PUT /api/network-routes/:id */
const updateRoute = async (req, res) => {
    try {
        const route = await service.updateRoute(req.params.id, req.body);
        if (!route) return error(res, 'المسار غير موجود', 404);
        success(res, route, 'تم تعديل المسار بنجاح');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** DELETE /api/network-routes/:id */
const deleteRoute = async (req, res) => {
    try {
        if (!await service.deleteRoute(req.params.id)) return error(res, 'المسار غير موجود', 404);
        success(res, null, 'تم حذف المسار بنجاح');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** GET /api/network-routes/:id/alerts — سجل التنبيهات المرتبط بالمسار */
const getAlerts = async (req, res) => {
    try {
        if (!await service.getRoute(req.params.id)) return error(res, 'المسار غير موجود', 404);
        success(res, await service.getAlerts(req.params.id, req.query.limit), 'تم جلب تنبيهات المسار');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** POST /api/network-routes/evaluate — تقييم فوري لكل المسارات (مدير/دعم) */
const evaluate = async (req, res) => {
    try {
        if (req.body?.route_id) {
            const result = await service.evaluateRoute(req.body.route_id);
            if (!result) return error(res, 'المسار غير موجود', 404);
            return success(res, result, 'تم تقييم المسار');
        }
        success(res, await service.evaluateAll(), 'تم تقييم المسارات');
    } catch (err) {
        respondError(req, res, err);
    }
};



const listBranches = async (req, res) => {
    try { success(res, await service.listBranches(req.query), 'تم جلب الفروع'); }
    catch (err) { respondError(req, res, err); }
};
const getBranch = async (req, res) => {
    try {
        const row = await service.getBranch(req.params.id);
        if (!row) return error(res, 'الفرع غير موجود', 404);
        success(res, row, 'تم جلب الفرع');
    } catch (err) { respondError(req, res, err); }
};
const createBranch = async (req, res) => {
    try { success(res, await service.createBranch(req.body, req.user?.id), 'تم إنشاء الفرع', 201); }
    catch (err) { respondError(req, res, err); }
};
const updateBranch = async (req, res) => {
    try {
        const row = await service.updateBranch(req.params.id, req.body);
        if (!row) return error(res, 'الفرع غير موجود', 404);
        success(res, row, 'تم تحديث الفرع');
    } catch (err) { respondError(req, res, err); }
};
const deleteBranch = async (req, res) => {
    try {
        if (!await service.deleteBranch(req.params.id)) return error(res, 'الفرع غير موجود', 404);
        success(res, null, 'تم حذف الفرع');
    } catch (err) { respondError(req, res, err); }
};
module.exports = {
    listRoutes, getRoute, createRoute, updateRoute, deleteRoute, getAlerts, evaluate,
    listBranches, getBranch, createBranch, updateBranch, deleteBranch,
};
