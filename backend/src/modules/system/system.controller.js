/**
 * System Controller — فحص خفيف لحالة النظام يُستخدم في صفحة الإعدادات.
 * GET /api/system/health → حجم سجل الأخطاء + مقتطف محدود + حالة المزامنة
 */
const fs = require('fs');
const path = require('path');
const { success, respondError } = require('../../shared/utils/response');
const { getDiscoveryStatus } = require('../devices/discovery.service');

// المسار النسبي من backend/src/modules/system إلى مجلد logs في جذر المشروع
const LOG_PATH = path.resolve(__dirname, '../../../../logs/backend-service.err.log');
const MAX_READ_BYTES = 2000;
const MAX_EXCERPT = 800;

/** قراءة محدودة لآخر بايتات من سجل الأخطاء — لا يُحمّل الملف كاملاً أبداً */
function errorLogState() {
    try {
        const stat = fs.statSync(LOG_PATH);
        if (!stat.size) return { size: 0, excerpt: '', modifiedAt: null };
        const bytes = Math.min(stat.size, MAX_READ_BYTES);
        const buffer = Buffer.alloc(bytes);
        const fd = fs.openSync(LOG_PATH, 'r');
        try {
            fs.readSync(fd, buffer, 0, bytes, stat.size - bytes);
        } finally {
            fs.closeSync(fd);
        }
        return {
            size: stat.size,
            excerpt: buffer.toString('utf8').slice(-MAX_EXCERPT),
            modifiedAt: stat.mtime.toISOString(),
        };
    } catch {
        // الملف غير موجود أو غير مقروء = لا يوجد سجل أخطاء قابل للعرض
        return { size: 0, excerpt: '', modifiedAt: null };
    }
}

const getHealth = async (req, res) => {
    try {
        const discovery = await getDiscoveryStatus();
        success(res, {
            errorLog: errorLogState(),
            discovery: {
                interval: discovery.interval,
                schedulerActive: discovery.scheduler_active,
                lastSync: discovery.last_sync
                    ? {
                          status: discovery.last_sync.status,
                          finishedAt: discovery.last_sync.finished_at,
                          error: discovery.last_sync.error || null,
                      }
                    : null,
            },
        }, 'تم جلب حالة النظام');
    } catch (err) {
        respondError(req, res, err);
    }
};

module.exports = { getHealth };
