const { query } = require('../db');
const { emitToRoles } = require('../realtime');
const discovery = require('../../modules/devices/discovery.service');
const signalService = require('../../modules/signal/signal.service');
const mikrotik = require('../../modules/devices/mikrotik.service');
const scheduledReports = require('../../modules/reports/scheduled-reports.service');
const logger = require('../utils/logger');

const timers = [];
let started = false;

function envBool(name, def = false) {
  const v = process.env[name];
  if (v == null || v === '') return def;
  return ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase());
}
function envInt(name, def) {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : def;
}

function isNightQuiet(now = new Date()) {
  if (!envBool('NOTIFY_NIGHT_QUIET_ENABLED', true)) return false;
  const start = envInt('NOTIFY_NIGHT_QUIET_START_HOUR', 23); // 23:00
  const end = envInt('NOTIFY_NIGHT_QUIET_END_HOUR', 6);      // 06:00
  const h = now.getHours();
  if (start === end) return false;
  if (start < end) return h >= start && h < end;
  return h >= start || h < end; // crosses midnight
}

async function hasNotification(dedupeKey) {
  const r = await query('SELECT 1 FROM notification_log WHERE dedupe_key=$1 LIMIT 1', [dedupeKey]);
  return r.rowCount > 0;
}
async function markNotification(dedupeKey, eventType, entityType, entityId, payload) {
  await query(
    `INSERT INTO notification_log (dedupe_key, event_type, entity_type, entity_id, payload)
     VALUES ($1,$2,$3,$4,$5::jsonb) ON CONFLICT (dedupe_key) DO NOTHING`,
    [dedupeKey, eventType, entityType || null, entityId || null, JSON.stringify(payload || {})]
  );
}
async function emitOperationalNotification({ event, payload, roles, dedupeKey, eventType, entityType, entityId, respectNightQuiet = true }) {
  if (respectNightQuiet && isNightQuiet()) return { skipped: 'night_quiet' };
  if (dedupeKey && await hasNotification(dedupeKey)) return { skipped: 'dedupe' };
  emitToRoles(event, payload, roles);
  if (dedupeKey) await markNotification(dedupeKey, eventType || event, entityType || null, entityId || null, payload);
  return { sent: true };
}

async function syncDiscoveryJob() {
  if (!envBool('SCHEDULER_DISCOVERY_SYNC_ENABLED', true)) return;
  try {
    await discovery.syncAllRouters('auto');
  } catch (e) {
    logger.error('[Scheduler] discovery sync failed:', e.message);
  }
}

async function disconnectCheckJob() {
  if (!envBool('SCHEDULER_DISCONNECT_CHECK_ENABLED', true)) return;
  const staleMinutes = envInt('DISCOVERY_OFFLINE_STALE_MINUTES', 10);
  try {
    // Mark stale online auto-discovered/known-discovery devices as offline (minute-level check).
    // Keep logic conservative: only devices with last_seen and discovery origin.
    const r = await query(
      `UPDATE devices SET
          status='offline',
          offline_since = CASE
            WHEN offline_since IS NOT NULL AND offline_since >= CURRENT_DATE THEN offline_since
            ELSE NOW()
          END,
          offline_ignored_at = NULL,
          updated_at = NOW()
        WHERE status='online'
          AND last_seen IS NOT NULL
          AND last_seen < NOW() - ($1::int * INTERVAL '1 minute')
          AND (is_auto_discovered = true OR discovery_source IS NOT NULL)
        RETURNING id, name, site_id, route_id, last_seen`,
      [staleMinutes]
    );

    const rows = r.rows || [];
    for (const d of rows.slice(0, 30)) {
      const meta = await query(
        `SELECT s.name AS site_name, r.name AS route_name
           FROM devices d
           LEFT JOIN sites s ON s.id=d.site_id
           LEFT JOIN network_routes r ON r.id=d.route_id
          WHERE d.id=$1`,
        [d.id]
      ).catch(() => ({ rows: [] }));
      const m = meta.rows[0] || {};
      const parts = [d.name];
      if (m.site_name) parts.push(`الشبكة: ${m.site_name}`);
      if (m.route_name) parts.push(`المسار: ${m.route_name}`);
      const dayKey = new Date().toISOString().slice(0, 10);
      await emitOperationalNotification({
        event: 'device:offline',
        payload: {
          id: d.id,
          name: d.name,
          site_id: d.site_id,
          site_name: m.site_name || null,
          route_name: m.route_name || null,
          message: `جهاز طفي (انقطع عن الاتصال): ${parts.join(' — ')}`,
        },
        roles: ['admin', 'support', 'technician'],
        dedupeKey: `device-offline:${d.id}:${dayKey}`,
        eventType: 'device_offline',
        entityType: 'device',
        entityId: d.id,
        respectNightQuiet: true,
      });
    }
  } catch (e) {
    logger.error('[Scheduler] disconnect check failed:', e.message);
  }
}

