const request = require('supertest');
const { app } = require('../src/app');
const { query } = require('../src/shared/db');
const { buildReportData } = require('../src/modules/reports/reports.service');
const { createAuthenticatedUser } = require('./helpers/auth');

/**
 * تقرير الشبكات اللحظي (network_snapshot):
 * صحة المسارات %، فروع، أجهزة مسجلة/متصلة الآن/منقطعة الآن/مكررة/قيد المراجعة
 * بانتظار الموافقة — كلها بلقطة وقت الإنشاء + نص تلقائي لكل شبكة.
 */
describe('Network snapshot report', () => {
    test('per-site health, live counts, duplicates/review/pending, router status and narrative', async () => {
        const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'snap' });
        const stamp = Date.now();
        const siteName = `snap-site-${stamp}`;
        const macFor = (n) => (stamp * 10 + n).toString(16).padStart(12, '0').slice(-12).toUpperCase().match(/.{2}/g).join(':');
        const macCanon = macFor(1);
        const macVariant = macCanon.replace(/:/g, '-').toLowerCase();
        const ids = { devices: [] };
        let siteId; let healthyRouteId; let partialRouteId; let branchId;

        try {
            const site = await query('INSERT INTO sites (name) VALUES ($1) RETURNING id', [siteName]);
            siteId = site.rows[0].id;
            const r1 = await query(
                `INSERT INTO network_routes (name, site_id, status) VALUES ($1, $2, 'healthy') RETURNING id`,
                [`snap-route-ok-${stamp}`, siteId]
            );
            healthyRouteId = r1.rows[0].id;
            const r2 = await query(
                `INSERT INTO network_routes (name, site_id, status) VALUES ($1, $2, 'partial_outage') RETURNING id`,
                [`snap-route-partial-${stamp}`, siteId]
            );
            partialRouteId = r2.rows[0].id;
            const br = await query(
                'INSERT INTO network_branches (route_id, name) VALUES ($1, $2) RETURNING id',
                [healthyRouteId, `snap-branch-${stamp}`]
            );
            branchId = br.rows[0].id;

            const mkDevice = async (name, fields) => {
                const r = await query(
                    `INSERT INTO devices (name, status, mac_address, ip_address, site_id, route_id, branch_id,
                        approval_status, in_review, deleted_at, is_mikrotik_linked, mikrotik_username, mikrotik_password_encrypted)
                     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
                    [
                        name, fields.status || 'online', fields.mac, fields.ip, siteId,
                        fields.routeId ?? healthyRouteId, fields.branchId ?? branchId,
                        fields.approval || 'approved', fields.inReview || false, fields.deletedAt || null,
                        fields.linked || false, fields.linked ? 'admin' : null, fields.linked ? 'x' : null,
                    ]
                );
                ids.devices.push(r.rows[0].id);
                return r.rows[0].id;
            };

            await mkDevice(`snap-on1-${stamp}`, { mac: macCanon, ip: `10.96.${stamp % 200}.1` });
            await mkDevice(`snap-on2-${stamp}`, { mac: macVariant, ip: `10.96.${stamp % 200}.2` });
            await mkDevice(`snap-off-${stamp}`, { status: 'offline', mac: macFor(3), ip: `10.96.${stamp % 200}.3` });
            await mkDevice(`snap-del-${stamp}`, { mac: macFor(4), ip: `10.96.${stamp % 200}.4`, deletedAt: new Date() });
            await mkDevice(`snap-rev-${stamp}`, { mac: macFor(5), ip: `10.96.${stamp % 200}.5`, inReview: true });
            await mkDevice(`snap-pend-${stamp}`, { mac: macFor(6), ip: `10.96.${stamp % 200}.6`, approval: 'pending' });
            await mkDevice(`snap-router-${stamp}`, {
                // عنوان فريد داخل نفس الشبكة الفرعية: كان 10.96.0.1 يتصادم مع
                // on1 عندما يكون stamp % 200 = 0 فيُحتسب الراوتر مكرراً (3 بدل 2).
                mac: macFor(7), ip: `10.96.${stamp % 200}.7`, linked: true,
            });

            const out = await buildReportData({ sections: 'network_snapshot', site_id: siteId });
            const row = out.sections.network_snapshot.rows.find((r) => r.site_id === siteId);
            expect(row).toBeTruthy();
            expect(row.routes_total).toBe(2);
            expect(row.routes_healthy).toBe(1);
            expect(row.routes_partial).toBe(1);
            expect(row.route_health_pct).toBe(50);
            expect(row.branches_count).toBe(1);
            expect(row.devices_total).toBe(4);
            expect(row.devices_online).toBe(3);
            expect(row.devices_offline).toBe(1);
            expect(row.duplicates).toBe(2);
            expect(row.in_review_count).toBe(1);
            expect(row.pending_count).toBe(1);
            expect(row.router_status).toBe('متصل');
            expect(row.narrative).toContain(siteName);
            expect(row.narrative).toContain('50%');
            expect(row.narrative).toContain('متصل الآن 3');
            expect(out.sections.network_snapshot.narratives.length).toBeGreaterThanOrEqual(1);
            expect(out.sections.network_snapshot.summary.devices_total).toBeGreaterThanOrEqual(4);

            // عبر HTTP أيضاً (تحقق المعاملات + شكل الاستجابة)
            const res = await request(app)
                .get(`/api/reports/builder?sections=network_snapshot&site_id=${siteId}`)
                .set('Authorization', `Bearer ${admin.token}`);
            expect(res.status).toBe(200);
            expect(res.body.data.sections.network_snapshot.rows.some((r) => r.site_id === siteId)).toBe(true);
        } finally {
            await query('DELETE FROM devices WHERE id = ANY($1)', [ids.devices]).catch(() => {});
            if (branchId) await query('DELETE FROM network_branches WHERE id = $1', [branchId]).catch(() => {});
            for (const rid of [healthyRouteId, partialRouteId]) {
                if (rid) await query('DELETE FROM network_routes WHERE id = $1', [rid]).catch(() => {});
            }
            if (siteId) await query('DELETE FROM sites WHERE id = $1', [siteId]).catch(() => {});
        }
    }, 90000);
});
