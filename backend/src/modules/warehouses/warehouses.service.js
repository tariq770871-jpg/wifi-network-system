/**
 * Warehouses Service — المخازن والجرد
 * ------------------------------------------------
 * مخازن (مواضع حفظ المعدات) + كتالوج أصناف + حركات مخزون (دخول/صرف/تسوية).
 * الكمية الحالية لأي صنف في مخزن = مجموع حركاته حتى الآن:
 *   in: +quantity | out: -quantity | adjust: quantity الموقّع (فرق التسوية)
 * الكتابة للمدير فقط (مفروضة في المسارات) — القراءة لكل الأدوار.
 */
const { query, pool } = require('../../shared/db');
const crypto = require('crypto');

const QTY_EXPR = `COALESCE(SUM(CASE WHEN m.voided_at IS NOT NULL THEN 0 WHEN m.type IN ('out', 'damage') THEN -m.quantity ELSE m.quantity END), 0)`;

function toNum(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
}

function httpError(statusCode, message) {
    const err = new Error(message);
    err.statusCode = statusCode;
    return err;
}

/** قائمة المخازن مع عدد الأصناف المخزنة وإجمالي الكميات لكل مخزن */
async function listWarehouses(queryParams = {}) {
    const conditions = [];
    const params = [];
    if (queryParams.include_inactive !== 'true') conditions.push('w.is_active = true');
    if (queryParams.search) {
        params.push(`%${String(queryParams.search).trim()}%`);
        const p = `$${params.length}`;
        conditions.push(`(w.name ILIKE ${p} OR w.location_address ILIKE ${p} OR w.manager_name ILIKE ${p})`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const result = await query(
        `SELECT w.*, s.name AS site_name, u.full_name AS created_by_name,
                COALESCE(st.items_count, 0)::int AS items_count,
                COALESCE(st.total_quantity, 0) AS total_quantity,
                COALESCE(st.low_items_count, 0)::int AS low_items_count
         FROM warehouses w
         LEFT JOIN sites s ON s.id = w.site_id
         LEFT JOIN users u ON u.id = w.created_by
         LEFT JOIN (
             SELECT warehouse_id, COUNT(DISTINCT item_id)::int AS items_count, SUM(qty) AS total_quantity,
                    COUNT(*) FILTER (WHERE min_q > 0 AND qty <= min_q)::int AS low_items_count
             FROM (
                 SELECT m.warehouse_id, m.item_id, i.min_quantity AS min_q,
                        SUM(CASE WHEN m.voided_at IS NOT NULL THEN 0
                                 WHEN m.type IN ('out','damage') THEN -m.quantity
                                 ELSE m.quantity END) AS qty
                 FROM stock_movements m
                 JOIN inventory_items i ON i.id = m.item_id
                 GROUP BY m.warehouse_id, m.item_id, i.min_quantity
             ) per_item
             GROUP BY warehouse_id
         ) st ON st.warehouse_id = w.id
         ${where}
         ORDER BY w.created_at DESC`,
        params
    );
    return result.rows.map((r) => ({ ...r, total_quantity: toNum(r.total_quantity) }));
}

/** مخزن واحد + أسطر مخزونه الحالية + آخر الحركات */
async function getWarehouse(id) {
    const wh = await query(
        `SELECT w.*, s.name AS site_name, u.full_name AS created_by_name
         FROM warehouses w
         LEFT JOIN sites s ON s.id = w.site_id
         LEFT JOIN users u ON u.id = w.created_by
         WHERE w.id = $1`,
        [id]
    );
    if (!wh.rows[0]) return null;
    const stock = await query(
        `SELECT i.id AS item_id, i.name, COALESCE(iu.name, i.unit) AS unit, i.min_quantity,
                CASE WHEN p.name IS NOT NULL THEN p.name || ' ← ' || c.name
                     WHEN c.name IS NOT NULL THEN c.name ELSE 'بدون تصنيف' END AS category_path,
                ${QTY_EXPR} AS quantity,
                MAX(m.created_at) AS last_movement_at
         FROM stock_movements m
         JOIN inventory_items i ON i.id = m.item_id
         LEFT JOIN inventory_units iu ON iu.id = i.unit_id
         LEFT JOIN inventory_categories c ON c.id = i.category_id
         LEFT JOIN inventory_categories p ON p.id = c.parent_id
         WHERE m.warehouse_id = $1
         GROUP BY i.id, i.name, i.unit, iu.name, c.name, p.name, i.min_quantity
         ORDER BY i.name ASC`,
        [id]
    );
    const movements = await query(
        `SELECT m.*, i.name AS item_name, COALESCE(iu.name, i.unit) AS unit, u.full_name AS created_by_name
         FROM stock_movements m
         JOIN inventory_items i ON i.id = m.item_id
         LEFT JOIN inventory_units iu ON iu.id = i.unit_id
         LEFT JOIN users u ON u.id = m.created_by
         WHERE m.warehouse_id = $1
         ORDER BY m.id DESC LIMIT 50`,
        [id]
    );
    return {
        ...wh.rows[0],
        stock: stock.rows.map((r) => {
            const quantity = toNum(r.quantity);
            const minQuantity = toNum(r.min_quantity);
            return { ...r, quantity, min_quantity: minQuantity, low_stock: minQuantity > 0 && quantity <= minQuantity };
        }),
        movements: movements.rows.map((r) => ({ ...r, quantity: toNum(r.quantity) })),
    };
}

async function createWarehouse(fields, userId) {
    const result = await query(
        `INSERT INTO warehouses (name, site_id, location_address, manager_name, manager_phone, notes, is_active, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
        [
            String(fields.name).trim(),
            fields.site_id ? Number(fields.site_id) : null,
            fields.location_address ? String(fields.location_address).trim() || null : null,
            fields.manager_name ? String(fields.manager_name).trim() || null : null,
            fields.manager_phone ? String(fields.manager_phone).trim() || null : null,
            fields.notes ? String(fields.notes).trim() || null : null,
            fields.is_active === undefined ? true : !!fields.is_active,
            userId,
        ]
    );
    return result.rows[0];
}

async function updateWarehouse(id, fields) {
    const allowed = ['name', 'site_id', 'location_address', 'manager_name', 'manager_phone', 'notes', 'is_active'];
    const sets = [];
    const params = [];
    for (const key of allowed) {
        if (fields[key] !== undefined) {
            params.push(key === 'is_active' ? !!fields[key]
                : key === 'site_id' ? (fields[key] ? Number(fields[key]) : null)
                : fields[key] === '' ? null : fields[key]);
            sets.push(`${key} = $${params.length}`);
        }
    }
    if (sets.length === 0) return null;
    params.push(id);
    const result = await query(
        `UPDATE warehouses SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${params.length} RETURNING *`,
        params
    );
    return result.rows[0] || null;
}

/**
 * حذف مخزن — إذا وُجدت له حركات مخزون يُؤرشَف (is_active=false) بدل الحذف
 * حتى لا تضيع سجلات الجرد؛ والمخزن الخالي تمامًا يُحذف فعليًا.
 */
async function deleteWarehouse(id) {
    const used = await query('SELECT COUNT(*)::int AS n FROM stock_movements WHERE warehouse_id = $1', [id]);
    if (used.rows[0].n > 0) {
        const result = await query(
            `UPDATE warehouses SET is_active = false, updated_at = NOW() WHERE id = $1 RETURNING *, true AS archived`,
            [id]
        );
        return result.rows[0] || null;
    }
    const result = await query('DELETE FROM warehouses WHERE id = $1 RETURNING *', [id]);
    return result.rows[0] ? { ...result.rows[0], archived: false } : null;
}

/** كتالوج الأصناف (أنواع المعدات/المواد القابلة للتخزين) مع مسار تصنيفها في الشجرة */
async function listItems(queryParams = {}) {
    const conditions = [];
    const params = [];
    if (queryParams.include_inactive !== 'true') conditions.push('i.is_active = true');
    if (queryParams.search) {
        params.push(`%${String(queryParams.search).trim()}%`);
        conditions.push(`i.name ILIKE $${params.length}`);
    }
    if (queryParams.category_id) {
        params.push(Number(queryParams.category_id));
        conditions.push(`i.category_id = $${params.length}`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const result = await query(
        `SELECT i.*, c.name AS category_name, p.name AS parent_category_name,
                CASE WHEN p.name IS NOT NULL THEN p.name || ' ← ' || c.name
                     WHEN c.name IS NOT NULL THEN c.name ELSE 'بدون تصنيف' END AS category_path
         FROM inventory_items i
         LEFT JOIN inventory_categories c ON c.id = i.category_id
         LEFT JOIN inventory_categories p ON p.id = c.parent_id
         ${where} ORDER BY i.name ASC`,
        params
    );
    return result.rows;
}

async function createItem(fields) {
    // النوع يُربط بفرع تصنيف (مستوى ثانٍ) لا بجذر رئيسي — الشجرة: رئيسي ← فرعي ← نوع
    let categoryId = null;
    if (fields.category_id) {
        const cat = await query('SELECT id, parent_id, is_active FROM inventory_categories WHERE id = $1', [Number(fields.category_id)]);
        if (!cat.rows[0]) throw httpError(400, 'فرع التصنيف غير موجود');
        if (!cat.rows[0].is_active) throw httpError(400, 'فرع التصنيف مؤرشف');
        if (cat.rows[0].parent_id == null) throw httpError(400, 'الأنواع تُربط بالفروع لا بالتصنيفات الرئيسية — اختر فرعًا');
        categoryId = cat.rows[0].id;
    }
    // وحدة الصنف: unit_id من قائمة الوحدات إن وُجد، وإلا نص حر قديم يُطابَق مع وحدة موجودة إن وجدت
    let unitId = null;
    let unitName = 'قطعة';
    if (fields.unit_id) {
        const u = await query('SELECT id, name, is_active FROM inventory_units WHERE id = $1', [Number(fields.unit_id)]);
        if (!u.rows[0]) throw httpError(400, 'الوحدة غير موجودة');
        if (!u.rows[0].is_active) throw httpError(400, 'الوحدة مؤرشفة');
        unitId = u.rows[0].id;
        unitName = u.rows[0].name;
    } else if (fields.unit && String(fields.unit).trim()) {
        unitName = String(fields.unit).trim();
        const existing = await query(
            `SELECT id, name FROM inventory_units WHERE LOWER(name) = LOWER($1) AND is_active = true LIMIT 1`,
            [unitName]
        );
        if (existing.rows[0]) { unitId = existing.rows[0].id; unitName = existing.rows[0].name; }
    }
    try {
        const result = await query(
            `INSERT INTO inventory_items (name, unit, notes, category_id, unit_id, min_quantity)
             VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
            [
                String(fields.name).trim(),
                unitName,
                fields.notes ? String(fields.notes).trim() || null : null,
                categoryId,
                unitId,
                Number(fields.min_quantity) > 0 ? Number(fields.min_quantity) : 0,
            ]
        );
        return result.rows[0];
    } catch (err) {
        if (err.code === '23505') throw httpError(409, 'اسم الصنف موجود مسبقًا في هذا الفرع');
        throw err;
    }
}

/**
 * حركة مخزون واحدة داخل معاملة مقفولة على صف المخزن (تسلسل الحركات لكل مخزن):
 * - in: quantity > 0 تُضاف
 * - out/damage: quantity > 0 لا تتجاوز المتاح (صرف أو إتلاف)
 * - adjust: quantity هي الكمية المستهدفة المطلقة (>= 0) ويُحفظ فرق التسوية موقّعًا
 */
async function createMovement(warehouseId, fields, userId) {
    const itemId = Number(fields.item_id);
    const type = String(fields.type || '');
    const qty = Number(fields.quantity);
    if (!['in', 'out', 'adjust', 'damage'].includes(type)) throw httpError(400, 'نوع الحركة غير صالح (in/out/adjust/damage)');
    if (!Number.isFinite(qty) || qty < 0 || (type !== 'adjust' && qty === 0)) {
        throw httpError(400, 'كمية الحركة غير صالحة');
    }
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const wh = await client.query('SELECT id, is_active FROM warehouses WHERE id = $1 FOR UPDATE', [warehouseId]);
        if (!wh.rows[0]) throw httpError(404, 'المخزن غير موجود');
        if (!wh.rows[0].is_active) throw httpError(400, 'المخزن مؤرشف — لا تُضاف له حركات');
        const item = await client.query('SELECT id, name, unit, is_active FROM inventory_items WHERE id = $1 FOR UPDATE', [itemId]);
        if (!item.rows[0]) throw httpError(404, 'الصنف غير موجود في الكتالوج');
        if (!item.rows[0].is_active) throw httpError(400, 'الصنف مؤرشف');

        const currentRes = await client.query(
            `SELECT ${QTY_EXPR} AS qty FROM stock_movements m WHERE m.warehouse_id = $1 AND m.item_id = $2`,
            [warehouseId, itemId]
        );
        const current = toNum(currentRes.rows[0].qty);

        let storedQty;
        if (type === 'out' || type === 'damage') {
            if (qty > current) {
                throw httpError(400, `الكمية المتاحة (${current}) لا تكفي للصرف المطلوب (${qty})`);
            }
            storedQty = qty;
        } else if (type === 'adjust') {
            const delta = qty - current;
            if (delta === 0) throw httpError(400, 'الكمية المستهدفة مطابقة للمتاح حاليًا — لا حاجة لتسوية');
            storedQty = delta;
        } else {
            storedQty = qty;
        }

        const inserted = await client.query(
            `INSERT INTO stock_movements (warehouse_id, item_id, type, quantity, note, created_by)
             VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
            [warehouseId, itemId, type, storedQty, fields.note ? String(fields.note).trim() || null : null, userId]
        );
        await client.query('COMMIT');
        const after = type === 'in' ? current + storedQty
            : type === 'out' || type === 'damage' ? current - storedQty
            : qty;
        return {
            ...inserted.rows[0],
            quantity: toNum(inserted.rows[0].quantity),
            item_name: item.rows[0].name,
            unit: item.rows[0].unit,
            quantity_after: after,
        };
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
    } finally {
        client.release();
    }
}

/**
 * شجرة التصنيفات: جذور (أجهزة/أسلاك/توابع تركيب/معدات) ← فروع يضيفها المدير يدويًا.
 * الأنواع (inventory_items) أوراق الشجرة. العمق الأقصى للتصنيفات مستويان.
 */
async function listCategories(queryParams = {}) {
    const includeInactive = queryParams.include_inactive === 'true';
    const result = await query(
        `SELECT c.*, p.name AS parent_name,
                CASE WHEN p.name IS NOT NULL THEN p.name || ' ← ' || c.name ELSE c.name END AS path,
                (SELECT COUNT(*)::int FROM inventory_categories ch WHERE ch.parent_id = c.id) AS children_count,
                (SELECT COUNT(*)::int FROM inventory_items i WHERE i.category_id = c.id) AS items_count
         FROM inventory_categories c
         LEFT JOIN inventory_categories p ON p.id = c.parent_id
         ${includeInactive ? '' : 'WHERE c.is_active = true AND (c.parent_id IS NULL OR p.is_active = true)'}
         ORDER BY COALESCE(c.parent_id, c.id), c.sort_order, c.name ASC`
    );
    return result.rows;
}

async function createCategory(fields) {
    const name = String(fields.name || '').trim();
    if (!name) throw httpError(400, 'اسم التصنيف مطلوب');
    const parentId = fields.parent_id ? Number(fields.parent_id) : null;
    if (parentId) {
        const parent = await query('SELECT id, parent_id, is_active FROM inventory_categories WHERE id = $1', [parentId]);
        if (!parent.rows[0]) throw httpError(400, 'التصنيف الأب غير موجود');
        if (!parent.rows[0].is_active) throw httpError(400, 'التصنيف الأب مؤرشف');
        if (parent.rows[0].parent_id != null) {
            throw httpError(400, 'العمق الأقصى للتصنيفات مستويان (رئيسي ← فرعي) — الأنواع تُضاف تحت الفروع مباشرة');
        }
    }
    const dup = await query(
        `SELECT id FROM inventory_categories
          WHERE parent_id IS NOT DISTINCT FROM $1 AND LOWER(name) = LOWER($2)`,
        [parentId, name]
    );
    if (dup.rowCount) throw httpError(409, 'يوجد تصنيف بنفس الاسم في هذا المستوى مسبقًا');
    const result = await query(
        `INSERT INTO inventory_categories (name, parent_id, sort_order) VALUES ($1,$2,$3) RETURNING *`,
        [name, parentId, Number(fields.sort_order) || 0]
    );
    return result.rows[0];
}

async function updateCategory(id, fields) {
    const allowed = ['name', 'is_active', 'sort_order'];
    const sets = [];
    const params = [];
    for (const key of allowed) {
        if (fields[key] !== undefined) {
            params.push(key === 'is_active' ? !!fields[key]
                : key === 'sort_order' ? Number(fields[key]) || 0
                : fields[key] === '' ? null : String(fields[key]).trim());
            sets.push(`${key} = $${params.length}`);
        }
    }
    if (sets.length === 0) return null;
    if (fields.name !== undefined) {
        const current = await query('SELECT parent_id FROM inventory_categories WHERE id = $1', [id]);
        if (!current.rows[0]) return null;
        const dup = await query(
            `SELECT id FROM inventory_categories
              WHERE id <> $1 AND parent_id IS NOT DISTINCT FROM $2 AND LOWER(name) = LOWER($3)`,
            [id, current.rows[0].parent_id, String(fields.name).trim()]
        );
        if (dup.rowCount) throw httpError(409, 'يوجد تصنيف بنفس الاسم في هذا المستوى مسبقًا');
    }
    params.push(id);
    const result = await query(
        `UPDATE inventory_categories SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${params.length} RETURNING *`,
        params
    );
    return result.rows[0] || null;
}

/** أرشفة تصنيف (لا حذف — مساراته التاريخية في الجرد تبقى مفهومة) */
async function archiveCategory(id) {
    const result = await query(
        `UPDATE inventory_categories SET is_active = false, updated_at = NOW() WHERE id = $1 RETURNING *`,
        [id]
    );
    return result.rows[0] || null;
}

/** عهد الفنيين: سجل العهدات المسلمة (نشطة ومُعادة) مع أسماء الفني/المخزن/الصنف */
async function listCustody(queryParams = {}) {
    const conditions = [];
    const params = [];
    if (queryParams.technician_id) {
        params.push(Number(queryParams.technician_id));
        conditions.push(`cu.technician_id = $${params.length}`);
    }
    if (queryParams.active === 'true') conditions.push('cu.returned_at IS NULL');
    if (queryParams.active === 'false') conditions.push('cu.returned_at IS NOT NULL');
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const result = await query(
        `SELECT cu.*, u.full_name AS technician_name, u.username AS technician_username,
                w.name AS warehouse_name, i.name AS item_name, COALESCE(uu.name, i.unit) AS unit,
                iu.full_name AS issued_by_name, ru.full_name AS returned_by_name
         FROM technician_custody cu
         JOIN users u ON u.id = cu.technician_id
         JOIN warehouses w ON w.id = cu.warehouse_id
         JOIN inventory_items i ON i.id = cu.item_id
         LEFT JOIN inventory_units uu ON uu.id = i.unit_id
         LEFT JOIN users iu ON iu.id = cu.issued_by
         LEFT JOIN users ru ON ru.id = cu.returned_by
         ${where}
         ORDER BY (cu.returned_at IS NOT NULL), cu.issued_at DESC`,
        params
    );
    return result.rows.map((r) => ({ ...r, quantity: toNum(r.quantity) }));
}

/**
 * تسليم عهدة لفني: تخصم من مخزون المخزن بحركة out مرتبطة بالعهدة.
 * تُستدعى عند إضافة فني جديد (بند اختياري في النموذج) أو لاحقًا من إدارة العهد.
 */
async function issueCustody(fields, userId) {
    const technicianId = Number(fields.technician_id);
    const warehouseId = Number(fields.warehouse_id);
    const itemId = Number(fields.item_id);
    const qty = Number(fields.quantity);
    if (!Number.isFinite(qty) || qty <= 0) throw httpError(400, 'كمية العهدة غير صالحة');
    const tech = await query(`SELECT id, full_name, role FROM users WHERE id = $1`, [technicianId]);
    if (!tech.rows[0]) throw httpError(404, 'الفني غير موجود');
    if (tech.rows[0].role !== 'technician') throw httpError(400, 'العهدة تُسجَّل للفنيين فقط');

    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const wh = await client.query('SELECT id, name, is_active FROM warehouses WHERE id = $1 FOR UPDATE', [warehouseId]);
        if (!wh.rows[0]) throw httpError(404, 'المخزن غير موجود');
        if (!wh.rows[0].is_active) throw httpError(400, 'المخزن مؤرشف');
        const item = await client.query('SELECT id, name, unit, is_active FROM inventory_items WHERE id = $1 FOR UPDATE', [itemId]);
        if (!item.rows[0]) throw httpError(404, 'الصنف غير موجود في الكتالوج');
        if (!item.rows[0].is_active) throw httpError(400, 'الصنف مؤرشف');

        const currentRes = await client.query(
            `SELECT ${QTY_EXPR} AS qty FROM stock_movements m WHERE m.warehouse_id = $1 AND m.item_id = $2`,
            [warehouseId, itemId]
        );
        const current = toNum(currentRes.rows[0].qty);
        if (qty > current) {
            throw httpError(400, `الكمية المتاحة (${current}) لا تكفي لتسليم العهدة (${qty})`);
        }
        const noteText = fields.notes ? String(fields.notes).trim() : '';
        const custody = await client.query(
            `INSERT INTO technician_custody (technician_id, warehouse_id, item_id, quantity, notes, issued_by)
             VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
            [technicianId, warehouseId, itemId, qty, noteText || null, userId]
        );
        const custodyId = custody.rows[0].id;
        const moveNote = `عهدة للفني ${tech.rows[0].full_name}${noteText ? ` — ${noteText}` : ''}`;
        await client.query(
            `INSERT INTO stock_movements (warehouse_id, item_id, type, quantity, note, created_by, custody_id)
             VALUES ($1,$2,'out',$3,$4,$5,$6)`,
            [warehouseId, itemId, qty, moveNote, userId, custodyId]
        );
        await client.query('COMMIT');
        return {
            ...custody.rows[0],
            quantity: toNum(custody.rows[0].quantity),
            technician_name: tech.rows[0].full_name,
            warehouse_name: wh.rows[0].name,
            item_name: item.rows[0].name,
            unit: item.rows[0].unit,
            quantity_after: current - qty,
        };
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
    } finally {
        client.release();
    }
}

