const AuditService = require('./audit.service');
const { success, error, respondError } = require('../../shared/utils/response');

/** GET /api/audit-logs — قائمة التدقيق (مدير فقط، محمية في المسارات) */
const getAll = async (req, res) => {
    try {
        const logs = await AuditService.list(req.query);
        success(res, logs);
    } catch (err) {
        respondError(req, res, err);
    }
};

/** GET /api/audit-logs/:id — تفاصيل حدث واحد */
const getById = async (req, res) => {
    try {
        const log = await AuditService.getById(req.params.id);
        if (!log) return error(res, 'سجل التدقيق غير موجود', 404);
        success(res, log);
    } catch (err) {
        respondError(req, res, err);
    }
};

module.exports = { getAll, getById };
