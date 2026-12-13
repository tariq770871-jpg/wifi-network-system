# Runbook العمليات التشغيلية
# ============================
## دليل تشغيل وإدارة النظام في الإنتاج (criterion 11 + 20)

---

## 1. النسخ الاحتياطي Backup

### نسخة يدوية
```bash
# استخراج نسخة كاملة من قاعدة البيانات (Neon أو أي PostgreSQL)
pg_dump "$DATABASE_URL" --format=custom --file=backup_$(date +%Y%m%d_%H%M).dump

# أو عبر Docker على VPS
docker compose exec -T db pg_dump -U wifi wifi_network | gzip > backup_$(date +%Y%m%d_%H%M).sql.gz
```

### نسخ تلقائي يومي (VPS — crontab)
```bash
# crontab -e  |  يومياً 3 فجراً + الاحتفاظ 7 أيام
0 3 * * * cd /path/to/wifi-network-system && docker compose exec -T db pg_dump -U wifi wifi_network | gzip > /backups/db_$(date +\%Y\%m\%d).sql.gz && find /backups -name "*.sql.gz" -mtime +7 -delete
```

### الاستعادة Restore
```bash
# من نسخة custom format
pg_restore --clean --if-exists --dbname "$DATABASE_URL" backup_20260910.dump

# من نسخة sql.gz
gunzip -c backup_20260910.sql.gz | docker compose exec -T db psql -U wifi wifi_network
```

**جدولة مقترحة**: يومية للنسخ، أسبوعية لاختبار الاستعادة، شهرياً لمراجعة الصلاحيات.

---

## 2. التراجع Rollback

### نشر تطبيقي (Render/Vercel)
1. افتح Deployments في لوحة الخدمة
2. اختر النسخة السابقة السليمة → **Redeploy**
3. الـ rollback يستغرق 2-5 دقائق دون فترة انقطاع تُذكر

### قاعدة البيانات
- الترحيلات كلها `CREATE TABLE IF NOT EXISTS` — آمنة إعادة التشغيل
- لا يوجد migrations هادفة أسفل (destructive) — أي حذف أعمدة مستقبلاً يجب أن يمر بخطوتين (إضافة → ترحيل → حذف)
- عند طوارئ: استعد آخر backup (القسم 1)

### Docker على VPS
```bash
# التراجع لصورة سابقة
docker compose down api
docker tag wifi-network-api:previous wifi-network-api:latest
docker compose up -d api
```

---

## 3. فحوص الدخول Smoke Tests (بعد كل نشر)

```bash
BASE=https://your-api-host

# 1. الصحة (يجب أن يعيد db: ok)
curl -s "$BASE/health" | grep -o '"db":"ok"'

# 2. أمان الهيدرز
curl -sI "$BASE/health" | grep -i "x-content-type-options"

# 3. الضغط مفعّل
curl -sI -H "Accept-Encoding: gzip" "$BASE/health" | grep -i content-encoding

# 4. حماية تسجيل admin (يجب أن يفشل بـ 400)
curl -s -o /dev/null -w "%{http_code}" -X POST "$BASE/api/auth/register" \
  -H "Content-Type: application/json" \
  -d '{"username":"intruder","password":"123456","full_name":"x","role":"admin"}'

# 5. المصادقة تعمل (يجب 401)
curl -s -o /dev/null -w "%{http_code}" "$BASE/api/tickets"
```

---

## 4. الاستجابة للحوادث Incident Response

| الحالة | الإجراء الفوري |
|--------|----------------|
| API لا يستجيب | افحص `/health` → لوحات Render → سجلات `docker compose logs api` |
| DB degraded | `/health` يعرض `db:degraded` → افحص Neon status / اتصالات VPS |
| تسجيل دخول مشبوه | غيّر `JWT_SECRET` (يُبطل كل التوكنات فوراً) + أعد نشر الـ API |
| تسريب سر | دوّر السر في المصدر + حدّث متغيرات البيئة + أعد النشر |
| فني يبث موقعاً دون علمه | الآلية مدمجة: `tracking_enabled` + `tracking_veto` لكل مستخدم — عطّلها من /users |

### مفاتيح الإبطال الطارئ
```bash
# إبطال جميع الجلسات (JWT): غيّر السر وأعد النشر
JWT_SECRET=<قيمة-جديدة-عشوائية-32+>

# إيقاف كل شيء فوراً (VPS)
docker compose down
```

---

## 5. المراقبة اليومية

- **كل صباح**: `/health` + عداد البلاغات المعلقة
- **أسبوعياً**: `npm audit` في CI + مراجعة سجلات Render
- **شهرية**: مراجعة مستخدمين/صلاحيات + اختبار استعادة نسخة احتياطية + تحديث اعتماديات Dependabot

