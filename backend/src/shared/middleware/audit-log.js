const AuditService = require('../../modules/audit/audit.service');

/**
 * التقاط كل العمليات المعدِّلة في سجل التدقيق
 * -------------------------------------------
 * - يُسجَّل عند انتهاء الاستجابة (finish) لأن authenticate التي تضع req.user
 *   تعمل داخل المسارات بعد هذا الـ middleware.
 * - النجاح والفشل (403/401...) كلاهما يُسجَّل متى عُرف المستخدم الفاعل.
 * - الدخول/الخروج/حد المحاولات تُسجَّل صراحة في أماكنها وتضع req._auditLogged لمنع التكرار.
 * - لا جسم طلب أبداً في التفاصيل (أسرار/صور) — المسار والاستعلام فقط.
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
    subscriptions: 'subscription',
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

function auditLog(req, res, next) {
    if (!MUTATING_METHODS.has(req.method)) return next();
    if (req.path && req.path.startsWith('/api/audit-logs')) return next();

    // المسار الكامل عند الدخول: داخل الـ routers يُقصّ الـ prefix من req.path (mount stripping)
    const capturedPath = req.path;
    const capturedQuery = { ...(req.query || {}) };

    res.on('finish', () => {
        if (req._auditLogged) return;
        const user = req.user;
        if (!user || !user.id) return;

        const target = deriveAuditTarget(req.method, capturedPath);
        if (!target) return;

        const { self, ...entity } = target;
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
            details: {
                ...(Object.keys(capturedQuery).length ? { query: capturedQuery } : {}),
                ...(self ? { self: true } : {}),
            },
        });
    });

    next();
}

module.exports = { auditLog, deriveAuditTarget };
