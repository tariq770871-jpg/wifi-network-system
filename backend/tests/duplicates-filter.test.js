const request = require('supertest');
const { app } = require('../src/app');
const { query } = require('../src/shared/db');
const { createAuthenticatedUser } = require('./helpers/auth');

/**
 * فلتر الأجهزة المكررة (device_filter=duplicates):
 * كان EXISTS مترابطاً (~7-15 ثانية على الإنتاج) — صار تجميعاً GROUP BY (~10ms)
 * بنفس الدلالة: تكرار بماك مطبّع أو IP مقصوص أو سيريال مطبّع.
 */
describe('Devices duplicates filter (grouped CTE)', () => {
    test('returns normalized MAC/IP/serial duplicates and excludes uniques', async () => {
        const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'dup' });
        const stamp = Date.now();
        const ids = [];
        const mk = async (name, mac, ip, serial) => {
            const r = await query(
                `INSERT INTO devices (name, mac_address, ip_address, serial_number, status)
                 VALUES ($1, $2, $3, $4, 'offline') RETURNING id`,
                [name, mac, ip, serial]
            );
            ids.push(r.rows[0].id);
            return r.rows[0].id;
        };

        try {
            // زوج ماك مكرر بصيغتين مختلفتين (فواصل وحالة)
            const macA = await mk(`dup-mac-a-${stamp}`, 'AA:BB:CC:DD:EE:01', `10.99.${stamp % 200}.201`, null);
            const macB = await mk(`dup-mac-b-${stamp}`, 'aa-bb-cc-dd-ee-01', `10.99.${stamp % 200}.202`, null);
            // زوج IP مكرر (الثاني بمسافات — BTRIM في المطابقة)
            const ipA = await mk(`dup-ip-a-${stamp}`, 'AA:BB:CC:DD:EE:03', '10.99.0.55', null);
            const ipB = await mk(`dup-ip-b-${stamp}`, 'AA:BB:CC:DD:EE:04', ' 10.99.0.55 ', null);
            // زوج سيريال مكرر بحالتين
            const snA = await mk(`dup-sn-a-${stamp}`, 'AA:BB:CC:DD:EE:05', `10.99.${stamp % 200}.205`, 'SN-DUP-1');
            const snB = await mk(`dup-sn-b-${stamp}`, 'AA:BB:CC:DD:EE:06', `10.99.${stamp % 200}.206`, 'sn-dup-1');
            // فريد تماماً — يجب استبعاده
            const unique = await mk(`dup-unique-${stamp}`, 'AA:BB:CC:DD:EE:07', `10.99.${stamp % 200}.207`, 'SN-UNIQUE-7');

            const res = await request(app)
                .get('/api/devices?device_filter=duplicates&limit=500')
                .set('Authorization', `Bearer ${admin.token}`);
            expect(res.status).toBe(200);
            const got = (res.body.data.items || []).map((d) => d.id);
            for (const id of [macA, macB, ipA, ipB, snA, snB]) {
                expect(got).toContain(id);
            }
            expect(got).not.toContain(unique);
            expect(res.body.data.pagination.total).toBeGreaterThanOrEqual(6);
        } finally {
            await query('DELETE FROM devices WHERE id = ANY($1)', [ids]).catch(() => {});
        }
    }, 60000);
});