/** إرجاع عهدة: تعيد الكمية للمخزن بحركة in مرتبطة وتختم العهدة مُعادة */
async function returnCustody(id, userId) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const existing = await client.query(
            `SELECT * FROM technician_custody WHERE id = $1 FOR UPDATE`,
            [id]
        );
        const custody = existing.rows[0];
        if (!custody) throw httpError(404, 'العهدة غير موجودة');
        if (custody.returned_at) throw httpError(409, 'تم إرجاع هذه العهدة مسبقًا');
        const wh = await client.query('SELECT id, name FROM warehouses WHERE id = $1 FOR UPDATE', [custody.warehouse_id]);
        if (!wh.rows[0]) throw httpError(404, 'المخزن غير موجود');
        await client.query(
            `INSERT INTO stock_movements (warehouse_id, item_id, type, quantity, note, created_by, custody_id)
             VALUES ($1,$2,'in',$3,'إرجاع عهدة',$4,$5)`,
            [custody.warehouse_id, custody.item_id, custody.quantity, userId, custody.id]
        );
        const updated = await client.query(
            `UPDATE technician_custody SET returned_at = NOW(), returned_by = $2
              WHERE id = $1 RETURNING *`,
            [id, userId]
        );
        const currentRes = await client.query(
            `SELECT ${QTY_EXPR} AS qty FROM stock_movements m WHERE m.warehouse_id = $1 AND m.item_id = $2`,
            [custody.warehouse_id, custody.item_id]
        );
        await client.query('COMMIT');
        return {
            ...updated.rows[0],
            quantity: toNum(updated.rows[0].quantity),
            warehouse_name: wh.rows[0].name,
            quantity_after: toNum(currentRes.rows[0].qty),
        };
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
    } finally {
        client.release();
    }
}

