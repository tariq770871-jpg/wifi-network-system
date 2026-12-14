const request = require('supertest');
const { app } = require('../src/app');
const { query } = require('../src/shared/db');
const { buildReportData } = require('../src/modules/reports/reports.service');
const { createAuthenticatedUser } = require('./helpers/auth');

/**
 * تقرير «الأجهزة كثيرة الانقطاع» + الأقسام الشاملة الجديدة:
 * - عدّ الانقطاعات ومددها داخل الفترة من device_disconnect_events
 * - بلا فترة (الحالي/أونلاين): المنقطعون الآن فقط
 * - أقسام audit_logs/discovery/tracking/signal تعمل بفلاتر التاريخ
 */
describe('Disconnect report + universal sections', () => {
    test('disconnect counts/durations by range, current-only preset, and new sections smoke', async () => {
        const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'disrep' });
        const tech = await createAuthenticatedUser({ role: 'technician', prefix: 'disrep' });
        const stamp = Date.now();
        const H = 3600 * 1000;
        const now = Date.now();
        const iso = (ms) => new Date(ms).toISOString();
        const macFor = (n) => (stamp * 10 + n).toString(16).padStart(12, '0').slice(-12).toUpperCase().match(/.{2}/g).join(':');

        let siteId; let routeId; let branchId;
        const deviceIds = [];
        try {
            const site = await query('INSERT INTO sites (name) VALUES ($1) RETURNING id', [`disrep-site-${stamp}`]);
            siteId = site.rows[0].id;
            const route = await query('INSERT INTO network_routes (name, site_id) VALUES ($1, $2) RETURNING id', [`disrep-route-${stamp}`, siteId]);
            routeId = route.rows[0].id;
            const branch = await query('INSERT INTO network_branches (route_id, name) VALUES ($1, $2) RETURNING id', [routeId, `disrep-branch-${stamp}`]);
            branchId = branch.rows[0].id;

            const mkDevice = async (name, fields) => {
                const r = await query(
                    `INSERT INTO devices (name, status, mac_address, ip_address, site_id, route_id, branch_id, first_seen_at, last_seen, offline_since)
                     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
                    [name, fields.status, fields.mac, fields.ip, siteId, routeId, branchId,
                     fields.firstSeen, fields.lastSeen, fields.offlineSince || null]
                );
                deviceIds.push(r.rows[0].id);
                return r.rows[0].id;
            };
            const mkEvent = async (deviceId, type, atMs) => {
                await query(
                    `INSERT INTO device_disconnect_events (device_id, event_type, occurred_at, source) VALUES ($1,$2,$3,'test')`,
                    [deviceId, type, iso(atMs)]
                );
            };

            // A: انقطاعان مكتملان (ساعتان + 30 دقيقة)، حالياً متصل
            const devA = await mkDevice(`disrep-a-${stamp}`, {
                status: 'online', mac: macFor(1), ip: `10.97.${stamp % 200}.11`,
                firstSeen: iso(now - 10 * 24 * H), lastSeen: iso(now - 1 * H),
            });
            await mkEvent(devA, 'offline', now - 2 * 24 * H);
            await mkEvent(devA, 'online', now - 2 * 24 * H + 2 * H);
            await mkEvent(devA, 'offline', now - 1 * 24 * H);
            await mkEvent(devA, 'online', now - 1 * 24 * H + 30 * 60000);

            // B: منقطع حالياً منذ 3 ساعات (حلقة مفتوحة)
            const devB = await mkDevice(`disrep-b-${stamp}`, {
                status: 'offline', mac: macFor(2), ip: `10.97.${stamp % 200}.12`,
                firstSeen: iso(now - 20 * 24 * H), lastSeen: iso(now - 3 * H), offlineSince: iso(now - 3 * H),
            });
            await mkEvent(devB, 'offline', now - 3 * H);

            // C: متصل بلا أي أحداث — لا يجب أن يظهر
            const devC = await mkDevice(`disrep-c-${stamp}`, {
                status: 'online', mac: macFor(3), ip: `10.97.${stamp % 200}.13`,
                firstSeen: iso(now - 5 * 24 * H), lastSeen: iso(now - 10 * 60000),
            });

            // فترة 7 أيام
            const week = await buildReportData({
                sections: 'disconnects',
                from: iso(now - 7 * 24 * H), to: iso(now + H),
            });
            const weekRows = week.sections.disconnects.rows;
            const rowA = weekRows.find((r) => r.id === devA);
            const rowB = weekRows.find((r) => r.id === devB);
            expect(rowA).toBeTruthy();
            expect(rowA.offline_count).toBe(2);
            expect(rowA.offline_minutes).toBe(150);
            expect(rowA.offline_duration).toBe('2 س 30 د');
            expect(rowA.current_offline_since).toBeFalsy();
            expect(rowB).toBeTruthy();
            expect(rowB.offline_count).toBe(1);
            expect(rowB.offline_minutes).toBe(180);
            expect(rowB.current_offline_since).toBeTruthy();
            expect(weekRows.some((r) => r.id === devC)).toBe(false);
            expect(week.sections.disconnects.summary.currently_offline).toBeGreaterThanOrEqual(1);
            expect(week.sections.disconnects.summary.affected_devices).toBeGreaterThanOrEqual(2);

            // فترة 24 ساعة: A بانقطاع واحد 30 دقيقة فقط
            const day = await buildReportData({
                sections: 'disconnects',
                from: iso(now - 24 * H), to: iso(now + H),
            });
            const dayA = day.sections.disconnects.rows.find((r) => r.id === devA);
            expect(dayA.offline_count).toBe(1);
            expect(dayA.offline_minutes).toBe(30);

            // بلا فترة (الحالي/أونلاين): المنقطعون الآن فقط — A وC مستبعدان
            const current = await buildReportData({ sections: 'disconnects' });
            const curIds = current.sections.disconnects.rows.map((r) => r.id);
            expect(curIds).toContain(devB);
            expect(curIds).not.toContain(devA);
            expect(curIds).not.toContain(devC);

            // أقسام شاملة جديدة: تدقيق/مزامنة/تتبع/إشارة
            await query(
                `INSERT INTO audit_logs (user_id, username, role, action, entity_type, entity_id, method, path, status_code, ip)
                 VALUES ($1, $2, 'admin', 'repfix.audit', 'device', '1', 'POST', '/api/devices', 201, '127.0.0.1')`,
                [admin.id, admin.username]
            );
            await query(
                `INSERT INTO discovery_sync_log (status, trigger_type, routers_total, routers_ok, seen_count, new_count, offline_count, error)
                 VALUES ('success', 'manual', 2, 2, 5, 1, 1, 'repfix-probe')`
            );
            await query(
                `INSERT INTO tracking_logs (user_id, lat, lng, battery, signal_dbm) VALUES ($1, 15.123, 44.456, 88, -70)`,
                [tech.id]
            );
            await query(
                `INSERT INTO signal_readings (user_id, lat, lng, signal_dbm, ssid) VALUES ($1, 15.1, 44.4, -60, 'RepFixNet')`,
                [tech.id]
            );
            await query(
                `INSERT INTO signal_readings (user_id, lat, lng, signal_dbm, ssid) VALUES ($1, 15.2, 44.5, -80, 'RepFixNet')`,
                [tech.id]
            );

            const universal = await buildReportData({
                sections: 'audit_logs,discovery,tracking,signal',
                from: iso(now - 7 * 24 * H), to: iso(now + H),
            });
            expect(universal.sections.audit_logs.rows.some((r) => r.action === 'repfix.audit')).toBe(true);
            expect(universal.sections.audit_logs.summary.total).toBeGreaterThanOrEqual(1);
            expect(universal.sections.discovery.rows.some((r) => r.error === 'repfix-probe')).toBe(true);
            expect(universal.sections.discovery.summary.total_runs).toBeGreaterThanOrEqual(1);
            const trackRow = universal.sections.tracking.rows.find((r) => r.user_id === tech.id);
            expect(trackRow).toBeTruthy();
            expect(trackRow.points_count).toBeGreaterThanOrEqual(1);
            expect(Number(trackRow.last_battery)).toBe(88);
            const sigRow = universal.sections.signal.rows.find((r) => r.ssid === 'RepFixNet');
            expect(sigRow).toBeTruthy();
            expect(Number(sigRow.readings_count)).toBe(2);
            expect(Number(sigRow.avg_dbm)).toBe(-70);
        } finally {
            await query('DELETE FROM signal_readings WHERE ssid = $1', ['RepFixNet']).catch(() => {});
            await query('DELETE FROM tracking_logs WHERE user_id = $1 AND lat = 15.123', [tech.id]).catch(() => {});
            await query(`DELETE FROM discovery_sync_log WHERE error = 'repfix-probe'`).catch(() => {});
            await query(`DELETE FROM audit_logs WHERE action = 'repfix.audit'`).catch(() => {});
            await query('DELETE FROM devices WHERE id = ANY($1)', [deviceIds]).catch(() => {});
            if (branchId) await query('DELETE FROM network_branches WHERE id = $1', [branchId]).catch(() => {});
            if (routeId) await query('DELETE FROM network_routes WHERE id = $1', [routeId]).catch(() => {});
            if (siteId) await query('DELETE FROM sites WHERE id = $1', [siteId]).catch(() => {});
        }
    }, 90000);

    test('disconnect timeline endpoint buckets events per day within range', async () => {
        const admin = await createAuthenticatedUser({ role: 'admin', prefix: 'tl' });
        const stamp = Date.now();
        const H = 3600 * 1000;
        const now = Date.now();
        const iso = (ms) => new Date(ms).toISOString();
        let deviceId;
        try {
            const dev = await query(
                `INSERT INTO devices (name, status, mac_address, ip_address, first_seen_at, last_seen)
                 VALUES ($1, 'online', $2, $3, $4, $5) RETURNING id`,
                [`tl-dev-${stamp}`,
                 (stamp * 10 + 9).toString(16).padStart(12, '0').slice(-12).toUpperCase().match(/.{2}/g).join(':'),
                 `10.95.${stamp % 200}.9`, iso(now - 30 * 24 * H), iso(now - 10 * 60000)]
            );
            deviceId = dev.rows[0].id;
            const dayInfo = (await query(
                `SELECT (CURRENT_DATE - 2)::text AS day,
                        ((CURRENT_DATE - 2) + TIME '10:00')::timestamptz::text AS offline_at,
                        ((CURRENT_DATE - 2) + TIME '11:00')::timestamptz::text AS online_at,
                        (NOW() - INTERVAL '20 minutes')::text AS recent_at,
                        (NOW() - INTERVAL '20 days')::text AS old_at`
            )).rows[0];
            const ev = async (type, at) => query(
                `INSERT INTO device_disconnect_events (device_id, event_type, occurred_at, source) VALUES ($1,$2,$3,'test-timeline')`,
                [deviceId, type, at]
            );
            await ev('offline', dayInfo.offline_at);
            await ev('online', dayInfo.online_at);
            await ev('offline', dayInfo.recent_at);
            await ev('offline', dayInfo.old_at); // خارج نطاق 7 أيام

            const res = await request(app)
                .get('/api/reports/disconnect-timeline?days=7')
                .set('Authorization', `Bearer ${admin.token}`);
            expect(res.status).toBe(200);
            const series = res.body.data.series;
            expect(series).toHaveLength(7);
            const totalOffline = series.reduce((a, d) => a + d.offline_events, 0);
            expect(totalOffline).toBeGreaterThanOrEqual(2);
            // اليوم والحدثان يُحسبان بتوقيت القاعدة نفسه (CURRENT_DATE) لا بتوقيت Node:
            // كان الفرق بين UTC وAsia/Riyadh يُسقط حدث online خارج الحاوية عند منتصف الليل.
            const twoDaysAgo = dayInfo.day;
            const bucket = series.find((d) => d.date === twoDaysAgo);
            expect(bucket).toBeTruthy();
            expect(bucket.offline_events).toBeGreaterThanOrEqual(1);
            expect(bucket.online_events).toBeGreaterThanOrEqual(1);

            const bad = await request(app)
                .get('/api/reports/disconnect-timeline?days=999')
                .set('Authorization', `Bearer ${admin.token}`);
            expect(bad.status).toBe(400);
        } finally {
            if (deviceId) await query('DELETE FROM devices WHERE id = $1', [deviceId]).catch(() => {});
        }
    }, 60000);
});
