const { query } = require('../db');
const { emitToRoles } = require('../realtime');
const discovery = require('../../modules/devices/discovery.service');
const signalService = require('../../modules/signal/signal.service');
const scheduledReports = require('../../modules/reports/scheduled-reports.service');
const { analyzeTables, ANALYZE_TABLES } = require('../db/analyze');
const logger = require('../utils/logger');

const timers = [];
const timeouts = [];
let started = false;

// نبض المجدولات (Health P2/بند 42): آخر تشغيل ومدته لكل مهمة — يُعرض في /health
// ويُنبَّه عند السكون، حتى لا تموت مهمة بصمت كما حدث سابقاً بعدم استدعاء startSchedulers.
const bootAtMs = Date.now();
const heartbeat = new Map();

function registerJob(name, intervalMs) {
    const existing = heartbeat.get(name);
    if (existing) { existing.intervalMs = intervalMs; return existing; }
    const entry = { name, intervalMs, lastRunAt: null, lastDurationMs: null, lastError: null, runs: 0 };
    heartbeat.set(name, entry);
    return entry;
}

function recordJobRun(name, durationMs, error = null) {
    const entry = registerJob(name, heartbeat.get(name)?.intervalMs || 60000);
    entry.lastRunAt = new Date().toISOString();
    entry.lastDurationMs = Math.round(Number(durationMs) || 0);
    entry.lastError = error ? String(error.message || error).slice(0, 200) : null;
    entry.runs += 1;
    return entry;
}

function recordJobRunAt(name, when, error = null) {
    const entry = registerJob(name, heartbeat.get(name)?.intervalMs || 60000);
    const iso = new Date(when).toISOString();
    if (entry.lastRunAt === iso) return entry;
    entry.lastRunAt = iso;
    if (error) entry.lastError = String(error.message || error).slice(0, 200);
    entry.runs += 1;
    return entry;
}

function getSchedulerHeartbeat() {
    const now = Date.now();
    return [...heartbeat.values()].map((e) => {
        const ageMs = e.lastRunAt ? now - new Date(e.lastRunAt).getTime() : null;
        const stale = ageMs === null
            ? (now - bootAtMs > e.intervalMs * 2 + 30000)
            : ageMs > e.intervalMs * 2 + 30000;
        return {
            name: e.name,
            lastRunAt: e.lastRunAt,
            ageSeconds: ageMs === null ? null : Math.round(ageMs / 1000),
            lastDurationMs: e.lastDurationMs,
            runs: e.runs,
            lastError: e.lastError,
            expectedIntervalSeconds: Math.round(e.intervalMs / 1000),
            stale,
        };
    });
}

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
    if (rows.length) {
      // أحداث الانقطاع لتقرير «كثيرة الانقطاع» — الفشل هنا لا يوقف فحص الانقطاع نفسه
      await query(
        `INSERT INTO device_disconnect_events (device_id, event_type, source)
         SELECT id, 'offline', 'disconnect-check' FROM devices WHERE id = ANY($1::int[])`,
        [rows.map((d) => d.id)]
      ).catch((e) => logger.warn('[Scheduler] disconnect events insert failed:', e.message));
    }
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
    await schedulerWatchdogJob().catch(() => {});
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