/** قائمة وحدات القياس للأصناف (تُدار من المدير وتظهر في اختيار وحدة الصنف) */
async function listUnits(queryParams = {}) {
    const result = await query(
        `SELECT * FROM inventory_units
          ${queryParams.include_inactive === 'true' ? '' : 'WHERE is_active = true'}
          ORDER BY sort_order, name ASC`
    );
    return result.rows;
}

async function createUnit(fields) {
    const name = String(fields.name || '').trim();
    if (!name) throw httpError(400, 'اسم الوحدة مطلوب');
    const dup = await query('SELECT id FROM inventory_units WHERE LOWER(name) = LOWER($1)', [name]);
    if (dup.rowCount) throw httpError(409, 'الوحدة موجودة مسبقًا');
    const sortOrder = fields.sort_order !== undefined && fields.sort_order !== null && fields.sort_order !== ''
        ? Number(fields.sort_order)
        : null;
    const result = await query(
        `INSERT INTO inventory_units (name, sort_order)
         VALUES ($1, COALESCE($2, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM inventory_units)))
         RETURNING *`,
        [name, sortOrder]
    );
    return result.rows[0];
}

async function updateUnit(id, fields) {
    const allowed = ['name', 'is_active', 'sort_order'];
    const sets = [];
    const params = [];
    for (const key of allowed) {
        if (fields[key] !== undefined) {
            params.push(key === 'is_active' ? !!fields[key]
                : key === 'sort_order' ? Number(fields[key]) || 0
                : String(fields[key]).trim());
            sets.push(`${key} = $${params.length}`);
        }
    }
    if (sets.length === 0) return null;
    if (fields.name !== undefined) {
        const dup = await query(
            `SELECT id FROM inventory_units WHERE id <> $1 AND LOWER(name) = LOWER($2)`,
            [id, String(fields.name).trim()]
        );
        if (dup.rowCount) throw httpError(409, 'الوحدة موجودة مسبقًا');
    }
    params.push(id);
    const result = await query(
        `UPDATE inventory_units SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${params.length} RETURNING *`,
        params
    );
    return result.rows[0] || null;
}

