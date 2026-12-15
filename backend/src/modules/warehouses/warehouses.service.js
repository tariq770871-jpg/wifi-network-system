/**
 * Warehouses Service — المخازن والجرد
 * ------------------------------------------------
 * مخازن (مواضع حفظ المعدات) + كتالوج أصناف + حركات مخزون (دخول/صرف/تسوية).
 * الكمية الحالية لأي صنف في مخزن = مجموع حركاته حتى الآن:
 *   in: +quantity | out: -quantity | adjust: quantity الموقّع (فرق التسوية)
 * الكتابة للمدير فقط (مفروضة في المسارات) — القراءة لكل الأدوار.
 */
const { query, pool } = require('../../shared/db');

const QTY_EXPR = `COALESCE(SUM(CASE WHEN m.type = 'out' THEN -m.quantity ELSE m.quantity END), 0)`;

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
                COALESCE(st.total_quantity, 0) AS total_quantity
         FROM warehouses w
         LEFT JOIN sites s ON s.id = w.site_id
         LEFT JOIN users u ON u.id = w.created_by
         LEFT JOIN (
             SELECT warehouse_id, COUNT(DISTINCT item_id)::int AS items_count, SUM(qty) AS total_quantity
             FROM (
                 SELECT warehouse_id, item_id,
                        SUM(CASE WHEN type = 'out' THEN -quantity ELSE quantity END) AS qty
                 FROM stock_movements GROUP BY warehouse_id, item_id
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
        `SELECT i.id AS item_id, i.name, i.unit,
                ${QTY_EXPR} AS quantity,
                MAX(m.created_at) AS last_movement_at
         FROM stock_movements m
         JOIN inventory_items i ON i.id = m.item_id
         WHERE m.warehouse_id = $1
         GROUP BY i.id, i.name, i.unit
         ORDER BY i.name ASC`,
        [id]
    );
    const movements = await query(
        `SELECT m.*, i.name AS item_name, i.unit, u.full_name AS created_by_name
         FROM stock_movements m
         JOIN inventory_items i ON i.id = m.item_id
         LEFT JOIN users u ON u.id = m.created_by
         WHERE m.warehouse_id = $1
         ORDER BY m.id DESC LIMIT 50`,
        [id]
    );
    return {
        ...wh.rows[0],
        stock: stock.rows.map((r) => ({ ...r, quantity: toNum(r.quantity) })),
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

/** كتالوج الأصناف (أنواع المعدات/المواد القابلة للتخزين) */
async function listItems(queryParams = {}) {
    const conditions = [];
    const params = [];
    if (queryParams.include_inactive !== 'true') conditions.push('is_active = true');
    if (queryParams.search) {
        params.push(`%${String(queryParams.search).trim()}%`);
        conditions.push(`name ILIKE $${params.length}`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const result = await query(`SELECT * FROM inventory_items ${where} ORDER BY name ASC`, params);
    return result.rows;
}

async function createItem(fields) {
    try {
        const result = await query(
            `INSERT INTO inventory_items (name, unit, notes)
             VALUES ($1, $2, $3) RETURNING *`,
            [
                String(fields.name).trim(),
                fields.unit ? String(fields.unit).trim() || 'قطعة' : 'قطعة',
                fields.notes ? String(fields.notes).trim() || null : null,
            ]
        );
        return result.rows[0];
    } catch (err) {
        if (err.code === '23505') throw httpError(409, 'اسم الصنف موجود مسبقًا في الكتالوج');
        throw err;
    }
}

/**
 * حركة مخزون واحدة داخل معاملة مقفولة على صف المخزن (تسلسل الحركات لكل مخزن):
 * - in: quantity > 0 تُضاف
 * - out: quantity > 0 لا تتجاوز المتاح
 * - adjust: quantity هي الكمية المستهدفة المطلقة (>= 0) ويُحفظ فرق التسوية موقّعًا
 */
async function createMovement(warehouseId, fields, userId) {
    const itemId = Number(fields.item_id);
    const type = String(fields.type || '');
    const qty = Number(fields.quantity);
    if (!['in', 'out', 'adjust'].includes(type)) throw httpError(400, 'نوع الحركة غير صالح (in/out/adjust)');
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
        if (type === 'out') {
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
            : type === 'out' ? current - storedQty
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

module.exports = {
    listWarehouses, getWarehouse, createWarehouse, updateWarehouse, deleteWarehouse,
    listItems, createItem, createMovement,
};
