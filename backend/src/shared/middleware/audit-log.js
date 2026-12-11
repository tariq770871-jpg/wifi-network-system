const AuditService = require('../../modules/audit/audit.service');
const { query } = require('../db');

/**
 * التقاط كل العمليات المعدِّلة في سجل التدقيق
 * -------------------------------------------
 * - يُسجَّل عند انتهاء الاستجابة (finish) لأن authenticate التي تضع req.user
 *   تعمل داخل المسارات بعد هذا الـ middleware.
 * - النجاح والفشل (403/401...) كلاهما يُسجَّل متى عُرف المستخدم الفاعل.
 * - الدخول/الخروج/حد المحاولات تُسجَّل صراحة في أماكنها وتضع req._auditLogged لمنع التكرار.
 * - قبل/بعد: للكيانات المدرجة في ENTITY_COLUMNS فقط — تُقرأ حالة الصف قبل المعالجة
 *   وتُحسب الحقول المتغيرة (قيم مقصوصة)، بلا أسرار/صور أبداً (ليست في القوائم).
 */
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const RESOURCE_SINGULAR = {
    auth: 'auth',
    users: 'user',
    tickets: 'ticket',
    tracking: 'tracking',
    'map-points': 'map_point',
    'map-tiles': 'map_tile',
    reports: 'report',
    signal: 'signal',
    networks: 'network',
    devices: 'device',
    sites: 'site',
    'network-routes': 'network_route',
    push: 'push',
    system: 'system',
    'audit-logs': 'audit_log',
};

const SPECIAL_VERBS = {
    'users:map-layer': 'update_map_layer',
    'users:map-position': 'update_map_position',
    'auth:password': 'change_password',
    'auth:profile': 'update_profile',
};

// أعمدة آمنة قابلة للتدقيق قبل/بعد لكل كيان — لا أسرار ولا صور ولا بيانات اعتماد هنا أبداً
const ENTITY_COLUMNS = {
    devices: ['name', 'status', 'device_type', 'model', 'manufacturer', 'serial_number', 'mac_address', 'ip_address', 'site_id', 'route_id', 'branch_id', 'is_home_device', 'is_external_device', 'is_mikrotik_linked', 'in_review'],
    users: ['full_name', 'role', 'is_active', 'phone', 'email', 'tracking_enabled', 'tracking_veto'],
    sites: ['name', 'location', 'notes', 'is_active'],
    tickets: ['title', 'status', 'priority', 'assigned_to', 'site_id', 'customer_name', 'customer_phone'],
};
const RESOURCE_TABLE = { devices: 'devices', users: 'users', sites: 'sites', tickets: 'tickets' };

function sanitizeAuditValue(value) {
    if (value === undefined) return undefined;
    if (value === null) return null;
    if (value instanceof Date) return value.toISOString();
    if (typeof value === 'string') return value.slice(0, 120);
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'boolean') return value;
    return undefined;
}

function equalAuditValues(a, b) {
    if (a === null || a === undefined) return b === null || b === undefined;
    if (b === null || b === undefined) return false;
    if (a instanceof Date || b instanceof Date) {
        const ta = new Date(a).getTime();
        const tb = new Date(b).getTime();
        if (!Number.isNaN(ta) && !Number.isNaN(tb)) return ta === tb;
    }
    return String(a).trim() === String(b).trim();
}

/** فروق الحقول المدرجة بين حالة قبل (من DB) والقيم المرسلة — { after, changed } */
function computeAuditDiff(before, submitted, columns) {
    const after = {};
    const changed = {};
    if (!submitted || typeof submitted !== 'object') return { after, changed };
    for (const col of columns || []) {
        if (!Object.prototype.hasOwnProperty.call(submitted, col)) continue;
        const val = sanitizeAuditValue(submitted[col]);
        if (val === undefined) continue;
        after[col] = val;
        if (before && !equalAuditValues(before[col], submitted[col])) {
            changed[col] = { before: sanitizeAuditValue(before[col]) ?? null, after: val };
        }
    }
    return { after, changed };
}

async function loadAuditBefore(resourceSegment, entityIdNum, columns) {
    const table = RESOURCE_TABLE[resourceSegment];
    if (!table || !entityIdNum) return null;
    const result = await query(`SELECT ${columns.join(', ')} FROM ${table} WHERE id = $1`, [entityIdNum]);
    return result.rows[0] || null;
}