async function archiveUnit(id) {
    const result = await query(
        `UPDATE inventory_units SET is_active = false, updated_at = NOW() WHERE id = $1 RETURNING *`,
        [id]
    );
    return result.rows[0] || null;
}

/** تعديل صنف كتالوج (الاسم/الفرع/الوحدة/الحد الأدنى/الحالة/ملاحظات) — المدير فقط عبر المسارات */
async function updateItem(id, fields) {
    const sets = [];
    const params = [];
    if (fields.name !== undefined) {
        if (!String(fields.name).trim()) throw httpError(400, 'اسم الصنف مطلوب');
        params.push(String(fields.name).trim());
        sets.push(`name = $${params.length}`);
    }
    if (fields.category_id !== undefined) {
        let categoryId = null;
        if (fields.category_id) {
            const cat = await query('SELECT id, parent_id, is_active FROM inventory_categories WHERE id = $1', [Number(fields.category_id)]);
            if (!cat.rows[0]) throw httpError(400, 'فرع التصنيف غير موجود');
            if (!cat.rows[0].is_active) throw httpError(400, 'فرع التصنيف مؤرشف');
            if (cat.rows[0].parent_id == null) throw httpError(400, 'الأنواع تُربط بالفروع لا بالتصنيفات الرئيسية');
            categoryId = cat.rows[0].id;
        }
        params.push(categoryId);
        sets.push(`category_id = $${params.length}`);
    }
    if (fields.unit_id !== undefined) {
        let unitId = null;
        let unitName = null;
        if (fields.unit_id) {
            const u = await query('SELECT id, name, is_active FROM inventory_units WHERE id = $1', [Number(fields.unit_id)]);
            if (!u.rows[0]) throw httpError(400, 'الوحدة غير موجودة');
            if (!u.rows[0].is_active) throw httpError(400, 'الوحدة مؤرشفة');
            unitId = u.rows[0].id;
            unitName = u.rows[0].name;
        }
        params.push(unitId);
        sets.push(`unit_id = $${params.length}`);
        if (unitName) {
            params.push(unitName);
            sets.push(`unit = $${params.length}`);
        }
    }
    if (fields.min_quantity !== undefined) {
        const minQ = Number(fields.min_quantity);
        if (!Number.isFinite(minQ) || minQ < 0) throw httpError(400, 'الحد الأدنى للكمية غير صالح');
        params.push(minQ);
        sets.push(`min_quantity = $${params.length}`);
    }
    if (fields.is_active !== undefined) {
        params.push(!!fields.is_active);
        sets.push(`is_active = $${params.length}`);
    }
    if (fields.notes !== undefined) {
        params.push(fields.notes ? String(fields.notes).trim() || null : null);
        sets.push(`notes = $${params.length}`);
    }
    if (sets.length === 0) return null;
    try {
        params.push(id);
        const result = await query(
            `UPDATE inventory_items SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $${params.length} RETURNING *`,
            params
        );
        return result.rows[0] || null;
    } catch (err) {
        if (err.code === '23505') throw httpError(409, 'اسم الصنف موجود مسبقًا في هذا الفرع');
        throw err;
    }
}

