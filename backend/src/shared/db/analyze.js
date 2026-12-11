/**
 * صيانة إحصائيات المخطط (VACUUM ANALYZE)
 * -------------------------------------
 * تُستدعى بعد العمليات الكبيرة (دمج/حذف/نقل جماعي) وبشكل يومي من المجدول.
 * - قائمة بيضاء ثابتة فقط — لا يُبنى اسم جدول من أي مدخل خارجي أبداً.
 * - VACUUM لا يعمل داخل معاملة: كل الاستدعاءات الخارجية تتم بعد COMMIT
 *   (عمليات الخدمات تعمل بـ autocommit استعلاماً استعلاماً أصلاً).
 * - لا ترمي أبداً: الفشل يُسجَّل تحذيراً ويُعاد للمتصل — العملية الرئيسية
 *   التي اكتملت بنجاح لا يجب أن تفشل بسبب صيانة لاحقة.
 */
const { query } = require('./index');
const logger = require('../utils/logger');

const ANALYZE_TABLES = [
    'devices',
    'tickets',
    'map_points',
    'network_routes',
    'sites',
    'audit_logs',
    'web_vitals',
    'tracking_logs',
    'signal_readings',
];
const ALLOWED_TABLES = new Set(ANALYZE_TABLES);

async function analyzeTables(tables = ANALYZE_TABLES) {
    const list = [...new Set(tables || [])].filter((t) => ALLOWED_TABLES.has(t));
    if (!list.length) return { analyzed: [] };
    try {
        for (const table of list) {
            await query(`VACUUM (ANALYZE) ${table}`);
        }
        logger.info(`[db] VACUUM ANALYZE done: ${list.join(', ')}`);
        return { analyzed: list };
    } catch (err) {
        logger.warn('[db] VACUUM ANALYZE failed (main operation already committed):', err.message);
        return { analyzed: [], error: err.message };
    }
}

module.exports = { analyzeTables, ANALYZE_TABLES };