function normalizeVerb(segment) {
    return String(segment || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
}

/**
 * اشتقاق (action, entity_type, entity_id) من الطريقة والمسار.
 * أمثلة: POST /api/devices/12/restore -> device.restore / device / 12
 *        PUT /api/devices/bulk-route -> device.bulk_route / device / null
 *        DELETE /api/devices/12/permanent -> device.permanent_delete
 *        PUT /api/users/me/map-layer -> user.update_map_layer (self)
 */
function deriveAuditTarget(method, rawPath) {
    const pathname = String(rawPath || '').split('?')[0];
    const segments = pathname.split('/').filter(Boolean).map((seg) => {
        try { return decodeURIComponent(seg); } catch { return seg; }
    });
    if (segments[0] !== 'api' || segments.length < 2) return null;

    const resource = segments[1];
    const entityType = RESOURCE_SINGULAR[resource] || normalizeVerb(resource) || 'unknown';

    let entityId = null;
    let verbSegment = null;
    let self = false;

    for (const seg of segments.slice(2)) {
        if (/^\d+$/.test(seg) && entityId === null) {
            entityId = seg;
            continue;
        }
        if (verbSegment) continue;
        if (seg === 'me') {
            self = true;
            continue;
        }
        verbSegment = seg;
    }

    let verb;
    if (verbSegment === 'permanent') {
        verb = 'permanent_delete';
    } else if (verbSegment) {
        verb = SPECIAL_VERBS[`${resource}:${verbSegment}`] || normalizeVerb(verbSegment);
    }
    if (!verb) {
        verb = { POST: 'create', PUT: 'update', PATCH: 'update', DELETE: 'delete' }[String(method).toUpperCase()] || 'update';
    }

    return {
        action: `${entityType}.${verb}`,
        entity_type: entityType,
        entity_id: entityId,
        self: self || undefined,
    };
}

async function auditLog(req, res, next) {
    if (!MUTATING_METHODS.has(req.method)) return next();
    // قياسات الأداء عالية التكرار (تصل عشرات يومياً لكل مستخدم) — ليست إجراءات تدقيقية
    if (req.path && (req.path.startsWith('/api/audit-logs') || req.path.startsWith('/api/telemetry'))) return next();

    // المسار الكامل عند الدخول: داخل الـ routers يُقصّ الـ prefix من req.path (mount stripping)
    const capturedPath = req.path;
    const capturedQuery = { ...(req.query || {}) };
    const submittedBody = (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) ? { ...req.body } : {};
    const target = deriveAuditTarget(req.method, capturedPath);
    const resourceSegment = String(capturedPath || '').split('?')[0].split('/').filter(Boolean)[1] || '';
    const columns = ENTITY_COLUMNS[resourceSegment] || null;

    // لقطة حالة "قبل" للكيانات المدرجة (بحث بالمفتاح فقط، مهلة قصيرة حتى لا يُبطئ الطلب)
    let before = null;
    if (columns && target) {
        const entityIdNum = parseInt(target.entity_id, 10) || null;
        if (entityIdNum) {
            try {
                before = await Promise.race([
                    loadAuditBefore(resourceSegment, entityIdNum, columns),
                    new Promise((resolve) => setTimeout(() => resolve(null), 1500)),
                ]);
            } catch {
                before = null;
            }
        }
    }

    res.on('finish', () => {
        if (req._auditLogged) return;
        const user = req.user;
        if (!user || !user.id) return;

        if (!target) return;

        const { self, ...entity } = target;
        const details = {
            ...(Object.keys(capturedQuery).length ? { query: capturedQuery } : {}),
            ...(self ? { self: true } : {}),
        };

        if (columns) {
            if (req.method === 'DELETE') {
                if (before) {
                    const beforePick = {};
                    for (const col of columns) {
                        const v = sanitizeAuditValue(before[col]);
                        if (v !== undefined) beforePick[col] = v;
                    }
                    details.before = beforePick;
                    details.after = null;
                }
            } else if (req.method === 'POST') {
                const { after } = computeAuditDiff(null, submittedBody, columns);
                if (Object.keys(after).length) details.after = after;
            } else if (before) {
                const { changed } = computeAuditDiff(before, submittedBody, columns);
                const keys = Object.keys(changed);
                if (keys.length) {
                    details.before = Object.fromEntries(keys.map((k) => [k, changed[k].before]));
                    details.after = Object.fromEntries(keys.map((k) => [k, changed[k].after]));
                    details.changed = keys;
                }
            }
        }

        AuditService.logAudit({
            user_id: user.id,
            username: user.username,
            role: user.role,
            ...entity,
            method: req.method,
            path: capturedPath,
            status_code: res.statusCode,
            ip: req.ip,
            user_agent: req.headers?.['user-agent'],
            details: Object.keys(details).length ? details : null,
        });
    });

    next();
}

module.exports = { auditLog, deriveAuditTarget, computeAuditDiff, ENTITY_COLUMNS };