/**
 * إلغاء حركة مخزون (void) — سجل الحركة يبقى ظاهرًا موسومًا ملغى ولا يدخل في الكميات.
 * يُرفض إن كان سيجعل كمية الصنف سالبة، أو إن كانت الحركة مرتبطة بعهدة (تُلغى بإرجاع العهدة).
 */
async function voidMovement(id, userId, reason) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const found = await client.query('SELECT * FROM stock_movements WHERE id = $1 FOR UPDATE', [id]);
        const movement = found.rows[0];
        if (!movement) throw httpError(404, 'الحركة غير موجودة');
        if (movement.voided_at) throw httpError(409, 'الحركة ملغاة مسبقًا');
        if (movement.custody_id) throw httpError(400, 'حركات العهد لا تُلغى مباشرة — أرجع العهدة من إدارة العهد');
        const currentRes = await client.query(
            `SELECT ${QTY_EXPR} AS qty FROM stock_movements m WHERE m.warehouse_id = $1 AND m.item_id = $2`,
            [movement.warehouse_id, movement.item_id]
        );
        const current = toNum(currentRes.rows[0].qty);
        const q = toNum(movement.quantity);
        const effect = movement.type === 'in' ? -q
            : movement.type === 'adjust' ? -q
            : q;
        if (current + effect < 0) {
            throw httpError(400, 'إلغاء هذه الحركة يجعل كمية الصنف سالبة — ألغِ الحركات اللاحقة أولًا');
        }
        const updated = await client.query(
            `UPDATE stock_movements SET voided_at = NOW(), voided_by = $2, void_reason = $3
              WHERE id = $1 RETURNING *`,
            [id, userId, reason ? String(reason).trim() || null : null]
        );
        await client.query('COMMIT');
        return { ...updated.rows[0], quantity: toNum(updated.rows[0].quantity), quantity_after: current + effect };
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
    } finally {
        client.release();
    }
}