async function runSafe(name, fn, jobKey = name) {
  const startedAt = Date.now();
  try {
    const result = await fn();
    recordJobRun(jobKey, Date.now() - startedAt);
    return result;
  } catch (e) {
    recordJobRun(jobKey, Date.now() - startedAt, e);
    logger.error('[Scheduler] job error', name, e.message);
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

/**
 * صيانة إحصائيات القاعدة اليومية (VACUUM ANALYZE مرة واحدة من DB_ANALYZE_HOUR):
 * تُفحص مع دورة ops-alerts (15 دقيقة) وتُمنع بالتكرار عبر مفتاح dedupe يومي.
 * العمليات الكبيرة (دمج/حذف/نقل جماعي) تستدعي analyzeTables مباشرة عند اكتمالها.
 */
async function dbAnalyzeJob() {
  if (!envBool('SCHEDULER_DB_ANALYZE_ENABLED', true)) return { skipped: 'disabled' };
  const rawHour = parseInt(process.env.DB_ANALYZE_HOUR, 10);
  const hour = Number.isFinite(rawHour) ? Math.min(23, Math.max(0, rawHour)) : 3;
  const now = new Date();
  if (now.getHours() < hour) return { skipped: 'before-hour' };
  const dedupeKey = `db-analyze:${localDayKey(now)}`;
  if (await hasNotification(dedupeKey)) return { skipped: 'already-done' };

  try {
    const { analyzed, error } = await analyzeTables(ANALYZE_TABLES);
    await markNotification(dedupeKey, 'db_analyze', 'system', null, { analyzed, error: error || null });
    return { analyzed, error: error || null };
  } catch (e) {
    logger.error('[Scheduler] db analyze failed:', e.message);
    return { skipped: 'error', error: e.message };
  }
}

async function schedulerWatchdogJob() {
  const staleEntries = getSchedulerHeartbeat().filter((e) => e.stale);
  const alerted = [];
  for (const e of staleEntries) {
    const ageText = e.ageSeconds === null ? 'لم تُسجّل أي دورة بعد' : `منذ ${e.ageSeconds} ثانية`;
    const result = await emitOperationalNotification({
      event: 'scheduler:stale',
      payload: {
        job: e.name,
        message: `تنبيه: المجدول «${e.name}» متوقف — آخر تشغيل ${ageText} (المتوقع كل ${e.expectedIntervalSeconds} ثانية)`,
        url: '/settings',
      },
      roles: ['admin', 'support'],
      dedupeKey: `scheduler-stale:${e.name}:${localDayKey(new Date())}`,
      eventType: 'scheduler_stale',
      entityType: 'scheduler',
      entityId: null,
      respectNightQuiet: false,
    });
    if (result.sent) alerted.push(e.name);
  }
  return { stale: staleEntries.map((e) => e.name), alerted };
}

async function touchDiscoveryHeartbeat() {
  try {
    const st = await discovery.getDiscoveryStatus();
    const at = st?.last_sync?.finished_at || st?.last_sync?.started_at;
    if (at) recordJobRunAt('discovery-sync', at);
  } catch { /* الفحص نفسه لا يفشل أبداً */ }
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

  registerJob('disconnect-check', checkMs);
  registerJob('ops-alerts', opsMs);
  registerJob('scheduled-reports', scheduledReportsMs);
  registerJob('discovery-sync', syncFallbackMs);

  // Start existing discovery scheduler (uses saved interval from app_settings/UI).
  // Fallback: if scheduler fails to start, run our own 5-min sync loop.
  if (envBool('SCHEDULER_DISCOVERY_SYNC_ENABLED', true)) {
    if (typeof discovery.startScheduler === 'function') {
      discovery.startScheduler().catch((e) => {
        logger.error('[Scheduler] discovery.startScheduler failed, using fallback interval:', e.message);
        timers.push(setInterval(() => runSafe('discovery-sync-fallback', syncDiscoveryJob, 'discovery-sync'), syncFallbackMs));
      });
    } else {
      timeouts.push(setTimeout(() => runSafe('discovery-sync-initial', syncDiscoveryJob, 'discovery-sync'), 15 * 1000));
      timers.push(setInterval(() => runSafe('discovery-sync', syncDiscoveryJob), syncFallbackMs));
    }
  }

  // delayed startup to avoid boot stampede
  timeouts.push(setTimeout(() => runSafe('disconnect-check-initial', disconnectCheckJob, 'disconnect-check'), 30 * 1000));
  timeouts.push(setTimeout(() => runSafe('ops-alerts-initial', async () => {
    await missingDevicesJob();
    await staleTicketsJob();
    await maintenanceReminderJob();
    await signalDegradationJob();
    await morningReportJob();
    await dbAnalyzeJob();
    await schedulerWatchdogJob().catch(() => {});
    await touchDiscoveryHeartbeat().catch(() => {});
  }, 'ops-alerts'), 45 * 1000));
  timeouts.push(setTimeout(() => runSafe('scheduled-reports-initial', scheduledReports.runDueScheduledReports, 'scheduled-reports'), 60 * 1000));

  timers.push(setInterval(() => runSafe('disconnect-check', disconnectCheckJob), checkMs));
  timers.push(setInterval(() => runSafe('ops-alerts', async () => {
    await missingDevicesJob();
    await staleTicketsJob();
    await maintenanceReminderJob();
    await signalDegradationJob();
    await morningReportJob();
    await dbAnalyzeJob();
    await schedulerWatchdogJob().catch(() => {});
    await touchDiscoveryHeartbeat().catch(() => {});
  }), opsMs));
  timers.push(setInterval(() => runSafe('scheduled-reports', scheduledReports.runDueScheduledReports), scheduledReportsMs));
  // نبض discovery-sync كان يُحدَّث فقط مع ops-alerts كل 15 دقيقة، وعتبة السكون 10.5 دقائق،
  // فيظهر ساكناً زوراً بين الدورتين رغم أن المزامنة تعمل. فحص خفيف كل دقيقة يقرأ آخر مزامنة فعلية.
  timers.push(setInterval(() => touchDiscoveryHeartbeat().catch(() => {}), checkMs));

  logger.info('[Scheduler] started', { checkMs, opsMs, syncFallbackMs });
}

function stopSchedulers() {
  while (timers.length) clearInterval(timers.pop());
  while (timeouts.length) clearTimeout(timeouts.pop());
  started = false;
}

module.exports = { startSchedulers, stopSchedulers, getSchedulerHeartbeat, recordJobRun, recordJobRunAt, _jobs: { signalDegradationJob, morningReportJob, dbAnalyzeJob, schedulerWatchdogJob } };
