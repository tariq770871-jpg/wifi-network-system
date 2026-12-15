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

/** GET /api/warehouses/categories — شجرة التصنيفات (مسطحة مع parent/path) */
const listCategories = async (req, res) => {
    try {
        success(res, await warehousesService.listCategories(req.query), 'تم جلب التصنيفات');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** POST /api/warehouses/categories — المدير فقط (جذر أو فرع تحت رئيسي) */
const createCategory = async (req, res) => {
    try {
        const category = await warehousesService.createCategory(req.body);
        success(res, category, 'تمت إضافة التصنيف بنجاح', 201);
    } catch (err) {
        respondError(req, res, err);
    }
};

/** PUT /api/warehouses/categories/:id — المدير فقط */
const updateCategory = async (req, res) => {
    try {
        const category = await warehousesService.updateCategory(req.params.id, req.body);
        if (!category) return error(res, 'التصنيف غير موجود', 404);
        success(res, category, 'تم تحديث التصنيف');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** DELETE /api/warehouses/categories/:id — أرشفة المدير فقط */
const archiveCategory = async (req, res) => {
    try {
        const category = await warehousesService.archiveCategory(req.params.id);
        if (!category) return error(res, 'التصنيف غير موجود', 404);
        success(res, category, 'تمت أرشفة التصنيف');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** GET /api/warehouses/custody — سجل عهد الفنيين */
const listCustody = async (req, res) => {
    try {
        success(res, await warehousesService.listCustody(req.query), 'تم جلب العهد');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** POST /api/warehouses/custody — تسليم عهدة لفني (تخصم من المخزن) — المدير فقط */
const issueCustody = async (req, res) => {
    try {
        const custody = await warehousesService.issueCustody(req.body, req.user.id);
        success(res, custody, 'تم تسليم العهدة للفني بنجاح', 201);
    } catch (err) {
        respondError(req, res, err);
    }
};

/** POST /api/warehouses/custody/:id/return — إرجاع عهدة للمخزن — المدير فقط */
const returnCustody = async (req, res) => {
    try {
        const custody = await warehousesService.returnCustody(req.params.id, req.user.id);
        success(res, custody, 'تم إرجاع العهدة للمخزن بنجاح');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** GET /api/warehouses/units — قائمة وحدات القياس */
const listUnits = async (req, res) => {
    try {
        success(res, await warehousesService.listUnits(req.query), 'تم جلب الوحدات');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** POST /api/warehouses/units — المدير فقط */
const createUnit = async (req, res) => {
    try {
        const unit = await warehousesService.createUnit(req.body);
        success(res, unit, 'تمت إضافة الوحدة بنجاح', 201);
    } catch (err) {
        respondError(req, res, err);
    }
};

/** PUT /api/warehouses/units/:id — المدير فقط */
const updateUnit = async (req, res) => {
    try {
        const unit = await warehousesService.updateUnit(req.params.id, req.body);
        if (!unit) return error(res, 'الوحدة غير موجودة', 404);
        success(res, unit, 'تم تحديث الوحدة');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** DELETE /api/warehouses/units/:id — أرشفة المدير فقط */
const archiveUnit = async (req, res) => {
    try {
        const unit = await warehousesService.archiveUnit(req.params.id);
        if (!unit) return error(res, 'الوحدة غير موجودة', 404);
        success(res, unit, 'تمت أرشفة الوحدة');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** PUT /api/warehouses/items/:id — تعديل صنف (المدير فقط) */
const updateItem = async (req, res) => {
    try {
        const item = await warehousesService.updateItem(req.params.id, req.body);
        if (!item) return error(res, 'الصنف غير موجود', 404);
        success(res, item, 'تم تحديث الصنف');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** POST /api/warehouses/movements/:id/void — إلغاء حركة (المدير فقط) */
const voidMovement = async (req, res) => {
    try {
        const movement = await warehousesService.voidMovement(req.params.id, req.user.id, req.body?.reason);
        success(res, movement, 'تم إلغاء الحركة');
    } catch (err) {
        respondError(req, res, err);
    }
};

/** POST /api/warehouses/:id/transfer — تحويل كمية لمخزن آخر (المدير فقط) */
const transferStock = async (req, res) => {
    try {
        const result = await warehousesService.transferStock(req.params.id, req.body, req.user.id);
        success(res, result, 'تم تحويل الكمية بين المخزنين بنجاح', 201);
    } catch (err) {
        respondError(req, res, err);
    }
};

module.exports = {
    listWarehouses, getWarehouse, createWarehouse, updateWarehouse, deleteWarehouse,
    listItems, createItem, createMovement,
    listCategories, createCategory, updateCategory, archiveCategory,
    listCustody, issueCustody, returnCustody,
    listUnits, createUnit, updateUnit, archiveUnit,
    updateItem, voidMovement, transferStock,
};