/**
 * تحويل كمية صنف بين مخزنين: حركة out من المصدر وحركة in للوجهة بنفس transfer_id
 * داخل معاملة واحدة مقفولة على صفوف المخزنين بالترتيب (منع الجمود).
 */
async function transferStock(sourceWarehouseId, fields, userId) {
    const itemId = Number(fields.item_id);
    const destId = Number(fields.to_warehouse_id);
    const qty = Number(fields.quantity);
    if (!Number.isFinite(qty) || qty <= 0) throw httpError(400, 'كمية التحويل غير صالحة');
    if (destId === Number(sourceWarehouseId)) throw httpError(400, 'مخزن الوجهة يجب أن يختلف عن المصدر');
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const whs = await client.query(
            `SELECT id, name, is_active FROM warehouses WHERE id IN ($1,$2) ORDER BY id FOR UPDATE`,
            [sourceWarehouseId, destId]
        );
        const source = whs.rows.find((w) => Number(w.id) === Number(sourceWarehouseId));
        const dest = whs.rows.find((w) => Number(w.id) === destId);
        if (!source) throw httpError(404, 'مخزن المصدر غير موجود');
        if (!dest) throw httpError(404, 'مخزن الوجهة غير موجود');
        if (!source.is_active) throw httpError(400, 'مخزن المصدر مؤرشف');
        if (!dest.is_active) throw httpError(400, 'مخزن الوجهة مؤرشف');
        const item = await client.query('SELECT id, name, unit, is_active FROM inventory_items WHERE id = $1 FOR UPDATE', [itemId]);
        if (!item.rows[0]) throw httpError(404, 'الصنف غير موجود في الكتالوج');
        if (!item.rows[0].is_active) throw httpError(400, 'الصنف مؤرشف');

        const qtyOf = async (wid) => {
            const r = await client.query(
                `SELECT ${QTY_EXPR} AS qty FROM stock_movements m WHERE m.warehouse_id = $1 AND m.item_id = $2`,
                [wid, itemId]
            );
            return toNum(r.rows[0].qty);
        };
        const sourceQty = await qtyOf(sourceWarehouseId);
        if (qty > sourceQty) {
            throw httpError(400, `الكمية المتاحة بالمصدر (${sourceQty}) لا تكفي للتحويل (${qty})`);
        }
        const destQty = await qtyOf(destId);
        const transferId = crypto.randomUUID();
        const noteText = fields.note ? String(fields.note).trim() : '';
        const outRow = await client.query(
            `INSERT INTO stock_movements (warehouse_id, item_id, type, quantity, note, created_by, transfer_id)
             VALUES ($1,$2,'out',$3,$4,$5,$6) RETURNING *`,
            [sourceWarehouseId, itemId, qty, `تحويل إلى مخزن ${dest.name}${noteText ? ` — ${noteText}` : ''}`, userId, transferId]
        );
        const inRow = await client.query(
            `INSERT INTO stock_movements (warehouse_id, item_id, type, quantity, note, created_by, transfer_id)
             VALUES ($1,$2,'in',$3,$4,$5,$6) RETURNING *`,
            [destId, itemId, qty, `تحويل من مخزن ${source.name}${noteText ? ` — ${noteText}` : ''}`, userId, transferId]
        );
        await client.query('COMMIT');
        return {
            out_movement: outRow.rows[0],
            in_movement: inRow.rows[0],
            transfer_id: transferId,
            source_quantity_after: sourceQty - qty,
            dest_quantity_after: destQty + qty,
        };
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
    } finally {
        client.release();
    }
}

module.exports = {
    listWarehouses, getWarehouse, createWarehouse, updateWarehouse, deleteWarehouse,
    listItems, createItem, createMovement,
    listCategories, createCategory, updateCategory, archiveCategory,
    listCustody, issueCustody, returnCustody,
    listUnits, createUnit, updateUnit, archiveUnit,
    updateItem, voidMovement, transferStock,
};
