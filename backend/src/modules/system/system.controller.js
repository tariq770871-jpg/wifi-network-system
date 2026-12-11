/**
 * System Controller — فحص خفيف لحالة النظام يُستخدم في صفحة الإعدادات.
 * GET /api/system/health → حجم سجل الأخطاء + مقتطف محدود + حالة المزامنة
 */
const fs = require('fs');
const path = require('path');
const { query } = require('../../shared/db');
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

/**
 * حالة قاعدة البيانات لصفحة الإعدادات: الحجم + إتاحة pg_stat_statements +
 * أبطأ الاستعلامات (إن توفرت) + عدّادات الصفوف الميتة للجداول الأساسية.
 * كل جزء يُستقل بمعالجته — أي فشل (إضافة غير محمّلة مسبقاً مثلاً) يُبلَّغ
 * حالةً ولا يُحوّل صحة النظام كلها إلى خطأ 500 أبداً.
 */
async function databaseState() {
    const KEY_TABLES = ['devices', 'tickets', 'map_points', 'audit_logs', 'web_vitals', 'tracking_logs'];
    let sizeBytes = null;
    try {
        const r = await query('SELECT pg_database_size(current_database())::bigint AS bytes');
        sizeBytes = Number(r.rows[0]?.bytes);
    } catch { /* يُبلَّغ null */ }

    let tables = [];
    try {
        const r = await query(
            `SELECT relname, n_live_tup, n_dead_tup, last_vacuum, last_autovacuum, last_analyze, last_autoanalyze
             FROM pg_stat_user_tables WHERE relname = ANY($1::text[]) ORDER BY n_dead_tup DESC`,
            [KEY_TABLES]
        );
        tables = r.rows.map((t) => ({
            table: t.relname,
            liveTuples: Number(t.n_live_tup),
            deadTuples: Number(t.n_dead_tup),
            lastVacuum: t.last_vacuum ? new Date(t.last_vacuum).toISOString() : (t.last_autovacuum ? new Date(t.last_autovacuum).toISOString() : null),
            lastAnalyze: t.last_analyze ? new Date(t.last_analyze).toISOString() : (t.last_autoanalyze ? new Date(t.last_autoanalyze).toISOString() : null),
        }));
    } catch { /* يُبلَّغ [] */ }

    let slowQueries = [];
    const pgStat = { available: false, error: null };
    try {
        const r = await query(
            `SELECT LEFT(REGEXP_REPLACE(query, '\\s+', ' ', 'g'), 200) AS query,
                    calls::float AS calls,
                    ROUND(mean_exec_time::numeric, 2)::float AS mean_ms,
                    ROUND(total_exec_time::numeric, 1)::float AS total_ms,
                    rows::float AS rows,
                    shared_blks_read, shared_blks_hit
             FROM pg_stat_statements
             ORDER BY total_exec_time DESC
             LIMIT 5`
        );
        slowQueries = r.rows;
        pgStat.available = true;
    } catch (err) {
        pgStat.error = String(err.message).slice(0, 160);
    }

    return { sizeBytes, pgStatStatements: pgStat, slowQueries, tables };
}

const getHealth = async (req, res) => {
    try {
        const discovery = await getDiscoveryStatus();
        const database = await databaseState();
        success(res, {
            errorLog: errorLogState(),
            database,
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