async function missingDevicesJob() {
  if (!envBool('SCHEDULER_MISSING_DEVICE_ALERTS_ENABLED', true)) return;
  const days = envInt('MISSING_DEVICE_DAYS', 7);
  try {
    const r = await query(
      `SELECT d.id, d.name, d.site_id, s.name AS site_name, r.name AS route_name, d.last_seen
         FROM devices d
         LEFT JOIN sites s ON s.id=d.site_id
         LEFT JOIN network_routes r ON r.id=d.route_id
        WHERE d.last_seen IS NOT NULL
          AND d.last_seen < NOW() - ($1::int * INTERVAL '1 day')
          AND COALESCE(d.is_home_device,false)=false
        ORDER BY d.last_seen ASC
        LIMIT 100`,
      [days]
    );
    for (const d of r.rows || []) {
      const parts = [d.name];
      if (d.site_name) parts.push(`الشبكة: ${d.site_name}`);
      if (d.route_name) parts.push(`المسار: ${d.route_name}`);
      // once per last_seen bucket (resets if device seen again later and becomes missing again)
      const bucket = new Date(d.last_seen).toISOString().slice(0, 10);
      await emitOperationalNotification({
        event: 'device:missing',
        payload: {
          id: d.id,
          name: d.name,
          site_id: d.site_id,
          site_name: d.site_name || null,
          route_name: d.route_name || null,
          message: `جهاز مفقود لم يُرَ منذ ${days}+ أيام: ${parts.join(' — ')}`,
        },
        roles: ['admin', 'support'],
        dedupeKey: `missing-${days}d:${d.id}:${bucket}`,
        eventType: 'device_missing_7d',
        entityType: 'device',
        entityId: d.id,
        respectNightQuiet: true,
      });
    }
  } catch (e) {
    logger.error('[Scheduler] missing devices job failed:', e.message);
  }
}

async function staleTicketsJob() {
  if (!envBool('SCHEDULER_STALE_TICKET_ALERTS_ENABLED', true)) return;
  const hours = envInt('STALE_TICKET_HOURS', 48);
  try {
    const r = await query(
      `SELECT t.id, t.title, t.status, t.updated_at, t.created_at, t.site_id
         FROM tickets t
        WHERE t.status IN ('pending','assigned','in_progress')
          AND COALESCE(t.updated_at, t.created_at) < NOW() - ($1::int * INTERVAL '1 hour')
        ORDER BY COALESCE(t.updated_at,t.created_at) ASC
        LIMIT 100`,
      [hours]
    );
    for (const t of r.rows || []) {
      const ageRef = new Date(t.updated_at || t.created_at).toISOString().slice(0, 10);
      await emitOperationalNotification({
        event: 'ticket:stale',
        payload: {
          ticket_id: t.id,
          id: t.id,
          title: t.title,
          status: t.status,
          message: `بلاغ معلق بدون حركة منذ أكثر من ${hours} ساعة: ${t.title || ('#' + t.id)}`,
          url: '/tickets',
        },
        roles: ['admin', 'support'],
        dedupeKey: `ticket-stale-${hours}h:${t.id}:${ageRef}`,
        eventType: 'ticket_stale_48h',
        entityType: 'ticket',
        entityId: t.id,
        respectNightQuiet: true,
      });
    }
  } catch (e) {
    logger.error('[Scheduler] stale tickets job failed:', e.message);
  }
}

