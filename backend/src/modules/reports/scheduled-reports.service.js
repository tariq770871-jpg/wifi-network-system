const { query } = require('../../shared/db');
const logger = require('../../shared/utils/logger');
const { buildReportData, normalizeSections, toIntOrNull } = require('./reports.service');
const pushService = require('../push/push.service');

/**
 * التقارير المجدولة — توليد حقيقي على الخادم (لا يعتمد على فتح الصفحة)
 * --------------------------------------------------------------------
 * - كل تقرير مجدول: أقسام + موقع اختياري + فاصل بالساعات + next_run_at.
 * - المجدول (scheduler.service) يفحص المستحق كل دقيقة وينفّذ runDueScheduledReports.
 * - النتيجة تُحفظ (last_result، مقصوصة الصفوف) وقابلة للتنزيل، مع إشعار Push للإدارة.
 * - فشل توليد تقرير لا يوقف البقية؛ next_run_at يُدفع للفاصل التالي دائماً منعاً للتكرار الضار.
 */

const LIST_COLUMNS = 'id, name, sections, site_id, interval_hours, enabled, last_run_at, last_status, last_error, next_run_at, created_by, created_at, updated_at, (last_result IS NOT NULL) AS has_result';
const MAX_STORED_ROWS_PER_SECTION = 1000;

function badRequest(message) {
    const err = new Error(message);
    err.statusCode = 400;
    return err;
}

function validateName(name) {
    const value = String(name || '').trim();
    if (!value || value.length > 120) throw badRequest('اسم التقرير مطلوب (حتى 120 حرفاً)');
    return value;
}

function validateInterval(value) {
    if (value === undefined || value === null || value === '') return 24;
    const hours = Number(value);
    if (!Number.isInteger(hours) || hours < 1 || hours > 8760) throw badRequest('فاصل التكرار يجب أن يكون بين ساعة و8760 ساعة');
    return hours;
}

async function assertSiteExists(siteId) {
    if (siteId == null) return null;
    const res = await query('SELECT id FROM sites WHERE id = $1', [siteId]);
    if (!res.rowCount) throw badRequest('الشبكة المحددة غير موجودة');
    return siteId;
}

function capStoredResult(out) {
    const stored = JSON.parse(JSON.stringify(out));
    for (const section of Object.values(stored.sections || {})) {
        if (Array.isArray(section.rows) && section.rows.length > MAX_STORED_ROWS_PER_SECTION) {
            section.rows = section.rows.slice(0, MAX_STORED_ROWS_PER_SECTION);
            section.rows_truncated = true;
        }
    }
    return stored;
}

async function listScheduledReports() {
    const result = await query(`SELECT ${LIST_COLUMNS} FROM scheduled_reports ORDER BY created_at DESC`);
    return result.rows;
}

async function getScheduledReport(id, { includeResult = false } = {}) {
    const columns = includeResult ? `${LIST_COLUMNS}, last_result` : LIST_COLUMNS;
    const result = await query(`SELECT ${columns} FROM scheduled_reports WHERE id = $1`, [id]);
    return result.rows[0] || null;
}

async function createScheduledReport(input = {}, actorId = null) {
    const name = validateName(input.name);
    const sections = normalizeSections(input.sections);
    if (!sections.length) throw badRequest('اختر قسماً واحداً على الأقل للتقرير');
    const intervalHours = validateInterval(input.interval_hours);
    const siteId = await assertSiteExists(toIntOrNull(input.site_id));
    const enabled = input.enabled === undefined ? true : !!input.enabled;

    const result = await query(
        `INSERT INTO scheduled_reports (name, sections, site_id, interval_hours, enabled, next_run_at, created_by)
         VALUES ($1, $2::jsonb, $3, $4, $5, NOW() + ($4::int * INTERVAL '1 hour'), $6)
         RETURNING ${LIST_COLUMNS}`,
        [name, JSON.stringify(sections), siteId, intervalHours, enabled, actorId]
    );
    return result.rows[0];
}