### رفع مستوى المراقبة لاحقاً (اختياري)
- UptimeRobot / Better Stack على `/health` (تنبيهات فورية مجانية)
- Sentry (متغير `SENTRY_DSN` جاهز في الإعدادات عند الحاجة)

---

## 6. المجدولات الفعلية (Scheduler) — ما يعمل حقيقياً على الخادم

بدءاً من `startSchedulers()` عند إقلاع الخادم (قابل للإيقاف الكامل بـ`SCHEDULER_ENABLED=false`). كل مهمة معزولة: فشلها يُسجَّل في اللوجر ولا يوقف البقية (`runSafe`).

| المهمة | الفاصل الافتراضي | ماذا تفعل فعلياً | مفاتيح الضبط |
|---|---|---|---|
| مزامنة الاكتشاف `discovery-sync` | فترة محفوظة بقاعدة البيانات (افتراضي 5 ثوانٍ من الإعدادات، مع احتياطي 5 دقائق) | جلب Neighbors من كل راوتر مرتبط، مطابقة/إنشاء أجهزة، تحديث `last_seen` | `SCHEDULER_DISCOVERY_SYNC_ENABLED` |
| فحص الانقطاع `disconnect-check` | كل 60 ثانية | تحويل الأجهزة «متصل» التي آخر ظهور لها أقدم من 10 دقائق إلى `offline` (للأجهزة المكتشفة فقط) + إشعار فوري | `DISCOVERY_OFFLINE_STALE_MINUTES` |
| تنبيهات تشغيلية `ops-alerts` | كل 15 دقيقة | أجهزة مفقودة 7+ أيام، بلاغات عالقة 48 ساعة بلا حركة، تذكير صيانة بعد يومين، تدهور إشارة SSID (أسبوع مقابل أسبوع)، التقرير الصباحي | `MISSING_DEVICE_DAYS`، `STALE_TICKET_HOURS`، `MAINTENANCE_STALE_DAYS`، `SIGNAL_DEGRADE_*`، `MORNING_REPORT_HOUR` |
| صحة الراوترات `router-health` | كل 5 دقائق | لكل راوتر مرتبط: لقطة مجمعة (CPU/ذاكرة/حرارة/WAN) تُسجّل في `device_status_logs`، وتنبيه عند عدم الاستجابة أو الحرارة العالية أو الحمل المرتفع أو انقطاع WAN | `ROUTER_HEALTH_INTERVAL_MS`، `ROUTER_TEMP_ALERT_C`، `ROUTER_CPU_ALERT_PCT`، `ROUTER_MEM_FREE_MIN_PCT` |
| فحص التقارير المجدولة | كل 60 ثانية | تشغيل التقارير المستحقة (`scheduled_reports`) وحفظ نتيجتها + إشعار إدارة | `SCHEDULED_REPORTS_CHECK_INTERVAL_MS` |

ملاحظات تشغيلية:
- كل التنبيهات تمر عبر `notification_log` بمنع تكرار (dedupe) وتحترم فترة الهدوء الليلي (23:00–06:00 افتراضياً، ما عدا التقرير الصباحي)، وتصل كـSocket فوري + Web Push عند تهيئة VAPID.
- بداية التشغيل مؤجلة قصداً (30–90 ثانية أولية) لتجنب ازدحام الإقلاع.
- التقرير الصباحي يُرسل مرة واحدة يومياً من ساعة `MORNING_REPORT_HOUR` (افتراضي 08:00 بتوقيت الخادم) ولا يتكرر بنفس اليوم.

---

## 7. تمرين استرجاع موثق (بند 39)

- **السكربت:** ‏`scripts/restore-drill.ps1` — يسترجع أحدث نسخة من ‏`backups\db` إلى قاعدة مؤقتة ‏`wifi_restore_drill`، يقارن أعداد الجداول الرئيسية بالإنتاج، ثم يحذف المؤقتة دائماً (لا يمس الإنتاج إلا قراءة).
- **تمرين 2026-12-13:** النسخة ‏`wifi_network_20261213_051612.dump` (250,347 بايت) ← ‏`pg_restore` خروج ‏0 في ثانيتين. التطابق كامل في sites/users/devices/tickets/network_routes/network_branches/map_points/audit_logs/scheduled_reports؛ والفرق الوحيد المتوقع في ‏`device_disconnect_events` ‏(852 إنتاج مقابل 851 مسترجعة) سببه حدث انقطاع وُلد في الإنتاج أثناء التمرين نفسه بعد أخذ النسخة.
- **الاستنتاج:** النسخ الاحتياطي قابل للاسترجاع فعلياً ومثبت بالتجربة. يُعاد التمرين شهرياً ويُسجَّل هنا بتاريخه ونتيجته، وأولوية زمن العودة المقاسة حتى الآن: **~2 ثانية** لاسترجاع كامل بهذا الحجم.