async function maintenanceReminderJob() {
  if (!envBool('SCHEDULER_MAINTENANCE_REMINDER_ENABLED', true)) return;
  const days = envInt('MAINTENANCE_STALE_DAYS', 2);
  try {
    const r = await query(
      `SELECT d.id, d.name, d.site_id, s.name AS site_name, r.name AS route_name, d.maintenance_at
         FROM devices d
         LEFT JOIN sites s ON s.id=d.site_id
         LEFT JOIN network_routes r ON r.id=d.route_id
        WHERE d.maintenance_at IS NOT NULL
          AND COALESCE(d.is_home_device,false)=false
          AND d.maintenance_at < NOW() - ($1::int * INTERVAL '1 day')
        LIMIT 100`,
      [days]
    );
    for (const d of r.rows || []) {
      const day = new Date().toISOString().slice(0, 10); // daily reminder
      const parts = [d.name];
      if (d.site_name) parts.push(`الشبكة: ${d.site_name}`);
      if (d.route_name) parts.push(`المسار: ${d.route_name}`);
      await emitOperationalNotification({
        event: 'device:maintenance-stale',
        payload: {
          id: d.id,
          name: d.name,
          site_id: d.site_id,
          site_name: d.site_name || null,
          route_name: d.route_name || null,
          message: `جهاز لا يزال قيد الصيانة منذ أكثر من ${days} يوم: ${parts.join(' — ')}`,
        },
        roles: ['admin', 'support'],
        dedupeKey: `maintenance-stale:${d.id}:${day}`,
        eventType: 'maintenance_stale',
        entityType: 'device',
        entityId: d.id,
        respectNightQuiet: true,
      });
    }
  } catch (e) {
    logger.error('[Scheduler] maintenance reminder failed:', e.message);
  }
}

async function runSafe(name, fn) {
  try { await fn(); } catch (e) { logger.error('[Scheduler] job error', name, e.message); }
}

