const { query } = require('../../shared/db');
const { success, error, respondError } = require('../../shared/utils/response');
const { parsePagination, buildMeta } = require('../../shared/utils/pagination');
const logger = require('../../shared/utils/logger');

const TICKET_STATUSES = ['pending', 'assigned', 'in_progress', 'completed', 'cancelled'];
const TERMINAL_STATUSES = ['completed', 'cancelled'];
const STATUS_LABELS = { pending: 'قيد الانتظار', assigned: 'معين', in_progress: 'قيد التنفيذ', completed: 'مكتمل', cancelled: 'ملغي' };

// خطأ متوقع (4xx) برسالة عربية آمنة تصل للعميل كما هي
const fail = (message, statusCode = 400) => {
    const err = new Error(message);
    err.statusCode = statusCode;
    throw err;
};

// SECURITY: أخطاء الخادم (5xx) لا تُسرَّب للعميل — تُسجَّل داخلياً وتُرسل رسالة عامة
const handleError = (req, res, err) => {
    if (err.statusCode && err.statusCode >= 400 && err.statusCode < 500) {
        return respondError(req, res, err);
    }
    logger.error('Tickets controller error', { requestId: req.id, message: err.message, code: err.code });
    return error(res, 'حدث خطأ في الخادم', 500);
};

const ensureTechnician = async (userId) => {
    const result = await query('SELECT id, role, is_active FROM users WHERE id = $1', [userId]);
    const user = result.rows[0];
    if (!user || user.role !== 'technician' || user.is_active === false) {
        fail('الفني المحدد غير موجود أو غير مفعّل', 400);
    }
};

const ensureSite = async (siteId) => {
    if (!siteId) return;
    const result = await query('SELECT id FROM sites WHERE id = $1', [siteId]);
    if (result.rows.length === 0) {
        fail('الشبكة المحددة غير موجودة', 400);
    }
};

// إشعار تحديث البلاغ: الإدارة/الدعم + الفني المعيَّن فقط (غرفة المستخدم الشخصية)
const emitTicketUpdated = (io, ticket, message) => {
    if (!io || !ticket) return;
    let channel = io.to('admin').to('support');
    if (ticket.assigned_to != null) channel = channel.to(`user:${ticket.assigned_to}`);
    channel.emit('ticket:updated', { id: ticket.id, message, data: ticket });
};

/**
 * @swagger
 * /api/tickets:
 *   get:
 *     tags: [Tickets]
 *     summary: قائمة البلاغات (بحث خادمي + ترقيم صفحات + عدادات حالات)
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200: { description: قائمة البلاغات }
 */
