const { query } = require('../src/shared/db');
const mikrotik = require('../src/modules/devices/mikrotik.service');
const { _jobs } = require('../src/shared/services/scheduler.service');

/**
 * المرحلة 8 (بند 56) — مراقبة صحة الراوترات:
 * تحليل حرارة/WAN من اللقطة + مهمة مجدولة تسجل القراءات وتنبّه عند الانقطاع.
 */
describe('Router health monitoring', () => {
    describe('snapshot parsers (unit)', () => {
        test('parseTemperature extracts cpu temperature or null', () => {
            expect(mikrotik._parseTemperature([{ name: 'cpu-temperature', value: '61.5C' }])).toBe(61.5);
            expect(mikrotik._parseTemperature([{ name: 'voltage', value: '24.1' }])).toBeNull();
            expect(mikrotik._parseTemperature([])).toBeNull();
            expect(mikrotik._parseTemperature(null)).toBeNull();
        });

        test('findWan: ok / interface_down / no_default_route', () => {
            const interfaces = [{ name: 'ether1', disabled: 'false' }, { name: 'ether2', disabled: 'true' }];
            const okRoute = [{ 'dst-address': '0.0.0.0/0', gateway: '192.168.1.1', interface: 'ether1' }];
            expect(mikrotik._findWan(interfaces, okRoute)).toEqual({ status: 'ok', gateway: '192.168.1.1', interface: 'ether1' });

            const downRoute = [{ 'dst-address': '0.0.0.0/0', gateway: '192.168.1.1', interface: 'ether2' }];
            expect(mikrotik._findWan(interfaces, downRoute).status).toBe('interface_down');
            expect(mikrotik._findWan(interfaces, [])).toMatchObject({ status: 'no_default_route' });
        });
    });

    describe('routerHealthJob', () => {
        test('unreachable linked router records an offline reading row', async () => {
            const inserted = await query(
                `INSERT INTO devices (name, status, ip_address, mikrotik_api_port, mikrotik_username, mikrotik_password_encrypted, is_mikrotik_linked)
                 VALUES ($1, 'online', '127.0.0.1', 8729, 'monitor', 'x', true) RETURNING id`,
                [`health-probe-${Date.now()}`]
            );
            const deviceId = inserted.rows[0].id;
            try {
                await _jobs.routerHealthJob();
                const rows = await query(
                    'SELECT status, health_ok, cpu_load FROM device_status_logs WHERE device_id = $1 ORDER BY id DESC LIMIT 1',
                    [deviceId]
                );
                expect(rows.rows).toHaveLength(1);
                expect(rows.rows[0].status).toBe('offline');
                expect(rows.rows[0].health_ok).toBe(false);
                expect(rows.rows[0].cpu_load).toBeNull();
            } finally {
                await query('DELETE FROM devices WHERE id = $1', [deviceId]).catch(() => {});
                await query("DELETE FROM notification_log WHERE dedupe_key LIKE $1", [`router-down:${deviceId}:%`]).catch(() => {});
            }
        }, 60000);

        test('site-defined router (no linked device) records offline reading with site_id', async () => {
            const site = await query(
                `INSERT INTO sites (name, mikrotik_host, mikrotik_port, mikrotik_username, mikrotik_password_encrypted, mikrotik_enabled)
                 VALUES ($1, '127.0.0.1', 8729, 'monitor', 'x', true) RETURNING id`,
                [`health-site-${Date.now()}`]
            );
            const siteId = site.rows[0].id;
            try {
                await _jobs.routerHealthJob();
                const rows = await query(
                    'SELECT status, health_ok, device_id FROM device_status_logs WHERE site_id = $1 ORDER BY id DESC LIMIT 1',
                    [siteId]
                );
                expect(rows.rows).toHaveLength(1);
                expect(rows.rows[0].status).toBe('offline');
                expect(rows.rows[0].health_ok).toBe(false);
                expect(rows.rows[0].device_id).toBeNull();
            } finally {
                await query('DELETE FROM device_status_logs WHERE site_id = $1', [siteId]).catch(() => {});
                await query('DELETE FROM sites WHERE id = $1', [siteId]).catch(() => {});
                await query('DELETE FROM notification_log WHERE dedupe_key LIKE $1', [`router-down:site-${siteId}:%`]).catch(() => {});
            }
        }, 60000);
    });
});
