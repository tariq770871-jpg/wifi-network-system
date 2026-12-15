/**
 * Warehouses Controller — المخازن والجرد (أصناف + حركات)
 * القراءة لكل الأدوار — الكتابة للمدير فقط (مفروضة في المسارات).
 */
const { success, error, respondError } = require('../../shared/utils/response');
const warehousesService = require('./warehouses.service');

/** GET /api/warehouses — قائمة المخازن مع ملخصات الكميات */
const listWarehouses = async (req, res) => {
    try {
        success(res, await warehousesService.listWarehouses(req.query), 'تم جلب المخازن');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** GET /api/warehouses/:id — مخزن + مخزونه الحالي + آخر حركاته */
const getWarehouse = async (req, res) => {
    try {
        const warehouse = await warehousesService.getWarehouse(req.params.id);
        if (!warehouse) return error(res, 'المخزن غير موجود', 404);
        success(res, warehouse, 'تم جلب المخزن');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** POST /api/warehouses — المدير فقط */
const createWarehouse = async (req, res) => {
    try {
        if (!String(req.body?.name || '').trim()) return error(res, 'اسم المخزن مطلوب', 400);
        const warehouse = await warehousesService.createWarehouse(req.body, req.user.id);
        success(res, warehouse, 'تم إنشاء المخزن بنجاح', 201);
    } catch (err) {
        respondError(req, res, err);
    }
};

/** PUT /api/warehouses/:id — المدير فقط */
const updateWarehouse = async (req, res) => {
    try {
        if (req.body?.name !== undefined && !String(req.body.name).trim()) {
            return error(res, 'اسم المخزن مطلوب', 400);
        }
        const warehouse = await warehousesService.updateWarehouse(req.params.id, req.body);
        if (!warehouse) return error(res, 'المخزن غير موجود', 404);
        success(res, warehouse, 'تم تحديث المخزن');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** DELETE /api/warehouses/:id — المدير فقط (يُؤرشَف إذا له حركات) */
const deleteWarehouse = async (req, res) => {
    try {
        const deleted = await warehousesService.deleteWarehouse(req.params.id);
        if (!deleted) return error(res, 'المخزن غير موجود', 404);
        success(res, deleted, deleted.archived ? 'تمت أرشفة المخزن (له حركات سابقة)' : 'تم حذف المخزن');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** GET /api/warehouses/items — كتالوج الأصناف */
const listItems = async (req, res) => {
    try {
        success(res, await warehousesService.listItems(req.query), 'تم جلب الأصناف');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** POST /api/warehouses/items — المدير فقط */
const createItem = async (req, res) => {
    try {
        if (!String(req.body?.name || '').trim()) return error(res, 'اسم الصنف مطلوب', 400);
        const item = await warehousesService.createItem(req.body);
        success(res, item, 'تمت إضافة الصنف بنجاح', 201);
    } catch (err) {
        respondError(req, res, err);
    }
};

/** POST /api/warehouses/:id/movements — حركة مخزون (دخول/صرف/تسوية) — المدير فقط */
const createMovement = async (req, res) => {
    try {
        const movement = await warehousesService.createMovement(req.params.id, req.body, req.user.id);
        success(res, movement, 'تم تسجيل الحركة بنجاح', 201);
    } catch (err) {
        respondError(req, res, err);
    }
};

module.exports = {
    listWarehouses, getWarehouse, createWarehouse, updateWarehouse, deleteWarehouse,
    listItems, createItem, createMovement,
};