async function updateScheduledReport(id, input = {}) {
    const existing = await getScheduledReport(id);
    if (!existing) return null;

    const sets = [];
    const values = [];
    const bind = (value) => { values.push(value); return values.length; };

    if (input.name !== undefined) sets.push(`name = $${bind(validateName(input.name))}`);
    if (input.sections !== undefined) {
        const sections = normalizeSections(input.sections);
        if (!sections.length) throw badRequest('اختر قسماً واحداً على الأقل للتقرير');
        sets.push(`sections = $${bind(JSON.stringify(sections))}::jsonb`);
    }
    if (input.site_id !== undefined) {
        const siteId = await assertSiteExists(toIntOrNull(input.site_id));
        sets.push(`site_id = $${bind(siteId)}`);
    }
    if (input.interval_hours !== undefined) {
        const hours = validateInterval(input.interval_hours);
        sets.push(`interval_hours = $${bind(hours)}`);
        sets.push(`next_run_at = COALESCE(last_run_at, NOW()) + ($${bind(hours)}::int * INTERVAL '1 hour')`);
    }
    if (input.enabled !== undefined) sets.push(`enabled = $${bind(!!input.enabled)}`);

    if (!sets.length) return existing;
    sets.push('updated_at = NOW()');
    values.push(id);
    const result = await query(
        `UPDATE scheduled_reports SET ${sets.join(', ')} WHERE id = $${values.length} RETURNING ${LIST_COLUMNS}`,
        values
    );
    return result.rows[0] || null;
}

async function deleteScheduledReport(id) {
    const result = await query('DELETE FROM scheduled_reports WHERE id = $1 RETURNING id', [id]);
    return result.rows[0] || null;
}

async function runScheduledReport(id) {
    const report = await getScheduledReport(id);
    if (!report) return null;

    try {
        const out = await buildReportData({ sections: report.sections, site_id: report.site_id });
        const stored = capStoredResult(out);
        await query(
            `UPDATE scheduled_reports
             SET last_run_at = NOW(), last_status = 'success', last_error = NULL,
                 last_result = $2::jsonb,
                 next_run_at = NOW() + ($3::int * INTERVAL '1 hour'),
                 updated_at = NOW()
             WHERE id = $1`,
            [id, JSON.stringify(stored), report.interval_hours]
        );
        // إشعار إدارة (Push) — لا يُفشل التشغيل أبداً
        try {
            await pushService.sendToRoles(['admin'], {
                title: 'تقرير مجدول جاهز',
                body: `اكتمل توليد "${report.name}" وهو متاح للتنزيل من صفحة التقارير`,
                url: '/reports',
            });
        } catch (e) {
            logger.warn('Scheduled report push failed', { report_id: id, reason: e.message });
        }
        logger.info('Scheduled report generated', { report_id: id, name: report.name });
        return { ok: true, report_id: id, status: 'success' };
    } catch (err) {
        await query(
            `UPDATE scheduled_reports
             SET last_run_at = NOW(), last_status = 'failed', last_error = $2,
                 next_run_at = NOW() + ($3::int * INTERVAL '1 hour'),
                 updated_at = NOW()
             WHERE id = $1`,
            [id, String(err.message || err).slice(0, 500), report.interval_hours]
        ).catch(() => {});
        logger.error('Scheduled report failed', { report_id: id, reason: err.message });
        return { ok: false, report_id: id, status: 'failed', error: String(err.message || err).slice(0, 500) };
    }
}

async function runDueScheduledReports() {
    const due = await query(
        `SELECT id FROM scheduled_reports
         WHERE enabled = true AND next_run_at IS NOT NULL AND next_run_at <= NOW()
         ORDER BY next_run_at ASC LIMIT 20`
    );
    let ran = 0;
    let failed = 0;
    for (const row of due.rows) {
        try {
            const result = await runScheduledReport(row.id);
            if (result && result.ok) ran += 1;
            else failed += 1;
        } catch (err) {
            failed += 1;
            logger.error('Scheduled report run failed', { report_id: row.id, reason: err.message });
        }
    }
    if (due.rows.length) logger.info('Scheduled reports processed', { ran, failed });
    return { ran, failed };
}

module.exports = {
    listScheduledReports,
    getScheduledReport,
    createScheduledReport,
    updateScheduledReport,
    deleteScheduledReport,
    runScheduledReport,
    runDueScheduledReports,
    normalizeSections,
};
