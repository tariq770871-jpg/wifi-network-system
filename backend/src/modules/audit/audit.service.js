const { query } = require('../../shared/db');
const logger = require('../../shared/utils/logger');

/**
 * سجل التدقيق (Audit Log)
 * -----------------------
 * - كل عملية معدِّلة موثقة (Middleware عام) + الدخول/الخروج/حد المحاولات (صريح).
 * - لقطة هوية وقت الحدث (user_id + username + role) تبقى بعد حذف المستخدم.
 * - لا يُخزَّن جسم الطلب كاملاً — فروق حقول آمنة مقصوصة قبل/بعد فقط، بلا أسرار/صور.
 * - التفاصيل اختيارية ومُقنّعة ومحدودة الحجم.
 * - فشل الكتابة لا يكسر الطلب أبداً (best-effort) ويُسجَّل في سجل الأخطاء.
 */

function cleanText(value, max) {
    if (value === null || value === undefined) return null;
    const text = String(value).trim().slice(0, max);
    return text === '' ? null : text;
}

function cleanId(value) {
    const num = parseInt(value, 10);
    return Number.isFinite(num) && num > 0 ? num : null;
}

const SENSITIVE_KEY = /(password|token|secret|authorization|hashed)/i;

function cleanDetails(details) {
    if (!details || typeof details !== 'object') return null;
    const redact = (value, depth) => {
        if (depth > 3 || value === null || typeof value !== 'object') return value;
        if (Array.isArray(value)) return value.slice(0, 20).map((v) => redact(v, depth + 1));
        const out = {};
        for (const [key, val] of Object.entries(value)) {
            out[key] = SENSITIVE_KEY.test(key) ? '[REDACTED]' : redact(val, depth + 1);
        }
        return out;
    };
    let cleaned;
    try {
        cleaned = redact(details, 0);
    } catch {
        return null;
    }
    if (JSON.stringify(cleaned).length > 8000) return { truncated: true };
    return cleaned;
}

const COLUMNS = 'id, user_id, username, role, action, entity_type, entity_id, method, path, status_code, ip, user_agent, details, created_at';

const AuditService = {
    /**
     * كتابة حدث تدقيق واحد — لا ترمي أبداً.
     * @param {object} entry {user_id, username, role, action, entity_type, entity_id, method, path, status_code, ip, user_agent, details}
     */
    async logAudit(entry) {
        try {
            if (!entry || !entry.action) return null;
            const details = cleanDetails(entry.details);
            const result = await query(
                `INSERT INTO audit_logs
                 (user_id, username, role, action, entity_type, entity_id, method, path, status_code, ip, user_agent, details)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb)
                 RETURNING id`,
                [
                    cleanId(entry.user_id),
                    cleanText(entry.username, 80),
                    cleanText(entry.role, 20),
                    cleanText(entry.action, 80),
                    cleanText(entry.entity_type, 50),
                    cleanText(entry.entity_id, 80),
                    cleanText(entry.method, 10),
                    cleanText(entry.path, 300),
                    cleanId(entry.status_code),
                    cleanText(entry.ip, 64),
                    cleanText(entry.user_agent, 300),
                    details ? JSON.stringify(details) : null,
                ]
            );
            return result.rows[0]?.id || null;
        } catch (err) {
            logger.error('Audit log write failed', { action: entry?.action, reason: err.message });
            return null;
        }
    },

    /** قائمة مرقّمة مع فلاتر اختيارية: page, limit, user_id, action, entity_type, status_code, status_class, search, from, to */
    async list(params = {}) {
        const page = Math.max(1, parseInt(params.page, 10) || 1);
        const limit = Math.min(100, Math.max(1, parseInt(params.limit, 10) || 25));

        const conditions = [];
        const values = [];
        const bind = (value) => { values.push(value); return values.length; };

        const userId = cleanId(params.user_id);
        if (userId) conditions.push(`user_id = $${bind(userId)}`);

        const action = cleanText(params.action, 80);
        if (action) conditions.push(`action = $${bind(action)}`);

        const entityType = cleanText(params.entity_type, 50);
        if (entityType) conditions.push(`entity_type = $${bind(entityType)}`);

        const statusCode = cleanId(params.status_code);
        if (statusCode) conditions.push(`status_code = $${bind(statusCode)}`);

        const statusClass = cleanText(params.status_class, 3);
        const classRanges = { '1xx': [100, 199], '2xx': [200, 299], '3xx': [300, 399], '4xx': [400, 499], '5xx': [500, 599] };
        if (statusClass && classRanges[statusClass]) {
            const [lo, hi] = classRanges[statusClass];
            conditions.push(`status_code BETWEEN $${bind(lo)} AND $${bind(hi)}`);
        }

        if (params.from && !Number.isNaN(Date.parse(params.from))) {
            conditions.push(`created_at >= $${bind(new Date(params.from).toISOString())}`);
        }
        if (params.to && !Number.isNaN(Date.parse(params.to))) {
            conditions.push(`created_at <= $${bind(new Date(params.to).toISOString())}`);
        }

        const search = cleanText(params.search, 100);
        if (search) {
            const p = bind(`%${search}%`);
            conditions.push(`(username ILIKE $${p} OR action ILIKE $${p} OR entity_type ILIKE $${p} OR path ILIKE $${p} OR ip ILIKE $${p})`);
        }

        const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
        const offset = (page - 1) * limit;

        const [countResult, rowsResult] = await Promise.all([
            query(`SELECT COUNT(*)::int AS total FROM audit_logs ${where}`, values),
            query(
                `SELECT ${COLUMNS} FROM audit_logs ${where}
                 ORDER BY created_at DESC, id DESC
                 LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
                [...values, limit, offset]
            ),
        ]);

        const total = countResult.rows[0]?.total || 0;
        return {
            items: rowsResult.rows,
            total,
            page,
            limit,
            total_pages: Math.max(1, Math.ceil(total / limit)),
        };
    },

    async getById(id) {
        const numericId = cleanId(id);
        if (!numericId) return null;
        const result = await query(`SELECT ${COLUMNS} FROM audit_logs WHERE id = $1`, [numericId]);
        return result.rows[0] || null;
    },
};

module.exports = AuditService;
