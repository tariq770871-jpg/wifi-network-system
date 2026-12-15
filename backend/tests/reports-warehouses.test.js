const { query } = require('../src/shared/db');
const { buildReportData } = require('../src/modules/reports/reports.service');

/**
 * ربط المخازن بالتقارير: قسمَا warehouses (الرصيد الحالي) وstock_movements (سجل الحركات)
 * يعملان داخل منشئ التقارير بفلتر الشبكة والفترة نفسيهما.
 */
describe('Warehouses reports sections', () => {
    let siteId; let warehouseId; let itemId;
    const stamp = Date.now();

    afterAll(async () => {
        if (warehouseId) await query('DELETE FROM stock_movements WHERE warehouse_id = $1', [warehouseId]).catch(() => {});
        if (warehouseId) await query('DELETE FROM warehouses WHERE id = $1', [warehouseId]).catch(() => {});
        if (itemId) await query('DELETE FROM inventory_items WHERE id = $1', [itemId]).catch(() => {});
        if (siteId) await query('DELETE FROM sites WHERE id = $1', [siteId]).catch(() => {});
    }, 30000);

    test('warehouses + stock_movements sections summarize current stock and movement totals', async () => {
        const site = await query('INSERT INTO sites (name) VALUES ($1) RETURNING id', [`rep-wh-site-${stamp}`]);
        siteId = site.rows[0].id;
        const wh = await query(
            `INSERT INTO warehouses (name, site_id, is_active) VALUES ($1,$2,true) RETURNING id`,
            [`مخزن تقرير ${stamp}`, siteId]
        );
        warehouseId = wh.rows[0].id;
        const item = await query(
            `INSERT INTO inventory_items (name, unit, min_quantity) VALUES ($1,'قطعة',5) RETURNING id`,
            [`صنف تقرير ${stamp}`]
        );
        itemId = item.rows[0].id;
        await query(
            `INSERT INTO stock_movements (warehouse_id, item_id, type, quantity, note) VALUES ($1,$2,'in',10,'توريد تقرير')`,
            [warehouseId, itemId]
        );
        await query(
            `INSERT INTO stock_movements (warehouse_id, item_id, type, quantity) VALUES ($1,$2,'out',8),
                                          ($1,$2,'damage',1)`,
            [warehouseId, itemId]
        );

        const out = await buildReportData({
            sections: 'warehouses,stock_movements',
            site_id: siteId,
            from: new Date(Date.now() - 24 * 3600 * 1000).toISOString(),
            to: new Date(Date.now() + 3600 * 1000).toISOString(),
        });

        const whRow = out.sections.warehouses.rows.find((r) => r.id === warehouseId);
        expect(whRow).toBeTruthy();
        expect(Number(whRow.total_quantity)).toBe(1);
        expect(whRow.items_count).toBe(1);
        expect(whRow.low_items_count).toBe(1);
        expect(out.sections.warehouses.summary.low_stock_items).toBeGreaterThanOrEqual(1);

        const mv = out.sections.stock_movements;
        expect(mv.rows.length).toBe(3);
        expect(mv.summary.in_total).toBe(10);
        expect(mv.summary.out_total).toBe(9);
        expect(mv.rows.every((r) => r.warehouse_name)).toBe(true);
        expect(mv.rows.every((r) => r.item_name)).toBe(true);
    });
});