async function routerHealthJob() {
  if (!envBool('SCHEDULER_ROUTER_HEALTH_ENABLED', true)) return;
  const tempAlertC = envInt('ROUTER_TEMP_ALERT_C', 75);
  const cpuAlertPct = envInt('ROUTER_CPU_ALERT_PCT', 90);
  const memFreeMinPct = envInt('ROUTER_MEM_FREE_MIN_PCT', 10);
  let routers = [];
  try {
    // مصدرا الراوترات: أجهزة مرتبطة مباشرة + راوترات المواقع (mikrotik_host على جدول sites — وهي حالة الإنتاج الفعلية)
    routers = (await query(
      `SELECT * FROM (
         SELECT d.id AS device_id, d.id AS snapshot_id, d.name AS label, d.ip_address,
                d.mikrotik_api_port, d.mikrotik_username, d.mikrotik_password_encrypted, d.mikrotik_mode,
                NULL::int AS site_id
         FROM devices d
         WHERE d.is_mikrotik_linked = true AND d.ip_address IS NOT NULL
           AND d.mikrotik_password_encrypted IS NOT NULL AND d.deleted_at IS NULL
         UNION ALL
         SELECT dev.id, COALESCE(dev.id, -s.id), s.name, s.mikrotik_host,
                s.mikrotik_port, s.mikrotik_username, s.mikrotik_password_encrypted, s.mikrotik_mode, s.id
         FROM sites s
         LEFT JOIN LATERAL (
           SELECT id FROM devices WHERE ip_address = s.mikrotik_host AND deleted_at IS NULL ORDER BY id LIMIT 1
         ) dev ON true
         WHERE s.mikrotik_host IS NOT NULL AND BTRIM(s.mikrotik_host) <> ''
           AND s.mikrotik_password_encrypted IS NOT NULL
           AND COALESCE(s.mikrotik_enabled, true) = true
       ) r`
    )).rows;
  } catch (e) {
    logger.error('[Scheduler] router health list failed:', e.message);
    return;
  }

  for (const router of routers) {
    const deviceLike = {
      id: router.snapshot_id,
      name: router.label,
      ip_address: router.ip_address,
      mikrotik_api_port: router.mikrotik_api_port,
      mikrotik_username: router.mikrotik_username,
      mikrotik_password_encrypted: router.mikrotik_password_encrypted,
      mikrotik_mode: router.mikrotik_mode,
      is_mikrotik_linked: true,
    };
    let snapshot = null;
    let fetchError = null;
    try {
      snapshot = await mikrotik.getRouterSnapshot(deviceLike);
    } catch (e) {
      fetchError = e;
    }
    const res = snapshot?.resources || null;
    const temp = snapshot?.temperature_c ?? res?.temperature_c ?? null;
    const wan = snapshot?.wan || res?.wan || null;
    const ok = !fetchError && !!snapshot;
    const memFreePct = (res?.free_memory_mb != null && res?.total_memory_mb) ? (res.free_memory_mb / res.total_memory_mb) * 100 : null;
    const routerKey = router.device_id ? `dev-${router.device_id}` : `site-${router.site_id}`;

    await query(
      `INSERT INTO device_status_logs (device_id, site_id, router_label, status, ssid, cpu_load, free_memory_mb, total_memory_mb, uptime, temperature_c, wan_status, health_ok)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [router.device_id || null, router.site_id || null, router.label || null, ok ? 'online' : 'offline', snapshot?.ssid || null, res?.cpu_load ?? null, res?.free_memory_mb ?? null, res?.total_memory_mb ?? null, res?.uptime || null, temp, wan?.status || null, ok]
    ).catch((e) => logger.error('[Scheduler] router health insert failed:', e.message));

    const dayKey = new Date().toISOString().slice(0, 10);
    const label = router.label || router.ip_address;
    const alertId = router.device_id || null;
    if (!ok) {
      await emitOperationalNotification({
        event: 'router:down',
        payload: { id: alertId, name: router.label, message: `راوتر لا يستجيب: ${label} (${router.ip_address})` },
        roles: ['admin', 'support'],
        dedupeKey: `router-down:${routerKey}:${dayKey}`,
        eventType: 'router_down',
        entityType: 'device',
        entityId: alertId,
        respectNightQuiet: true,
      });
      continue;
    }
    if (temp != null && temp >= tempAlertC) {
      await emitOperationalNotification({
        event: 'router:overheat',
        payload: { id: alertId, name: router.label, message: `حرارة راوتر مرتفعة (${temp}°C): ${label}` },
        roles: ['admin', 'support'],
        dedupeKey: `router-temp:${routerKey}:${dayKey}`,
        eventType: 'router_overheat',
        entityType: 'device',
        entityId: alertId,
        respectNightQuiet: true,
      });
    }
    const overloaded = (res?.cpu_load != null && res.cpu_load >= cpuAlertPct) || (memFreePct != null && memFreePct <= memFreeMinPct);
    if (overloaded) {
      await emitOperationalNotification({
        event: 'router:overloaded',
        payload: { id: alertId, name: router.label, message: `حمل راوتر مرتفع (${label}): CPU ${res?.cpu_load ?? '—'}% — ذاكرة حرة ${memFreePct != null ? Math.round(memFreePct) + '%' : '—'}` },
        roles: ['admin', 'support'],
        dedupeKey: `router-load:${routerKey}:${dayKey}`,
        eventType: 'router_overloaded',
        entityType: 'device',
        entityId: alertId,
        respectNightQuiet: true,
      });
    }
    if (wan && wan.status && wan.status !== 'ok' && wan.status !== 'unknown') {
      await emitOperationalNotification({
        event: 'router:wan-down',
        payload: { id: alertId, name: router.label, message: `اتصال WAN للراوتر متعثر (${wan.status}): ${label}` },
        roles: ['admin', 'support'],
        dedupeKey: `router-wan:${routerKey}:${dayKey}`,
        eventType: 'router_wan_down',
        entityType: 'device',
        entityId: alertId,
        respectNightQuiet: true,
      });
    }
  }
}

async function signalDegradationJob() {
  if (!envBool('SCHEDULER_SIGNAL_DEGRADATION_ENABLED', true)) return;
  let rows = [];
  try {
    rows = await signalService.getDegradedSsids();
  } catch (e) {
    logger.error('[Scheduler] signal degradation check failed:', e.message);
    return;
  }
  const dayKey = new Date().toISOString().slice(0, 10);
  for (const r of rows) {
    await emitOperationalNotification({
      event: 'signal:degraded',
      payload: {
        ssid: r.ssid,
        message: `تدهور إشارة الشبكة "${r.ssid}": من ${r.prev_avg} إلى ${r.recent_avg} dBm خلال أسبوع (انخفاض ${r.drop_db} dB) — راجع خريطة الحرارة`,
        url: '/map-points',
      },
      roles: ['admin', 'support'],
      dedupeKey: `signal-degraded:${r.ssid}:${dayKey}`,
      eventType: 'signal_degraded',
      entityType: 'ssid',
      entityId: null,
      respectNightQuiet: true,
    });
  }
}

function localDayKey(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * التقرير الصباحي التلقائي (مرة يومياً من MORNING_REPORT_HOUR):
 * عدّادات المنفصلين/المفقودين/العالق/الجديد + تدهور الإشارة،
 * تُرسل كإشعار Push+Socket للإدارة/الدعم مع dedupe يومي عبر notification_log.
 * (/export الأسبوعي مؤجّل بقرار المالك — لا يُبنى هنا.)
 */
async function morningReportJob() {
  if (!envBool('SCHEDULER_MORNING_REPORT_ENABLED', true)) return { skipped: 'disabled' };
  const rawHour = parseInt(process.env.MORNING_REPORT_HOUR, 10);
  const hour = Number.isFinite(rawHour) ? Math.min(23, Math.max(0, rawHour)) : 8;
  const now = new Date();
  if (now.getHours() < hour) return { skipped: 'before-hour' };
  const dedupeKey = `morning-report:${localDayKey(now)}`;
  if (await hasNotification(dedupeKey)) return { skipped: 'already-sent' };

  try {
    const [offline, missing, stuck, pendingApproval, newDevices, offlineTop, degraded] = await Promise.all([
      query(`SELECT COUNT(*)::int AS n FROM devices WHERE deleted_at IS NULL AND status = 'offline'`),
      query(`SELECT COUNT(*)::int AS n FROM devices WHERE deleted_at IS NULL AND last_seen IS NOT NULL AND last_seen < NOW() - INTERVAL '7 days' AND COALESCE(is_home_device, false) = false`),
      query(`SELECT COUNT(*)::int AS n FROM tickets WHERE status IN ('pending','assigned','in_progress') AND COALESCE(updated_at, created_at) < NOW() - INTERVAL '48 hours'`),
      query(`SELECT COUNT(*)::int AS n FROM devices WHERE deleted_at IS NULL AND approval_status = 'pending'`),
      query(`SELECT COUNT(*)::int AS n FROM devices WHERE deleted_at IS NULL AND created_at >= NOW() - INTERVAL '24 hours'`),
      query(`SELECT name FROM devices WHERE deleted_at IS NULL AND status = 'offline' ORDER BY offline_since ASC NULLS LAST LIMIT 3`),
      signalService.getDegradedSsids().catch(() => []),
    ]);
    const counts = {
      offline: offline.rows[0]?.n || 0,
      missing: missing.rows[0]?.n || 0,
      stuck: stuck.rows[0]?.n || 0,
      pendingApproval: pendingApproval.rows[0]?.n || 0,
      newDevices: newDevices.rows[0]?.n || 0,
      degradedSsids: degraded.length,
    };
    const topNames = offlineTop.rows.map((r) => r.name).filter(Boolean).join('، ');
    const message = `تقرير الصباح — طافية: ${counts.offline} • مفقودة (+7 أيام): ${counts.missing} • بلاغات عالقة (48س): ${counts.stuck} • بانتظار الموافقة: ${counts.pendingApproval} • جديدة خلال 24س: ${counts.newDevices} • شبكات متدهورة الإشارة: ${counts.degradedSsids}${topNames ? ` — أقدم المنفصلين: ${topNames}` : ''}`;
    const result = await emitOperationalNotification({
      event: 'report:morning',
      payload: { message, url: '/reports', counts },
      roles: ['admin', 'support'],
      dedupeKey,
      eventType: 'morning_report',
      entityType: 'report',
      entityId: null,
      respectNightQuiet: false,
    });
    return { sent: result.sent === true, ...counts };
  } catch (e) {
    logger.error('[Scheduler] morning report failed:', e.message);
    return { skipped: 'error', error: e.message };
  }
}

function startSchedulers() {
  if (started) return;
  started = true;
  if (!envBool('SCHEDULER_ENABLED', true)) {
    logger.info('[Scheduler] disabled by SCHEDULER_ENABLED=false');
    return;
  }

  const checkMs = envInt('DISCONNECT_CHECK_INTERVAL_MS', 60 * 1000);
  const opsMs = envInt('OPS_ALERTS_INTERVAL_MS', 15 * 60 * 1000);
  const syncFallbackMs = envInt('DISCOVERY_SYNC_INTERVAL_MS', 5 * 60 * 1000);
  const scheduledReportsMs = envInt('SCHEDULED_REPORTS_CHECK_INTERVAL_MS', 60 * 1000);
  const routerHealthMs = envInt('ROUTER_HEALTH_INTERVAL_MS', 5 * 60 * 1000);

  // Start existing discovery scheduler (uses saved interval from app_settings/UI).
  // Fallback: if scheduler fails to start, run our own 5-min sync loop.
  if (envBool('SCHEDULER_DISCOVERY_SYNC_ENABLED', true)) {
    if (typeof discovery.startScheduler === 'function') {
      discovery.startScheduler().catch((e) => {
        logger.error('[Scheduler] discovery.startScheduler failed, using fallback interval:', e.message);
        timers.push(setInterval(() => runSafe('discovery-sync-fallback', syncDiscoveryJob), syncFallbackMs));
      });
    } else {
      setTimeout(() => runSafe('discovery-sync-initial', syncDiscoveryJob), 15 * 1000);
      timers.push(setInterval(() => runSafe('discovery-sync', syncDiscoveryJob), syncFallbackMs));
    }
  }

  // delayed startup to avoid boot stampede
  setTimeout(() => runSafe('disconnect-check-initial', disconnectCheckJob), 30 * 1000);
  setTimeout(() => runSafe('ops-alerts-initial', async () => {
    await missingDevicesJob();
    await staleTicketsJob();
    await maintenanceReminderJob();
    await signalDegradationJob();
    await morningReportJob();
  }), 45 * 1000);
  setTimeout(() => runSafe('scheduled-reports-initial', scheduledReports.runDueScheduledReports), 60 * 1000);
  setTimeout(() => runSafe('router-health-initial', routerHealthJob), 90 * 1000);

  timers.push(setInterval(() => runSafe('disconnect-check', disconnectCheckJob), checkMs));
  timers.push(setInterval(() => runSafe('ops-alerts', async () => {
    await missingDevicesJob();
    await staleTicketsJob();
    await maintenanceReminderJob();
    await signalDegradationJob();
    await morningReportJob();
  }), opsMs));
  timers.push(setInterval(() => runSafe('scheduled-reports', scheduledReports.runDueScheduledReports), scheduledReportsMs));
  timers.push(setInterval(() => runSafe('router-health', routerHealthJob), routerHealthMs));

  logger.info('[Scheduler] started', { checkMs, opsMs, syncFallbackMs });
}

function stopSchedulers() {
  while (timers.length) clearInterval(timers.pop());
  started = false;
}

module.exports = { startSchedulers, stopSchedulers, _jobs: { routerHealthJob, signalDegradationJob, morningReportJob } };
