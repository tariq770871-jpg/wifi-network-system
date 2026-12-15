const request = require('supertest');
const { app } = require('../src/app');
const { query } = require('../src/shared/db');
const { createAuthenticatedUser } = require('./helpers/auth');

/**
 * المخازن والجرد: مخازن + كتالوج أصناف + حركات دخول/صرف/تسوية.
 * القراءة للجميع — الكتابة للمدير فقط.
 */
describe('Warehouses + inventory', () => {
    let adminToken; let techToken; let siteId; let warehouseId; let itemId;
    const stamp = Date.now();

    beforeAll(async () => {
        ({ token: adminToken } = await createAuthenticatedUser({ role: 'admin', prefix: 'wh' }));
        ({ token: techToken } = await createAuthenticatedUser({ role: 'technician', prefix: 'wh' }));
        const site = await query('INSERT INTO sites (name) VALUES ($1) RETURNING id', [`wh-site-${stamp}`]);
        siteId = site.rows[0].id;
    });

    afterAll(async () => {
        if (warehouseId) await query('DELETE FROM stock_movements WHERE warehouse_id = $1', [warehouseId]).catch(() => {});
        if (warehouseId) await query('DELETE FROM warehouses WHERE id = $1', [warehouseId]).catch(() => {});
        if (itemId) await query('DELETE FROM inventory_items WHERE id = $1', [itemId]).catch(() => {});
        if (siteId) await query('DELETE FROM sites WHERE id = $1', [siteId]).catch(() => {});
    });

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

    test('admin creates warehouse + item, duplicate item name is 409', async () => {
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

        const dup = await request(app)
            .post('/api/warehouses/items')
            .set('Authorization', `Bearer ${adminToken}`)
            .send({ name: `راوتر اختبار ${stamp}`, unit: 'قطعة' });
        expect(dup.status).toBe(409);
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