const getAll = async (req, res) => {
    try {
        const { page, limit, offset } = parsePagination(req.query);
        // شروط القاعدة (بدون فلتر الحالة): تُستخدم لعدّادات الشرائح عبر كل الحالات
        const baseConditions = [];
        const baseParams = [];

        const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
        if (search) {
            // هروب رموز LIKE حتى لا يتصرف % أو _ كنطاقات بحث
            const pattern = `%${search.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
            baseParams.push(pattern);
            const p = `$${baseParams.length}`;
            baseConditions.push(`(t.title ILIKE ${p} OR t.customer_name ILIKE ${p} OR t.customer_phone ILIKE ${p})`);
        }
        if (req.query.assigned_to) {
            baseParams.push(Number(req.query.assigned_to));
            baseConditions.push(`t.assigned_to = $${baseParams.length}`);
        }
        // البلاغات بلا شبكة تظهر دائماً تحت أي فلتر (لا تختفي بصمت بعد إنشائها)
        if (req.query.site_id) {
            baseParams.push(Number(req.query.site_id));
            baseConditions.push(`(t.site_id = $${baseParams.length} OR t.site_id IS NULL)`);
        }
        // SECURITY: الفني يرى بلاغاته + حوض الانتظار غير المسند فقط (لتمكين التبنّي)
        if (req.user.role === 'technician') {
            baseParams.push(req.user.id);
            baseConditions.push(`(t.assigned_to = $${baseParams.length} OR (t.assigned_to IS NULL AND t.status = 'pending'))`);
        }

        // شروط القائمة = القاعدة + فلتر الحالة
        const listConditions = [...baseConditions];
        const listParams = [...baseParams];
        if (req.query.status) {
            listParams.push(req.query.status);
            listConditions.push(`t.status = $${listParams.length}`);
        }
        const baseWhere = baseConditions.length ? `WHERE ${baseConditions.join(' AND ')}` : '';
        const listWhere = listConditions.length ? `WHERE ${listConditions.join(' AND ')}` : '';

        const [countResult, countsResult, result] = await Promise.all([
            query(`SELECT COUNT(*)::int AS total FROM tickets t ${listWhere}`, listParams),
            query(`SELECT t.status, COUNT(*)::int AS count FROM tickets t ${baseWhere} GROUP BY t.status`, baseParams),
            query(
                `SELECT t.*, u.full_name AS technician_name, c.full_name AS creator_name,
                        s.name AS site_name
                 FROM tickets t
                 LEFT JOIN users u ON u.id = t.assigned_to
                 LEFT JOIN users c ON c.id = t.created_by
                 LEFT JOIN sites s ON s.id = t.site_id
                 ${listWhere}
                 ORDER BY t.created_at DESC, t.id DESC
                 LIMIT $${listParams.length + 1} OFFSET $${listParams.length + 2}`,
                [...listParams, limit, offset]
            ),
        ]);

        const counts = { all: 0 };
        for (const s of TICKET_STATUSES) counts[s] = 0;
        for (const row of countsResult.rows) {
            if (Object.prototype.hasOwnProperty.call(counts, row.status) && row.status !== 'all') {
                counts[row.status] = row.count;
            }
            counts.all += row.count;
        }

        success(res, {
            items: result.rows,
            pagination: buildMeta(page, limit, countResult.rows[0].total),
            counts,
        });
    } catch (err) {
        handleError(req, res, err);
    }
};

/**
 * @swagger
 * /api/tickets/{id}:
 *   get:
 *     tags: [Tickets]
 *     summary: بلاغ محدد
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - name: id
 *         in: path
 *         required: true
 *         schema: { type: integer }
 *     responses:
 *       200: { description: بيانات البلاغ }
 *       404: { description: غير موجود }
 */
const getById = async (req, res) => {
    try {
        const { id } = req.params;
        const result = await query(
            `SELECT t.*, u.full_name AS technician_name, c.full_name AS creator_name,
                    s.name AS site_name
             FROM tickets t
             LEFT JOIN users u ON u.id = t.assigned_to
             LEFT JOIN users c ON c.id = t.created_by
             LEFT JOIN sites s ON s.id = t.site_id
             WHERE t.id = $1`,
            [id]
        );
        if (result.rows.length === 0) {
            return error(res, 'البلاغ غير موجود', 404);
        }
        const ticket = result.rows[0];
        // SECURITY: الفني لا يفتح إلا بلاغه أو بلاغ انتظار غير مسند (قابل للتبنّي)
        if (req.user.role === 'technician'
            && ticket.assigned_to !== req.user.id
            && !(ticket.assigned_to == null && ticket.status === 'pending')) {
            return error(res, 'ليس لديك صلاحية الوصول إلى هذا البلاغ', 403);
        }
        success(res, ticket);
    } catch (err) {
        handleError(req, res, err);
    }
};

/**
 * @swagger
 * /api/tickets:
 *   post:
 *     tags: [Tickets]
 *     summary: إنشاء بلاغ جديد
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       201: { description: تم إنشاء البلاغ }
 */
const create = async (req, res) => {
    try {
        const { title, description, customer_name, customer_phone, customer_address, location_lat, location_lng, priority, assigned_to, site_id } = req.body;
        if (assigned_to != null && assigned_to !== '') {
            await ensureTechnician(assigned_to);
        }
        await ensureSite(site_id);
        // UX: إنشاء بلاغ مع تعيين فني مباشرة → الحالة "معيّن" وليس "قيد الانتظار"
        const initialStatus = assigned_to ? 'assigned' : 'pending';
        const result = await query(
            `INSERT INTO tickets (title, description, customer_name, customer_phone, customer_address, location_lat, location_lng, priority, assigned_to, site_id, status, created_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING *`,
            [title, description, customer_name, customer_phone, customer_address, location_lat, location_lng, priority || 'medium', assigned_to || null, site_id || null, initialStatus, req.user?.id]
        );
        const ticket = result.rows[0];
        success(res, ticket, 'تم إنشاء البلاغ بنجاح', 201);

        // Emit real-time notification — البلاغ غير المسند يصل لكل الفنيين (للتبنّي)،
        // والبلاغ المسند يصل للفني المعيَّن فقط عبر غرفته الشخصية (خصوصية بيانات العملاء)
        if (req.io) {
            let channel = req.io.to('admin').to('support');
            if (ticket.assigned_to != null) channel = channel.to(`user:${ticket.assigned_to}`);
            else if (ticket.status === 'pending') channel = channel.to('technician');
            channel.emit('ticket:created', {
                id: ticket.id,
                message: `بلاغ جديد: ${ticket.title} — العميل: ${ticket.customer_name}`,
                data: ticket,
            });
        }
    } catch (err) {
        handleError(req, res, err);
    }
};

/**
 * @swagger
 * /api/tickets/{id}:
 *   put:
 *     tags: [Tickets]
 *     summary: تحديث بلاغ (المدير والدعم فقط)
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200: { description: تم التحديث }
 */
const update = async (req, res) => {
    try {
        const { id } = req.params;
        const allowedFields = ['title', 'description', 'customer_name', 'customer_phone', 'customer_address', 'priority', 'status', 'site_id'];
        const before = await query('SELECT status FROM tickets WHERE id = $1', [id]);
        if (before.rows.length === 0) {
            return error(res, 'البلاغ غير موجود', 404);
        }
        const oldStatus = before.rows[0].status;

        if (req.body.site_id != null) {
            await ensureSite(req.body.site_id);
        }

        const updates = [];
        const params = [];
        for (const field of allowedFields) {
            if (req.body[field] !== undefined) {
                params.push(req.body[field] === '' && field === 'site_id' ? null : req.body[field]);
                updates.push(`${field} = $${params.length}`);
            }
        }
        if (updates.length === 0) {
            return error(res, 'لا توجد حقول للتحديث', 400);
        }
        // اتساق الطوابع الزمنية مع تغيير الحالة يدوياً من الإدارة
        if (req.body.status && req.body.status !== oldStatus) {
            if (req.body.status === 'completed') {
                updates.push('completed_at = COALESCE(completed_at, NOW())');
            } else {
                updates.push('completed_at = NULL');
            }
            if (req.body.status === 'in_progress') {
                updates.push('started_at = COALESCE(started_at, NOW())');
            }
        }
        updates.push('updated_at = NOW()');
        params.push(id);
        const result = await query(
            `UPDATE tickets SET ${updates.join(', ')} WHERE id = $${params.length} RETURNING *`,
            params
        );
        const ticket = result.rows[0];
        success(res, ticket, 'تم تحديث البلاغ');

        // Emit real-time notification — أي تعديل (حالة/أولوية/بيانات) يحدّث اللوحات المفتوحة
        const statusChanged = req.body.status && req.body.status !== oldStatus;
        emitTicketUpdated(
            req.io,
            ticket,
            statusChanged
                ? `تم تغيير حالة بلاغ "${ticket.title}" إلى ${STATUS_LABELS[req.body.status] || req.body.status}`
                : `تم تحديث البلاغ: ${ticket.title}`
        );
    } catch (err) {
        handleError(req, res, err);
    }
};

/**
 * @swagger
 * /api/tickets/{id}:
 *   delete:
 *     tags: [Tickets]
 *     summary: حذف بلاغ (المدير فقط)
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200: { description: تم الحذف }
 */
const deleteAction = async (req, res) => {
    try {
        const { id } = req.params;
        const result = await query('DELETE FROM tickets WHERE id = $1 RETURNING *', [id]);
        if (result.rows.length === 0) {
            return error(res, 'البلاغ غير موجود', 404);
        }
        const ticket = result.rows[0];
        success(res, null, 'تم حذف البلاغ');
        // إخطار اللوحات المفتوحة كي لا تبقى المهمة المحذوفة ظاهرة في جدول المهام
        if (req.io) {
            let channel = req.io.to('admin').to('support');
            if (ticket.assigned_to != null) channel = channel.to(`user:${ticket.assigned_to}`);
            channel.emit('ticket:deleted', {
                id: ticket.id,
                message: `تم حذف البلاغ: ${ticket.title}`,
            });
        }
    } catch (err) {
        handleError(req, res, err);
    }
};

/**
 * @swagger
 * /api/tickets/{id}/assign:
 *   post:
 *     tags: [Tickets]
 *     summary: تعيين فني للبلاغ
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200: { description: تم التعيين }
 */
const assign = async (req, res) => {
    try {
        const { id } = req.params;
        const { assigned_to } = req.body;

        if (!assigned_to) {
            return error(res, 'يجب تحديد الفني', 400);
        }
        await ensureTechnician(assigned_to);

        const existing = await query('SELECT status FROM tickets WHERE id = $1', [id]);
        if (existing.rows.length === 0) {
            return error(res, 'البلاغ غير موجود', 404);
        }
        if (TERMINAL_STATUSES.includes(existing.rows[0].status)) {
            return error(res, 'لا يمكن تعيين فني لبلاغ مكتمل أو ملغي', 409);
        }

        // ATOMIC: شرط الحالة داخل UPDATE يمنع التعيين المتزامن مع إكمال/إلغاء البلاغ
        const result = await query(
            `UPDATE tickets SET assigned_to = $1, status = 'assigned', updated_at = NOW()
             WHERE id = $2 AND status NOT IN ('completed', 'cancelled')
             RETURNING *`,
            [assigned_to, id]
        );
        if (result.rows.length === 0) {
            return error(res, 'لا يمكن تعيين فني لبلاغ مكتمل أو ملغي', 409);
        }
        const ticket = result.rows[0];
        success(res, ticket, 'تم تعيين الفني');

        // Emit real-time notification
        emitTicketUpdated(req.io, ticket, `تم تعيين فني للبلاغ: ${ticket.title}`);
    } catch (err) {
        handleError(req, res, err);
    }
};

/**
 * @swagger
 * /api/tickets/{id}/claim:
 *   post:
 *     tags: [Tickets]
 *     summary: تبنّي البلاغ — الفني يعيّن نفسه على بلاغ لم يُعيَّن لأحد
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200: { description: تم تبنّي البلاغ وأصبح معيَّناً للفني }
 *       404: { description: البلاغ غير موجود }
 *       409: { description: سبق فني آخر وتبنّى البلاغ }
 */
const claim = async (req, res) => {
    try {
        const { id } = req.params;
        // FEATURE: تبنّي البلاغ — الفني يتبنّى بلاغاً في انتظار لم يُعيَّن لأي فني
        // ATOMIC: شرطا (assigned_to IS NULL AND status = 'pending') داخل نفس جملة
        // UPDATE يمنعان سباق فنيين يتبنّان البلاغ نفسه لحظياً — أول طلب يفوز
        // والباقي يصل 409 بدل تعيين مزدوج صامت
        const result = await query(
            `UPDATE tickets
             SET assigned_to = $1, status = 'assigned', updated_at = NOW()
             WHERE id = $2 AND assigned_to IS NULL AND status = 'pending'
             RETURNING *`,
            [req.user.id, id]
        );
        if (result.rows.length === 0) {
            // نفرّق بين "غير موجود" و"سبقه فني آخر" لرسالة واضحة في الواجهة
            const existing = await query('SELECT id FROM tickets WHERE id = $1', [id]);
            if (existing.rows.length === 0) {
                return error(res, 'البلاغ غير موجود', 404);
            }
            return error(res, 'سبق فني آخر وتبنّى هذا البلاغ — اختر بلاغاً آخر', 409);
        }
        const ticket = result.rows[0];
        success(res, ticket, 'تم تبنّي البلاغ — أصبح معيَّناً لك');

        // Emit real-time notification — الإدارة والدعم يريان من تبنّى البلاغ فوراً
        emitTicketUpdated(req.io, ticket, `الفني ${req.user.full_name || req.user.username} تبنّى البلاغ: ${ticket.title}`);
    } catch (err) {
        handleError(req, res, err);
    }
};

/**
 * @swagger
 * /api/tickets/{id}/start:
 *   post:
 *     tags: [Tickets]
 *     summary: بدء العمل على البلاغ
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200: { description: تم بدء العمل }
 */
const start = async (req, res) => {
    try {
        const { id } = req.params;
        // SECURITY: الفني يعمل على بلاغه المعيَّن له فقط — لا بدء عمل على بلاغات الفنيين الآخرين
        const existing = await query('SELECT assigned_to, status FROM tickets WHERE id = $1', [id]);
        if (existing.rows.length === 0) {
            return error(res, 'البلاغ غير موجود', 404);
        }
        const current = existing.rows[0];
        if (current.assigned_to !== req.user.id) {
            return error(res, 'هذا البلاغ غير معيَّن لك — تواصل مع المدير', 403);
        }
        if (TERMINAL_STATUSES.includes(current.status)) {
            return error(res, 'لا يمكن بدء العمل على بلاغ مكتمل أو ملغي', 409);
        }
        if (current.status === 'in_progress') {
            // Idempotent: نقر مزدوج على "بدء العمل" لا يعطي خطأ ولا يرسل إشعاراً مكرراً
            const already = await query('SELECT * FROM tickets WHERE id = $1', [id]);
            return success(res, already.rows[0], 'العمل على البلاغ جارٍ بالفعل');
        }
        const result = await query(
            `UPDATE tickets SET status = 'in_progress', started_at = COALESCE(started_at, NOW()), updated_at = NOW()
             WHERE id = $1 AND status IN ('pending', 'assigned')
             RETURNING *`,
            [id]
        );
        if (result.rows.length === 0) {
            return error(res, 'تعذّر بدء العمل — تغيّرت حالة البلاغ، حدّث الصفحة', 409);
        }
        const ticket = result.rows[0];
        success(res, ticket, 'تم بدء العمل');

        // Emit real-time notification
        emitTicketUpdated(req.io, ticket, `بدأ العمل على البلاغ: ${ticket.title}`);
    } catch (err) {
        handleError(req, res, err);
    }
};

/**
 * @swagger
 * /api/tickets/{id}/complete:
 *   post:
 *     tags: [Tickets]
 *     summary: إكمال البلاغ مع ملاحظات الإكمال
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200: { description: تم الإكمال }
 */
const complete = async (req, res) => {
    try {
        const { id } = req.params;
        const { notes } = req.body;
        // SECURITY: الفني يكمل بلاغه المعيَّن له فقط
        const existing = await query('SELECT assigned_to, status FROM tickets WHERE id = $1', [id]);
        if (existing.rows.length === 0) {
            return error(res, 'البلاغ غير موجود', 404);
        }
        const current = existing.rows[0];
        if (current.assigned_to !== req.user.id) {
            return error(res, 'هذا البلاغ غير معيَّن لك — تواصل مع المدير', 403);
        }
        if (current.status === 'completed') {
            return error(res, 'تم إكمال هذا البلاغ مسبقاً', 409);
        }
        if (current.status === 'cancelled') {
            return error(res, 'لا يمكن إكمال بلاغ ملغي', 409);
        }
        if (current.status !== 'in_progress') {
            return error(res, 'يجب بدء العمل على البلاغ قبل إكماله', 409);
        }
        const noteText = typeof notes === 'string' ? notes.trim() : '';
        // ملاحظات الإتمام في عمودها المستقل — وصف البلاغ الأصلي يبقى كما هو
        const result = await query(
            `UPDATE tickets
             SET status = 'completed', completed_at = NOW(), updated_at = NOW(),
                 completion_notes = COALESCE(NULLIF($1, ''), completion_notes)
             WHERE id = $2 AND status = 'in_progress'
             RETURNING *`,
            [noteText, id]
        );
        if (result.rows.length === 0) {
            return error(res, 'تعذّر إكمال البلاغ — تغيّرت حالته، حدّث الصفحة', 409);
        }
        const ticket = result.rows[0];
        success(res, ticket, 'تم إكمال البلاغ');

        // Emit real-time notification
        emitTicketUpdated(req.io, ticket, `تم إكمال البلاغ: ${ticket.title}`);
    } catch (err) {
        handleError(req, res, err);
    }
};

module.exports = { getAll, getById, create, update, delete: deleteAction, assign, claim, start, complete };
