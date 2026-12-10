const request = require('supertest');
const { app } = require('../src/app');
const { query } = require('../src/shared/db');
const { createAuthenticatedUser } = require('./helpers/auth');

/**
 * المرحلة 5 — الأداء
 * - كشف تكرارات الداشبورد بـGROUP BY (نفس الدلالة: كشف عالمي، عدّ بمجال الموقع)
 * - صور الجهاز خارج القائمة + لا تُمحى بتعديل فارغ
 * - فهارس trigram ‏GIN حقيقية لبحث ILIKE
 */
describe('Phase 5 performance fixes', () => {
    describe('dashboard duplicates detection (rewritten query)', () => {
        test('counts duplicates globally but scopes the count by site', async () => {
            const { token } = await createAuthenticatedUser({ role: 'admin', prefix: 'dupdet' });

            const getDuplicates = async (siteId) => {
                const res = await request(app)
                    .get(`/api/reports/dashboard${siteId ? `?site_id=${siteId}` : ''}`)
                    .set('Authorization', `Bearer ${token}`);
                expect(res.status).toBe(200);
                return res.body.data.devices.duplicates;
            };

            const stamp = Date.now();
            const hex = stamp.toString(16).padStart(12, '0').slice(-12).toUpperCase();
            const pairs = hex.match(/.{2}/g);
            const macCanon = pairs.join(':');
            const macVariant = pairs.join('-').toLowerCase();

            let siteA; let siteB; const deviceIds = [];
            try {
                const a = await request(app).post('/api/sites').set('Authorization', `Bearer ${token}`).send({ name: `dup-site-a-${stamp}` });
                expect(a.status).toBe(201);
                siteA = a.body.data.id;
                const b = await request(app).post('/api/sites').set('Authorization', `Bearer ${token}`).send({ name: `dup-site-b-${stamp}` });
                expect(b.status).toBe(201);
                siteB = b.body.data.id;

                const beforeGlobal = await getDuplicates(null);
                const beforeA = await getDuplicates(siteA);
                const beforeB = await getDuplicates(siteB);

                const insert = async (name, mac, ip, serial, siteId) => {
                    const r = await query(
                        `INSERT INTO devices (name, status, mac_address, ip_address, serial_number, site_id)
                         VALUES ($1, 'online', $2, $3, $4, $5) RETURNING id`,
                        [name, mac, ip, serial, siteId]
                    );
                    deviceIds.push(r.rows[0].id);
                    return r.rows[0].id;
                };

                const ipOf = (n) => `192.0.2.${n}`;

                await insert(`dup-a1-${stamp}`, macCanon, ipOf((stamp % 200) + 1), `SN${stamp}`, siteA);
                await insert(`dup-a2-${stamp}`, macVariant, ipOf((stamp % 200) + 2), `sn${stamp}`, siteA);
                await insert(`dup-b1-${stamp}`, macCanon, ipOf((stamp % 200) + 3), `OTHER${stamp}`, siteB);

                expect(await getDuplicates(null)).toBe(beforeGlobal + 3);
                expect(await getDuplicates(siteA)).toBe(beforeA + 2);
                expect(await getDuplicates(siteB)).toBe(beforeB + 1);
            } finally {
                if (deviceIds.length) await query('DELETE FROM devices WHERE id = ANY($1)', [deviceIds]).catch(() => {});
                if (siteA) await query('DELETE FROM sites WHERE id = $1', [siteA]).catch(() => {});
                if (siteB) await query('DELETE FROM sites WHERE id = $1', [siteB]).catch(() => {});
            }
        }, 20000);
    });

    describe('device photos (list excludes, update protects)', () => {
        test('list omits photo fields, detail includes them, empty update preserves, null clears', async () => {
            const { token } = await createAuthenticatedUser({ role: 'admin', prefix: 'photo' });
            const stamp = Date.now();
            const name = `photo-probe-${stamp}`;
            const devicePhoto = 'data:image/png;base64,PROBEAAA111';
            const customerPhoto = 'data:image/png;base64,PROBEBBB222';
            let deviceId = null;
            try {
                const created = await request(app)
                    .post('/api/devices')
                    .set('Authorization', `Bearer ${token}`)
                    .send({ name, device_photo_data: devicePhoto, customer_id_photo_data: customerPhoto });
                expect(created.status).toBe(201);
                deviceId = created.body.data.id;
                expect(deviceId).toBeTruthy();

                const list = await request(app)
                    .get(`/api/devices?search=${encodeURIComponent(name)}`)
                    .set('Authorization', `Bearer ${token}`);
                expect(list.status).toBe(200);
                const listed = (list.body.data.items || []).find((d) => d.id === deviceId);
                expect(listed).toBeTruthy();
                expect(listed).not.toHaveProperty('device_photo_data');
                expect(listed).not.toHaveProperty('customer_id_photo_data');

                const detail = await request(app).get(`/api/devices/${deviceId}`).set('Authorization', `Bearer ${token}`);
                expect(detail.status).toBe(200);
                expect(detail.body.data.device_photo_data).toBe(devicePhoto);
                expect(detail.body.data.customer_id_photo_data).toBe(customerPhoto);

                const emptyUpdate = await request(app)
                    .put(`/api/devices/${deviceId}`)
                    .set('Authorization', `Bearer ${token}`)
                    .send({ name, device_photo_data: '', customer_id_photo_data: '' });
                expect(emptyUpdate.status).toBe(200);
                const afterEmpty = await request(app).get(`/api/devices/${deviceId}`).set('Authorization', `Bearer ${token}`);
                expect(afterEmpty.body.data.device_photo_data).toBe(devicePhoto);
                expect(afterEmpty.body.data.customer_id_photo_data).toBe(customerPhoto);

                const clear = await request(app)
                    .put(`/api/devices/${deviceId}`)
                    .set('Authorization', `Bearer ${token}`)
                    .send({ device_photo_data: null });
                expect(clear.status).toBe(200);
                const afterClear = await request(app).get(`/api/devices/${deviceId}`).set('Authorization', `Bearer ${token}`);
                expect(afterClear.body.data.device_photo_data).toBeNull();
                expect(afterClear.body.data.customer_id_photo_data).toBe(customerPhoto);
            } finally {
                if (deviceId) await query('DELETE FROM devices WHERE id = $1', [deviceId]).catch(() => {});
            }
        }, 20000);
    });

    describe('trigram indexes', () => {
        test('pg_trgm installed and name index is a real GIN trigram index', async () => {
            const ext = await query("SELECT COUNT(*)::int AS n FROM pg_extension WHERE extname = 'pg_trgm'");
            expect(ext.rows[0].n).toBe(1);
            const idx = await query("SELECT indexdef FROM pg_indexes WHERE indexname = 'devices_name_trgm_idx'");
            expect(idx.rows).toHaveLength(1);
            expect(idx.rows[0].indexdef).toMatch(/USING gin/);
            expect(idx.rows[0].indexdef).toMatch(/gin_trgm_ops/);
            const siteStatus = await query("SELECT indexdef FROM pg_indexes WHERE indexname = 'devices_site_status_idx'");
            expect(siteStatus.rows).toHaveLength(1);
        });
    });

    describe('MikroTik snapshot batching + 30s cache', () => {
        const mikrotik = require('../src/modules/devices/mikrotik.service');
        const device = {
            id: 987654, ip_address: '10.0.0.99', mikrotik_api_port: 8728,
            mikrotik_username: 'monitor', mikrotik_password_encrypted: 'x',
            mikrotik_mode: 'api', is_mikrotik_linked: true,
        };

        afterEach(() => {
            mikrotik._setSnapshotFetcherForTests(null);
            mikrotik._clearMikrotikCache();
        });

        test('pickSSID prefers the running wireless interface; mapResources maps fields', () => {
            expect(mikrotik._pickSSID([
                { name: 'wlan2', ssid: 'OffNet', disabled: 'true' },
                { name: 'wlan1', ssid: 'HomeWiFi', running: 'true' },
            ])).toBe('HomeWiFi');
            expect(mikrotik._pickSSID([])).toBeNull();
            expect(mikrotik._mapResources(null)).toBeNull();
            expect(mikrotik._mapResources({
                'cpu-load': 7, 'free-memory': 1048576, 'total-memory': 2097152,
                uptime: '1d', version: '7.x', 'board-name': 'RB', 'architecture-name': 'arm',
            })).toMatchObject({ cpu_load: 7, free_memory_mb: 1, total_memory_mb: 2, board_name: 'RB' });
        });

        test('testConnection + getResources + getSSID share ONE snapshot fetch, cached 30s, refetch after expiry', async () => {
            let calls = 0;
            mikrotik._setSnapshotFetcherForTests(async () => {
                calls += 1;
                return {
                    identityName: 'RB-Test',
                    resources: { cpu_load: 3 },
                    ssid: 'HomeWiFi',
                    entries: [{ mac: 'AA:BB:CC:DD:EE:FF', ip: '10.0.0.2', identity: 'client', hostname: 'client', interface: 'ether1', source: 'neighbor' }],
                    errors: [],
                };
            });

            expect(await mikrotik.testConnection(device)).toMatchObject({ success: true, identity: 'RB-Test', ssid: 'HomeWiFi' });
            expect(await mikrotik.getResources(device)).toEqual({ cpu_load: 3 });
            expect(await mikrotik.getSSID(device)).toBe('HomeWiFi');
            const discovered = await mikrotik.fetchDiscoveryData(device);
            expect(discovered.entries).toHaveLength(1);
            expect(calls).toBe(1);

            const entry = [...mikrotik._snapshotCache.values()][0];
            entry.at = Date.now() - 31000; // تجاوز TTL ‏30 ثانية
            await mikrotik.getRouterSnapshot(device);
            expect(calls).toBe(2);
        });

        test('failed snapshot is not cached (next call retries)', async () => {
            let calls = 0;
            mikrotik._setSnapshotFetcherForTests(async () => {
                calls += 1;
                if (calls === 1) throw new Error('connect timeout');
                return { identityName: 'RB', resources: null, ssid: null, entries: [], errors: [] };
            });
            await expect(mikrotik.getRouterSnapshot(device)).rejects.toThrow('connect timeout');
            const snap = await mikrotik.getRouterSnapshot(device);
            expect(snap.identityName).toBe('RB');
            expect(calls).toBe(2);
        });
    });
});
