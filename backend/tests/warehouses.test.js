const request = require('supertest');
const { app } = require('../src/app');
const { query } = require('../src/shared/db');
const { createAuthenticatedUser } = require('./helpers/auth');

/**
 * المخازن والجرد: مخازن + كتالوج أصناف + حركات دخول/صرف/تسوية.
 * القراءة للجميع — الكتابة للمدير فقط.
 */
describe('Warehouses + inventory', () => {
    let adminToken; let techToken; let techId; let siteId; let warehouseId; let warehouse2Id; let itemId; let item2Id; let subCategoryId;
    const stamp = Date.now();

    beforeAll(async () => {
        ({ token: adminToken } = await createAuthenticatedUser({ role: 'admin', prefix: 'wh' }));
        const tech = await createAuthenticatedUser({ role: 'technician', prefix: 'wh' });
        techToken = tech.token; techId = tech.id;
        const site = await query('INSERT INTO sites (name) VALUES ($1) RETURNING id', [`wh-site-${stamp}`]);
        siteId = site.rows[0].id;
    });

    afterAll(async () => {
        if (warehouseId) await query('DELETE FROM stock_movements WHERE warehouse_id = $1', [warehouseId]).catch(() => {});
        if (warehouseId) await query('DELETE FROM warehouses WHERE id = $1', [warehouseId]).catch(() => {});
        if (warehouse2Id) await query('DELETE FROM stock_movements WHERE warehouse_id = $1', [warehouse2Id]).catch(() => {});
        if (warehouse2Id) await query('DELETE FROM warehouses WHERE id = $1', [warehouse2Id]).catch(() => {});
        if (item2Id) await query('DELETE FROM inventory_items WHERE id = $1', [item2Id]).catch(() => {});
        if (itemId) await query('DELETE FROM inventory_items WHERE id = $1', [itemId]).catch(() => {});
        if (subCategoryId) await query('DELETE FROM inventory_categories WHERE id = $1', [subCategoryId]).catch(() => {});
        if (siteId) await query('DELETE FROM sites WHERE id = $1', [siteId]).catch(() => {});
    }, 30000);

    test('GET /api/warehouses returns 401 without token', async () => {
        const res = await request(app).get('/api/warehouses');
        expect(res.status).toBe(401);
    });

    test('technician cannot create a warehouse (403)', async () => {
        const res = await request(app)
            .post('/api/warehouses')
            .set('Authorization', `Bearer ${techToken}`)
            .send({ name: `مخزن فني ${stamp}` });
        expect(res.status).toBe(403);
    });

    test('admin creates warehouse + item', async () => {
        const wh = await request(app)
            .post('/api/warehouses')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ name: `المخزن الرئيسي ${stamp}`, site_id: siteId, location_address: 'حي الاختبار', manager_name: 'أمين المخزن' });
        expect(wh.status).toBe(201);
        warehouseId = wh.body.data.id;
        expect(wh.body.data.site_id).toBe(siteId);

        const item = await request(app)
            .post('/api/warehouses/items')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ name: `راوتر اختبار ${stamp}`, unit: 'قطعة' });
        expect(item.status).toBe(201);
        itemId = item.body.data.id;
    });

    test('movements: in adds, out cannot exceed stock, adjust sets target', async () => {
        const inRes = await request(app)
            .post(`/api/warehouses/${warehouseId}/movements`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ item_id: itemId, type: 'in', quantity: 10, note: 'توريد أولي' });
        expect(inRes.status).toBe(201);
        expect(Number(inRes.body.data.quantity_after)).toBe(10);

        const outRes = await request(app)
            .post(`/api/warehouses/${warehouseId}/movements`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ item_id: itemId, type: 'out', quantity: 4 });
        expect(outRes.status).toBe(201);
        expect(Number(outRes.body.data.quantity_after)).toBe(6);

        const tooMuch = await request(app)
            .post(`/api/warehouses/${warehouseId}/movements`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ item_id: itemId, type: 'out', quantity: 7 });
        expect(tooMuch.status).toBe(400);

        const adjust = await request(app)
            .post(`/api/warehouses/${warehouseId}/movements`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ item_id: itemId, type: 'adjust', quantity: 3, note: 'جرد فعلي' });
        expect(adjust.status).toBe(201);
        expect(Number(adjust.body.data.quantity)).toBe(-3);
        expect(Number(adjust.body.data.quantity_after)).toBe(3);

        const detail = await request(app)
            .get(`/api/warehouses/${warehouseId}`)
            .set('Authorization', `Bearer ${techToken}`);
        expect(detail.status).toBe(200);
        expect(detail.body.data.stock).toHaveLength(1);
        expect(Number(detail.body.data.stock[0].quantity)).toBe(3);
        expect(detail.body.data.stock[0].item_id).toBe(itemId);
    });

    test('category tree: seeded roots exist, admin adds subcategory, item attaches to subcategory only', async () => {
        const cats = await request(app)
            .get('/api/warehouses/categories')
            .set('Authorization', `Bearer ${adminToken}`);
        expect(cats.status).toBe(200);
        const roots = cats.body.data.filter((c) => c.parent_id == null);
        expect(roots.map((r) => r.name)).toContain('أجهزة');
        expect(roots.map((r) => r.name)).toContain('أسلاك');
        const devicesRoot = roots.find((r) => r.name === 'أجهزة');

        const sub = await request(app)
            .post('/api/warehouses/categories')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ name: `هوائيات اختبار ${stamp}`, parent_id: devicesRoot.id });
        expect(sub.status).toBe(201);
        subCategoryId = sub.body.data.id;

        // نوع يُربط بالفرع فقط
        const item = await request(app)
            .post('/api/warehouses/items')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ name: `NanoStation اختبار ${stamp}`, unit: 'قطعة', category_id: subCategoryId });
        expect(item.status).toBe(201);
        item2Id = item.body.data.id;
        expect(item.body.data.category_id).toBe(subCategoryId);

        const dup = await request(app)
            .post('/api/warehouses/items')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ name: `NanoStation اختبار ${stamp}`, unit: 'قطعة', category_id: subCategoryId });
        expect(dup.status).toBe(409);

        // ربط نوع بالجذر مباشرة مرفوض
        const bad = await request(app)
            .post('/api/warehouses/items')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ name: `صنف جذري خاطئ ${stamp}`, category_id: devicesRoot.id });
        expect(bad.status).toBe(400);

        // عمق ثالث للتصنيفات مرفوض (الأنواع هي المستوى الثالث)
        const deep = await request(app)
            .post('/api/warehouses/categories')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ name: `عميق ${stamp}`, parent_id: subCategoryId });
        expect(deep.status).toBe(400);
    });

    test('custody: issue to technician deducts stock, return restores it, double return is 409', async () => {
        const forbidden = await request(app)
            .post('/api/warehouses/custody')
            .set('Authorization', `Bearer ${techToken}`)
            .send({ technician_id: techId, warehouse_id: warehouseId, item_id: itemId, quantity: 1 });
        expect(forbidden.status).toBe(403);

        const issued = await request(app)
            .post('/api/warehouses/custody')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ technician_id: techId, warehouse_id: warehouseId, item_id: itemId, quantity: 2, notes: 'عهدة اختبار' });
        expect(issued.status).toBe(201);
        expect(Number(issued.body.data.quantity_after)).toBe(1);
        const custodyId = issued.body.data.id;

        const active = await request(app)
            .get(`/api/warehouses/custody?technician_id=${techId}&active=true`)
            .set('Authorization', `Bearer ${adminToken}`);
        expect(active.body.data.some((c) => c.id === custodyId)).toBe(true);

        const returned = await request(app)
            .post(`/api/warehouses/custody/${custodyId}/return`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({});
        expect(returned.status).toBe(200);
        expect(Number(returned.body.data.quantity_after)).toBe(3);

        const again = await request(app)
            .post(`/api/warehouses/custody/${custodyId}/return`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({});
        expect(again.status).toBe(409);
    });

    test('units: seeded قطعة/متر exist, admin adds a unit, duplicate unit is 409', async () => {
        const list = await request(app)
            .get('/api/warehouses/units')
            .set('Authorization', `Bearer ${adminToken}`);
        expect(list.status).toBe(200);
        expect(list.body.data.map((u) => u.name)).toContain('قطعة');
        expect(list.body.data.map((u) => u.name)).toContain('متر');
        const piece = list.body.data.find((u) => u.name === 'قطعة');

        const created = await request(app)
            .post('/api/warehouses/units')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ name: `وحدة اختبار ${stamp}` });
        expect(created.status).toBe(201);
        expect(Number(created.body.data.sort_order)).toBeGreaterThan(0);

        const dup = await request(app)
            .post('/api/warehouses/units')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ name: `وحدة اختبار ${stamp}` });
        expect(dup.status).toBe(409);

        const byTech = await request(app)
            .post('/api/warehouses/units')
            .set('Authorization', `Bearer ${techToken}`)
            .send({ name: `وحدة فني ${stamp}` });
        expect(byTech.status).toBe(403);
        expect(piece).toBeTruthy();
    });

    test('item edit + min quantity flags low stock; damage reduces and void restores', async () => {
        const edited = await request(app)
            .put(`/api/warehouses/items/${itemId}`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ min_quantity: 10 });
        expect(edited.status).toBe(200);
        expect(Number(edited.body.data.min_quantity)).toBe(10);

        const detailMin = await request(app)
            .get(`/api/warehouses/${warehouseId}`)
            .set('Authorization', `Bearer ${adminToken}`);
        const line = detailMin.body.data.stock.find((s) => s.item_id === itemId);
        expect(line.low_stock).toBe(true);

        const inRes = await request(app)
            .post(`/api/warehouses/${warehouseId}/movements`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ item_id: itemId, type: 'in', quantity: 5 });
        expect(Number(inRes.body.data.quantity_after)).toBe(8);

        const damage = await request(app)
            .post(`/api/warehouses/${warehouseId}/movements`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ item_id: itemId, type: 'damage', quantity: 2, note: 'تلف' });
        expect(damage.status).toBe(201);
        expect(Number(damage.body.data.quantity_after)).toBe(6);

        const voided = await request(app)
            .post(`/api/warehouses/movements/${damage.body.data.id}/void`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ reason: 'إلغاء اختبار' });
        expect(voided.status).toBe(200);
        expect(Number(voided.body.data.quantity_after)).toBe(8);

        const again = await request(app)
            .post(`/api/warehouses/movements/${damage.body.data.id}/void`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({});
        expect(again.status).toBe(409);
    });

    test('transfer moves quantity between warehouses and rejects insufficient stock', async () => {
        const wh2 = await request(app)
            .post('/api/warehouses')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ name: `مخزن الوجهة ${stamp}` });
        expect(wh2.status).toBe(201);
        warehouse2Id = wh2.body.data.id;

        const tooMuch = await request(app)
            .post(`/api/warehouses/${warehouseId}/transfer`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ item_id: itemId, to_warehouse_id: warehouse2Id, quantity: 99 });
        expect(tooMuch.status).toBe(400);

        const moved = await request(app)
            .post(`/api/warehouses/${warehouseId}/transfer`)
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ item_id: itemId, to_warehouse_id: warehouse2Id, quantity: 3 });
        expect(moved.status).toBe(201);
        expect(Number(moved.body.data.source_quantity_after)).toBe(5);
        expect(Number(moved.body.data.dest_quantity_after)).toBe(3);
    });

    test('delete warehouse with movements archives it instead of deleting', async () => {
        const res = await request(app)
            .delete(`/api/warehouses/${warehouseId}`)
            .set('Authorization', `Bearer ${adminToken}`);
        expect(res.status).toBe(200);
        expect(res.body.data.archived).toBe(true);
        expect(res.body.data.is_active).toBe(false);

        const list = await request(app)
            .get('/api/warehouses')
            .set('Authorization', `Bearer ${adminToken}`);
        expect(list.body.data.some((w) => w.id === warehouseId)).toBe(false);

        const all = await request(app)
            .get('/api/warehouses?include_inactive=true')
            .set('Authorization', `Bearer ${adminToken}`);
        expect(all.body.data.some((w) => w.id === warehouseId)).toBe(true);
    });
});
