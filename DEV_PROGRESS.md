# سجل التطوير (DEV_PROGRESS)

هذا الملف هو المرجع الرسمي لمعرفة **آخر ما تم في التطوير**. يجب تحديثه **بعد كل تحديث أو تطوير** يتم دفعه إلى مستودع GitHub.

## القاعدة الذهبية (إلزامية)
- أي عمل/تطوير جديد يتم على **مستودع GitHub** أولاً (فرع عمل من نسخة التطوير)، وليس على نسخة الإنتاج المحلية.
- التدفق المعتمد: `فرع تطوير -> Push/PR على GitHub -> مراجعة/CI -> Merge إلى main على GitHub -> سحب التحديث إلى الرئيسي المحلي`.
- **ممنوع** تطوير الميزات مباشرة على مجلد الإنتاج المحلي.
- **ممنوع** لمس قاعدة بيانات الإنتاج الحقيقية أثناء التطوير/التجارب. أي تجربة تكون على قاعدة بيانات تطوير/اختبار منفصلة.
- قبل نقل أي تحديث يحتوي migrations/تنظيف إلى الإنتاج: أخذ نسخة احتياطية DB أولاً، ثم تطبيق migrations المتوافقة للخلف (idempotent) فقط.

## المسارات المعتمدة
- **الإنتاج المحلي (تشغيل فقط / بيانات حقيقية):** `C:\Users\lenovo\wifi-network-system` (الفرع `main`)
  - يستخدم للتشغيل والسحب المعتمد فقط.
  - لا يُضاف إليه ملفات تشغيل محلية غير متتبعة إلى Git (مثل `ngrok.exe`, `cloudflared.exe`, `ngrok.yml`, `logs/`, بلاطات خرائط محلية، ملفات `.env`).
- **نسخة التطوير على الجهاز (مرتبطة بـ GitHub):** `C:\Users\lenovo\wifi-network-system-dev`
  - منها يتم إنشاء فروع العمل والدفع إلى GitHub.
- **مستودع GitHub:** `https://github.com/tariq770871-jpg/wifi-network-system.git`

## آخر تطوير (يُحدَّث بالحرف بعد كل تطوير)
- **التاريخ/الوقت:** 2026-12-10 04:10:00 +03:00
- **المسار الذي تم العمل منه:** `C:\Users\lenovo\wifi-network-system-dev` (نسخة التطوير)
- **الفرع:** `feat/devices-duplicate-filter` (مرفوع على GitHub، بانتظار PR/CI/الدمج إلى `main`)
- **commit هذا التطوير:** `24d67f5` — "feat(devices): router-side Winbox-like Ping (نبض/Ping), scheduler, daily backup scripts, notification_log"
- **آخر commit على main قبل هذا التطوير:** `100189d` — "docs: record final commit hash in DEV_PROGRESS"
- **ملخص آخر تطوير (حرفي):**
  1. تمت إضافة مسار النبض من الراوتر (Winbox-like) في backend: `GET /api/devices/ping/routers` (قائمة الراوترات)، `POST /api/devices/ping` (هدف يدوي IP/Host)، `POST /api/devices/:id/ping` (هدف جهاز موجود)، مع `router_id`/`router_source` و `needs_router_selection` مع قائمة الراوترات عند تعذر التحديد التلقائي؛ صلاحيات admin/support.
  2. تنفيذ النبض عبر RouterOS API (`backend/src/modules/devices/mikrotik.service.js` `pingFromRouter`) مع fallback SSH (`backend/src/modules/devices/routeros-ssh.service.js` `pingFromRouterSsh`).
  3. واجهة الـ web: تبويب "نبض / Ping" داخل صفحة الأجهزة + تبويب/مسار منفرد (`/devices/ping`) بملء IP/Host يدوي + اختيار الراوتر + اختيار جهاز موجود + عرض النتيجة (sent/received/loss/avg/min/max RTT)؛ زر "نبض / Ping" في أفعال الصفوف وفي تفاصيل الجهاز (Admin/Support فقط). خدمة الـ web: `pingRouters`/`pingDevice`/`pingTarget` مع payloads صحيحة.
  4. جدولة تشغيل داخلي (`backend/src/shared/services/scheduler.service.js`, مفعّلة في `backend/src/app.js`): sync كل 5 دقائق + فحص disconnect كل دقيقة + تذكير صيانة طويلة؛ scripts `scripts/backup-db-daily.ps1` و`scripts/register-backup-task.ps1` (pg_dump يومي + تنظيف 30 يوم عبر Task Scheduler).
  5. جدول dedupe للإشعارات عبر `notification_log` (migration في `backend/src/shared/db/migrate.js`) واستخدامه في إشعارات الاكتشاف/الانقطاع (داخل الـ night-quiet)؛ مع تحديد فترة discovery الافتراضية 5m.
  6. زيادة حد القائمة غير المحدودة إلى 5000 في `backend/src/modules/devices/devices.service.js`.
  7. التحقق: `node --check` على جميع الملفات backend المتغيرة ناجح؛ `npm run build` في `web` ناجح. لم يُمس الإنتاج (`C:\\Users\\lenovo\\wifi-network-system`) ولم تُستخدم/تُعدل DB الإنتاج.
## حالة النظام/المزامنة وقت هذا السجل
- **GitHub `origin/main`:** عند `100189d` (آخر سجل سابق). هذا التطوير على فرع `feat/devices-duplicate-filter`.
- **المحلي الرئيسي (إنتاج):** `C:\Users\lenovo\wifi-network-system` على `main` عند `e6f99bb`، **لم يُسحب عليه التحديث** (آمن، بدون لمس التشغيل/DB).
- **نسخة التطوير:** `C:\Users\lenovo\wifi-network-system-dev` على فرع `feat/devices-duplicate-filter`، التغييرات مرفوعة إلى GitHub.

## ما التالي (المهام المقترحة)
- بدء أعمال التنظيف/التحسين كـ PRs صغيرة من نسخة التطوير (بدون حزم npm جديدة وبدون E2E).
- اقتراح أول دفعة آمنة: جرد الملفات/الكود غير المستخدم + تحسينات دقة النظام (Audit Log / SLA / جودة GPS) حسب الأولوية المعتمدة.

## طريقة تحديث هذا الملف بعد كل تطوير (إلزامي)
عند انتهاء أي مهمة:
1. حدّث قسم **"آخر تطوير (يُحدَّث بالحرف بعد كل تطوير)"** بالوقت، الفرع، commit، وملخص حرفي واضح.
2. أضف سطرًا في **"سجل التاريخ"** أدناه.
3. ادفع التغيير إلى GitHub ضمن نفس الـ PR/الفرع.

## طريقة نقل التحديث إلى الإنتاج المحلي (بدون كسر النظام/DB)
> تُنفذ على مجلد الإنتاج فقط بعد اعتماد التحديث على GitHub.

```powershell
cd C:\Users\lenovo\wifi-network-system
git status -sb                    # يجب أن يكون نظيفاً tracked
git fetch origin
git pull --rebase origin main
```

إذا احتاج التحديث تثبيت اعتماديات أو migrations:
```powershell
cd C:\Users\lenovo\wifi-network-system\backend
# أخذ نسخة احتياطية DB قبل أي migration (أمر النسخ الاحتياطي حسب أداة PostgreSQL لديك)
npm install                       # فقط إذا تغيّر package-lock.json
npm run migrate                   # migrations idempotent فقط
```

ثم إعادة تشغيل خدمات backend/web بالطريقة المعتادة والتحقق:
```powershell
Invoke-WebRequest -Uri "http://localhost:3000/health" -UseBasicParsing | Select-Object -ExpandProperty Content
```

## سجل التاريخ
- 2026-12-10 04:32:00 +03:00 — تعديل دقة Ping: جعل نبض الراوتر 60 حزمة (~60 ثانية) بدل 4 لزيادة الدقة (API+SSH) وتم دفعه ومزامنته للإنتاج وإعادة تشغيل backend.
- 2026-12-10 04:20:00 +03:00 — مزامنة الإنتاج المحلي مكتملة (تأكيد المستخدم): أخذ نسخة احتياطية DB قبل migration (`C:\Users\lenovo\wifi_network_backup_20261210_041724_before_ping_scheduler.dump`)، سحب main على `C:\Users\lenovo\wifi-network-system` (commit `b8b1fbc`)، تشغيل migrations بنجاح، بناء web، إعادة تشغيل backend، وفحص `/health`=ok و `/api/devices/ping/routers`=401. تم تسجيل مهمة Windows `WiFiNetworkDBBackupDaily` (2:30AM). لم تُمس بيانات/أسرار التشغيل.
- 2026-12-10 04:10:00 +03:00 — (feat/devices-duplicate-filter / 24d67f5) إضافة نبض/Ping من الراوتر (Winbox-like): endpoints router-based + تبويب/صفحة Ping + زر نبض في الصفوف/التفاصيل + اختيار راوتر/هدف يدوي + scheduler + scripts نسخ احتياطي يومي + notification_log + رفع حد الأجهزة إلى 5000. تحقق: node --check + web build. لم يُمس الإنتاج.
- 2026-12-08 08:29:29 +03:00 — إنشاء نسخة التطوير `C:\Users\lenovo\wifi-network-system-dev` + إنشاء ملف `DEV_PROGRESS.md` لتتبع آخر تطوير ونقل التحديثات بأمان. (لا تغيير على الإنتاج/DB)


---
## تحديث 2026-12-08 (جلسة لاحقة) - فرع feat/devices-duplicate-filter
- **الفرع/المستودع:** `C:\Users\lenovo\wifi-network-system-dev` على `feat/devices-duplicate-filter` (مرتبط بـ origin).
- **المطلوب (من المالك):** إمكانية تصدير PDF للأجهزة: شامل / فردي / مجموعة محددة.
- **ما تم (مدفوع على الفرع):**
  - إضافة أداة تصدير PDF بدون حزم npm جديدة (تعتمد نافذة طباعة المتصفح ثم Save as PDF): `web/src/utils/pdf.js`.
  - صفحة الأجهزة `web/src/pages/Devices/DevicesPage.jsx`: زر "تصدير PDF" بخيارات:
    - النتائج الحالية (حسب الفلاتر/البحث المعروض حالياً)
    - كل الأجهزة (شامل) ضمن نطاق الشبكة المختارة
    - الأجهزة المحددة (مجموعة)
  - تصدير جهاز فردي من نافذة تفاصيل الجهاز (زر "تصدير PDF").
  - إتاحة تحديد الأجهزة (checkbox) لكل الأدوار لدعم تصدير مجموعة محددة (مع بقاء إجراء "تغيير المسار" للمشرف فقط).
  - تجاهل بيانات Postgres المدمجة المحلية: إضافة قاعدة `.pgdata/` في `backend/.gitignore`.
- **التحقق:** `npm run build` في `web` نجح.
- **نقطة تحتاج تأكيد من المالك (غير منفذة بالكامل):** تم نقل "مكررة" فقط كزر خارجي؛ باقي فلاتر القائمة المجاورة للبحث (الحالة/النوع/المصدر) ما زالت داخل القائمة المنسدلة. هل المطلوب نقل كل هذه الفلاتر إلى فلاتر/أزرار خارجية أيضاً؟ وهل يُزال رابط "مكررة: N" من الداشبورد أم يُبقى؟
- **القيود/الأمان:** لم يُمس الإنتاج (`C:\Users\lenovo\wifi-network-system`) ولم تُستخدم/تُعدل DB الإنتاج. لا حزم npm جديدة. لا أسرار.
- **حالة الإنتاج:** لم يُسحب شيء على الإنتاج.

## 2026-12-08 11:09:54 +03:00 - شريط تحديد وإجراءات جماعية للأجهزة (feat/devices-duplicate-filter)
- **الفرع/السياق:** eat/devices-duplicate-filter (نسخة التطوير فقط). لا تعديل على الإنتاج.
- **ما تم (بدون حزم جديدة):**
  - web/src/pages/Devices/DevicesPage.jsx: إضافة شريط "تحديد/إجراءات جماعية" احترافي: قائمة تحديد (تحديد الكل للنتائج الحالية / عكس التحديد / إلغاء تحديد الكل) + عداد المحدد + مؤشر "تحديد جزئي" + قائمة إجراءات جماعية (للأدمن) تشمل: نقل إلى مسار، نقل إلى شبكة، تصدير المحدد PDF.
  - إضافة مودال "نقل جماعي إلى شبكة" (مع خيار بدون شبكة/فك الربط). منطق الخادم يفك ربط المسار تلقائياً إذا كان المسار لا يتبع الشبكة الوجهة.
  - web/src/services/devices.service.js: إضافة ulkSite(deviceIds, siteId).
  - Backend: إضافة PUT /api/devices/bulk-site (devices.routes/controller/service) لنقل مجموعة أجهزة إلى شبكة مع تحقق صلاحيات الأدمن وتوافق المسار/الشبكة.
- **تحقق:** 
ode --check لملفات backend المتغيرة + 
pm run build للويب (نجح).
- **ملاحظات:** التحديد متاح لكل الأدوار للتصدير؛ إجراءات النقل الجماعي للأدمن فقط. لا تغيير على بيانات الإنتاج/DB.

## 2026-12-09 - طلب المستخدم: إضافة جهاز (منزلي/خارجي إلزامي + صور اختيارية + مشاركة PDF)

- **النطاق/الفرع:** `wifi-network-system-dev` / `feat/devices-duplicate-filter` (نسخة التطوير فقط — الإنتاج لم يُمس).
- **الطلب:** عند الضغط على "إضافة جهاز" تظهر خيارات **منزلي/خارجي** إلزامية (من دونها لا يُحفظ)، مع **صور اختيارية** (صورة الجهاز / هوية العميل: رفع أو تصوير كاميرا أو معاينة أو حذف)، وبعد الحفظ أو الرفع **مشاركة بيانات الجهاز كـ PDF**.

- **التنفيذ:**
  - `web/src/pages/Devices/DeviceFormModal.jsx`: كتلة "البيانات الأساسية" (اختيار `device_class` منزلي/خارجي إلزامي + بيانات الجهاز) + كتلة "الصور (اختيارية)" (رفع/تصوير/معاينة/حذف) مرتبطة بـ `form.device_photo_data` / `form.customer_id_photo_data`.
  - التحقق: `device_number` و`device_class` إلزاميان (`validate`/`fieldError`).
  - الحفظ يرسل: `device_type`، `is_external_device`، `is_home_device`، `device_photo_data`، `customer_id_photo_data`.
  - إضافة خاصية `onSaved` للـ modal؛ بعد نجاح الإنشاء/التعديل يُفتح تفاصيل الجهاز مع توجيه لمشاركة PDF.
  - `web/src/pages/Devices/DevicesPage.jsx`: ربط `onSaved` لفتح التفاصيل بعد الحفظ + زر "مشاركة / حفظ بيانات الجهاز PDF".
  - `web/src/utils/pdf.js`: دعم الصور المرفقة + تحديث محتوى التصدير.
- **التحقق:** `node --check` backend OK؛ `npm run build` (web) OK.
- **قيد الانتظار:** رفع تحديثات migration/dev إلى GitHub ثم PR — ثم سحب آمن للإنتاج بعد تأكيد المستخدم.

---

## 2026-12-09 - تصحيح نافذة تفاصيل الجهاز بعد إضافة الجهاز (منزلي/خارجي + صور + مشاركة PDF)

- **النطاق/الفرع:** `wifi-network-system-dev` / `feat/devices-duplicate-filter`.
- **الطلب:** إزالة تكرار أزرار "مشاركة / حفظ بيانات الجهاز PDF" في تفاصيل الجهاز (كانت 4 أزرار) + إظهار الصور المرفقة (صورة الجهاز / هوية العميل) في نافذة التفاصيل بعد الحفظ.
- **التنفيذ:**
  - `web/src/pages/Devices/DevicesPage.jsx`: إبادة الأزرار المكررة وترك زر واحد، وإضافة قسم عرض الصور (`device_photo_data` / `customer_id_photo_data`).
  - البناء: `npm run build` (web) OK.
- **التحقق:** `npm run build` OK.
- **الإنتاج:** لم يُمس بعد هذا التصحيح.

---

## 2026-12-09 - ميزة الإجراءات الجماعية + تنظيف حقل الرقم التسلسلي (تطوير)

- **النطاق/الفرع:** `wifi-network-system-dev` / `feat/devices-duplicate-filter`.
- **الميزة:** إضافة في تبويب "إجراءات جماعية" على تحديد الأجهزة: تعيين منزلي جماعي / تعيين خارجي جماعي / حذف جماعي.
- **التعديلات:**
  - Backend: مسارات `PUT /api/devices/bulk-home`, `PUT /api/devices/bulk-external`, `POST /api/devices/bulk-delete` + خدمات/controllers مطابقة.
  - Web: خدمة الأجهاز (`bulkHome`, `bulkExternal`, `bulkDelete`) + قوائم في الشريط الجماعي + إجراءات في `confirmDialog` للحذف.
  - Web: إزالة حقل "الرقم التسلسلي" من تقارير الأجهاز (CSV/PDF) وصف التفاصيل ومحتوى مشاركة PDF.
- **التحقق:** `npm run build` (web) OK.
- **الإنتاج:** لم يُمس بعد هذا التعديل.

---

## 2026-12-09 - ميزة دمج جهازين جماعياً في الإجراءات

- **النطاق/الفرع:** `wifi-network-system-dev` / `feat/devices-duplicate-filter`.
- **الميزة:** إضافة خيار "دمج جهازين" في تبويب الإجراءات الجماعية (اختيار جهازين → تأكيد → دمج source في target).
- **التنفيذ:** Backend: `POST /api/devices/bulk-merge` + خدمة/كائنات التحكم. Web: `bulkMerge` API + mutation + زر في القائمة الجماعية.
- **التحقق:** `npm run build` (web) OK.
- **الإنتاج:** لم يُمس بعد هذا التعديل.

---

## 2026-12-09 - أول ظهور + ربط التقارير بالبلاغات/متابعة الأجهزة + إصلاح الدمج الجماعي

- **النطاق/الفرع:** `wifi-network-system-dev` / `feat/devices-duplicate-filter`.
- **التعديلات:**
  - إضافة حقل `first_seen_at` (migration idempotent + backfill) وتثبيته عند الاكتشاف/الإنشاء/المطابقة؛ عرضه في تفاصيل الجهاز ومشاركة/تصدير PDF.
  - إصلاح قائمة الإجراءات الجماعية: فصل زر "دمج جهازين" عن "حذف جماعي" مع تحقق (جهازين فقط) وتأكيد؛ وتحسين دمج الخلفية بنقل المراجع ثم حذف المصدر.
  - ربط تبويب التقارير بالبلاغات وحالة الأجهزة: `/reports/dashboard` يعيد `recent_tickets` و`device_alerts` (مع فلترة site) والواجهة تعرض قسم "آخر البلاغات" و"أجهزة تحتاج متابعة".
- **التحقق:** `node --check` لملفات backend المعدلة + `npm run build` (web) OK.
- **ملاحظة:** يُنقل للإنتاج بعد تأكيد المستخدم مع نسخة DB احتياطية قبل migration.

---

## 2026-12-09 - إصلاح عيب تقرير PDF (انزياح الأعمدة)

- **النطاق/الفرع:** `wifi-network-system-dev` / `feat/devices-duplicate-filter`.
- **العيب:** رأس جدول تقرير الأجهزة PDF كان يحتوي عمود "الرقم التسلسلي" بينما الصفوف لا تحتويه (تمت إزالته سابقاً) مما سبب انزياح الأعمدة بعد MAC.
- **الإصلاح:** إزالة عمود الرقم التسلسلي من رأس الجدول في `web/src/utils/pdf.js`.
- **التحقق:** `npm run build` (web) OK.
- **ملاحظة:** يُنقل للإنتاج بعد تأكيد المستخدم.

---

## 2026-12-09 - تفاصيل الجهاز: IP أعلى + فتح في المتصفح (إخفاء عن الفني)

- **النطاق/الفرع:** `wifi-network-system-dev` / `feat/devices-duplicate-filter`.
- **التعديل:** في تفاصيل الجهاز: عرض IP في الأعلى؛ زر "فتح في المتصفح" يظهر للإدارة/الدعم فقط ويُخفى عن الفني (بدلاً من Winbox).
- **التحقق:** `npm run build` (web) OK.
- **ملاحظة:** يُنقل للإنتاج بعد تأكيد المستخدم.

---

## 2026-12-09 - P0 أداء: استبعاد صور الأجهزة من القائمة + حماية التعديل + ضبط polling

- **النطاق/الفرع:** `wifi-network-system-dev` / `feat/devices-duplicate-filter` (تشغيل محلي فقط).
- **التعديلات:**
  - Backend: فصل أعمدة القائمة/التفاصيل في `devices.service.js` بحيث لا تُرجع `/api/devices` صور `device_photo_data/customer_id_photo_data` (تُرجع في تفاصيل الجهاز فقط) لتقليل حجم الاستجابة.
  - Backend: حماية تحديث الصور في `updateDevice` لمنع مسحها ضمنيًا عند حفظ نموذج مبني على قائمة خفيفة (يسمح فقط بقيمة Data URL فعلية أو مسح صريح null).
  - DB: إضافة فهرس مركب idempotent `devices(site_id,status)` في `migrate.js`.
  - Web: جلب تفاصيل الجهاز الكاملة عند فتح التفاصيل/التحرير؛ وضبط `refetchIntervalInBackground:false` (main + صفحات polling).
- **التحقق:** `node --check` (service/migrate) + `npm run build` (web) OK.
- **ملاحظة:** لم يُمس الإنتاج/DB الإنتاج في هذه الخطوة؛ يلزم تأكيد المستخدم قبل المزامنة.

---

## 2026-12-09 - اسم الشبكة والمسار في إشعار حالة الجهاز

- **النطاق/الفرع:** `wifi-network-system-dev` / `feat/devices-duplicate-filter`.
- **التعديل:** إشعارات انقطاع/عودة الجهاز تتضمن الآن اسم الجهاز + اسم الشبكة + اسم المسار.
  - Backend: `discovery.service.js` يثري أحداث `device:offline/online` ببيانات site/route ويرسل رسالة تحتويهما.
  - Web: `Layout.jsx` يعرض/يحفظ الإشعار مع اسم الشبكة والمسار (مع fallback).
- **التحقق:** `node --check` + `npm run build` (web) OK.
- **ملاحظة:** يُنقل للإنتاج بعد تأكيد المستخدم.

---


## تحديث (2026-12-10) — سلة مهملات الأجهزة (Dev)
- **الطلب:** إضافة "سلة مهملات" للأجهزة (تنفيذ بعد توضيح المستخدم: أجهزة فقط، نقل للسلة + استرجاع + حذف نهائي، Admin فقط للاسترجاع/الحذف النهائي، بدون حذف تلقائي).
- **التنفيذ (Dev فقط):**
  1. DB migration (idempotent): إضافة `devices.deleted_at`, `devices.deleted_by` + index `devices_deleted_at_idx` في `backend/src/shared/db/migrate.js`.
  2. Backend: تحويل حذف الجهاز إلى Soft Delete (نقل للسلة) + endpoints جديدة: `GET /api/devices/trash`, `POST /api/devices/:id/restore`, `DELETE /api/devices/:id/permanent` (Admin فقط). إخفاء المحذوفات افتراضياً من قوائم/تفاصيل/عدادات الأجهزة.
  3. Web: تبويب "سلة المهملات" في صفحة الأجهزة (Admin) يعرض المحذوفات مع أزرار استرجاع/حذف نهائي + تحديث رسائل الحذف لتوضيح "نقل إلى سلة المهملات".
- **التحقق:** `node --check` لملفات backend المعدلة + `npm run build` في `web` (نجح).
- **ملاحظة تشغيل:** migration تُطبق عند تشغيل/إعادة تشغيل backend. لم يتم لمس الإنتاج/DB الإنتاج ولم يتم النسخ للإنتاج.

---

## تحديث (2026-12-10) — المرحلة الفورية P0: إصلاح 11 بنداً + نشر الإنتاج

- **الطلب:** تنفيذ المرحلة الفورية (11 بنداً) دون ترك أي بند، مع شبكة أمان (خادم لا يتوقف، دفعة صغيرة، lint/اختبارات، نسخة احتياطية قبل أي migration).
- **التنفيذ (Dev ثم النشر):**
  1. `network-routes.service.js`: تصدير دوال الفروع الخمسة (`listBranches/getBranch/createBranch/updateBranch/deleteBranch`) — كانت معرّفة لكن خارج `module.exports` (أزرار الفروع ميتة في 3 صفحات).
  2. `tickets.service.js` (web): إضافة `setSite` عبر `PUT /tickets/:id` (الخلفية كانت تقبل `site_id` بالفعل).
  3. `reports.controller.js`: قسم مواقع التقارير `s.status` → `is_active` (كان يرجع 500 دائماً).
  4. `app.js`: استدعاء `startSchedulers()` فعلياً عند listen (كان مستورداً ولا يُستدعى — فحص الانقطاع والتنبيهات كانت ميتة). مُتحقق في الإنتاج: `[Scheduler] started` + `Schedulers started`.
  5. `devices.service.js`: `nextSite` من `const` إلى `let` (كان يُعاد فرضه) + `getDevice` يستبعد المحذوفات (`GET /:id` وping كانا ينجحان على جهاز في السلة).
  6. `devices.routes.js`: تسجيل `PUT /bulk-route` المفقود (كان يسقط على `/:id` ويرجع 400).
  7. `routeros-ssh.service.js`: تعريف `timeoutMs` من `opts` مع افتراضي `SSH_TIMEOUT_MS` (كان no-undef).
  8. `ErrorBoundary`: زر "إعادة المحاولة" + "الصفحة الرئيسية" بدلاً من "العودة لتسجيل الدخول" (كان كل انهيار الصفحة يبدو كخطأ دخول).
  9. `api.js`: timeout ‏15s → 45s (الداشبورد يصل 16 ثانية).
  10. `sw.js`: `wifi-dashboard-v12` → `v13` (+ قاعدة bump مع كل نشر).
  11. بيئة الاختبارات: إصلاح ترتيب migration (`neighbor_matched_at` قبل استخدامها — قاعدة جديدة كانت تفشل)، `DEFAULT_INTERVAL`‏ 5m → 5s (مطابق للاختبارات وmigrate وقيمة prod المحفوظة)، `run-tests.cjs` يحذف ويُنشئ قاعدة الاختبار في كل تشغيل (عزل تام)، نسخ مفاتيح VAPID إلى `dev/.env`.
- **إضافات اكتُشفت أثناء التنفيذ:** `ReportBuilder` كان يطلب `limit=200` والحد الأقصى 100 (كانت 400) → `limit=100`.
- **التحقق:** lint نظيف (0 خطأ) + **315/315 اختباراً ناجحاً (25 حزمة)** + `npm run build` ناجح + فحص حيّ في الإنتاج: builder sections ‏200 (كان 500) + `GET /branches` ‏200 + `/health` ok + السجل بلا 500.
- **الإنتاج:** نسخة احتياطية `wifi_network_20261210_223444.dump` (مُتحقق منها) → مزامنة `37d4ad1` → بناء web → إعادة تشغيل الخادم (فجوة ثوانٍ) → التحقق أعلاه. الخادم يعمل الآن بكود جديد + مجدول مفعّل.

---

## تحديث (2026-12-10) — المرحلة 0+1: وصول عام آمن عبر Tailscale Funnel

### المرحلة 0 — تثبيت الرابط العام
- Funnel أُعيد توجيهه من Vite 5173 إلى خادم الإنتاج 3000 (`tailscale funnel --bg 3000`)، وإيقاف Vite (المنفذ 5173 مغلق).
- التحقق: الجذر العام 200 ويخدم `assets/index-*.js` المبني (لا `@vite/client`)، و`/health` 200 محلياً وعبر LAN ‏(192.168.166.254:3000).

### المرحلة 1 — تحصين الوصول العام (commit e87ff77)
1. `/api-docs` محمي (`docs-auth` = `authenticate` + مدير فقط): متصفح بلا جلسة → 302 إلى `/`، طلب API → 401، غير مدير → 403، مدير → 200.
2. حد محاولات الدخول (`login-rate-limit.js`): 10 فاشلة/15 دقيقة، المفتاح = username+IP (يمنع مستخدماً واحداً من قفل الجميع خلف Funnel)، والمحاولات الناجحة لا تُحتسب.
3. CORS (`origin.js`): إزالة allow-all؛ قائمة صريحة من `ALLOWED_ORIGINS` + localhost + شبكات LAN الخاصة فقط (Express + Socket.IO).
4. `errorHandler`: لا stack traces إلا بتفعيل `EXPOSE_ERROR_STACK=true` صراحةً (الإنتاج المحلي يعمل بـ NODE_ENV=development).
5. تدقيق خفيف: Login success/failed باسم المستخدم+IP فقط (بدون كلمات مرور) — الفشل يُكتب في `logs/backend-service.err.log` (stderr).
6. `docker-compose.yml`: إزالة الأسرار الافتراضية (`wifipass` وJWT placeholder) — أصبحت إلزامية من `.env` (فشل سريع بدل قيمة ضعيفة).

- **التحقق:** lint نظيف + **327/327 اختباراً (26 حزمة)** + فحص حيّ عبر الرابط العام: الجذر 200 مبني، docs ‏302/401/403/200، CORS: `evil.example` مرفوض، رابط Funnel وLAN مسموحان، فشل دخول 401 ومسجّل بعنوان IP الحقيقي `100.77.9.91` (أي `X-Forwarded-For` يعمل خلف Funnel).
- **الإنتاج:** نسخة `.env` → `backups/env/backend.env.20261210_231455.bak` ← تحديث (ALLOWED_ORIGINS=Funnel، RATE_LIMIT_MAX=2000، EXPOSE_ERROR_STACK=false، LOGIN_RATE_LIMIT_MAX=10) → مزامنة `e87ff77` → إعادة تشغيل.

### إصلاح تشغيلي (commit 34229b2)
- `start-system.ps1` كان يعيد تشغيل nodemon+Vite ويحوّل Funnel إلى 5173 عند كل إقلاع → أصبح وضع إنتاج: node مباشر + Funnel إلى 3000 + Cloudflare احتياطي (لا Vite/nodemon).
- `start-backend-service.ps1`: يزيل تلقائياً أي nodemon/npm dev يحتجز المنفذ 3000 ثم يشغّل خدمة الإنتاج.
- استُبدل nodemon القديم (UAC مرة واحدة) → الخادم الآن تحت مهمة `WiFiNetworkBackend` (نتيجة 0) والسجلات في `logs/backend-service.log`، و5173 مغلق.

---

## تحديث (2026-12-10) — المرحلة 2 (جزئية): جلسة 72 ساعة + سجل تدقيق كامل

### 1) تقليص مدة الجلسة من 7 أيام إلى 72 ساعة (commit a40d68e)
- `SESSION_TTL_HOURS` في `config/index.js` (افتراضي 72، محدود 1–168): JWT `expiresIn` وكوكي "تذكرني" (`Max-Age`) بنفس المدة؛ بلا "تذكرني" يبقى كوكي جلسة متصفح.
- `.env.example` موثّق؛ `dev/.env` و`prod/.env` مضبوطان صراحة على 72 (نسخة prod: `backups/env/backend.env.20261210_234505.bak`).
- ملاحظة: الجلسات الصادرة قبل النشر تبقى صالحة حتى انتهاء توكنها القديم (JWT بلا حالة) — تسجيلات الدخول الجديدة 72 ساعة.

### 2) سجل تدقيق كامل Audit Log — DB + واجهة (commit 6393ee9)
- جدول `audit_logs` (migration idempotent في `migrate.js`): لقطة فاعل (user_id/username/role)، action، entity/type+id، method/path، status، IP، user-agent، details اختيارية مُقنّعة — **لا جسم طلب أبداً** (لا كلمات مرور/صور). فشل الكتابة لا يكسر الطلب.
- التقاط عام (`audit-log.js`): كل POST/PUT/PATCH/DELETE موثَّق بعد المصادقة (نجاحاً وفشلاً 403) باشتقاق action من المسار (`device.restore`, `user.update_map_layer`, `device.bulk_route`...). عند `finish` يُلتقط المسار الكامل قبل قصّ الـmount.
- صريح: `auth.login` نجاحاً/فشلاً، `auth.logout` (بتوثيق التوكن)، `auth.login_rate_limited` عند حظر 429 — مع منع الازدواج عبر `req._auditLogged`.
- API: `GET /api/audit-logs` و`/:id` للمدير فقط، ترقيم وفلاتر (بحث/user/action/entity/status class/تاريخ).
- واجهة: صفحة `/audit-logs` للمدير فقط (رابط في القائمة الجانبية) بفلاتر وتفاصيل قابلة للتوسيع وترقيم؛ SW ‏v14.

- **التحقق:** lint نظيف + **340/340 اختباراً (28 حزمة)** + بناء web ناجح. فحص حي عبر Funnel: دخول 200 مع JWT ‏259200 ثانية وكوكي `Max-Age=259200`، صفحة `/audit-logs` ‏200، audit بلا مصادقة 401، سجلات `auth.login/login_failed/update_profile/logout` ظهرت بالـIP الحقيقي وبدون كلمات مرور، LAN ‏200، ولا `Audit log write failed` في السجلات.
- **الإنتاج:** نسخة DB ‏`backups/db/wifi_network_20261210_234454.dump` → مزامنة `6393ee9` → بناء web → `npm run migrate` (الجدول أُنشئ) → ضبط `SESSION_TTL_HOURS=72` → إعادة تشغيل الخادم (PID جديد + مجدول يعمل). متبقي لاحقاً من المرحلة 2: JWT refresh، ‏2FA، خصوصية الريبو.

---

## تحديث (2026-12-11) — المرحلة 3: نظافة المستودع (6 بنود)

### بند 21 — `.gitignore` جذري + تتبع سكربت الخدمة (commit eac809b)
- إنشاء `.gitignore` جذري: `backups/ logs/ *.log`، بلاطات الخريطة المولّدة، ثنائيات الأنفاق (`*.exe`، ‏ngrok/cloudflared)، الأسرار المحلية، وأغلفة الخدمة المحلية القديمة.
- تتبع ‏`scripts/start-backend-service.ps1` (نسخة حرفية طبق الأصل من مجلد الإنتاج، الذي تستخدمه المهمة المجدولة `WiFiNetworkBackend`) — سكربت الإيقاف المحلي تالف فبقي محلياً مُتجاهَلاً.

### بند 22 — حذف الملفات المهملة من جذر الإنتاج
- حذف الصفريات: `cd dir node npm The { findstr more type operable wifi-network-backend@1.0.0` + `backend/5114` (كلها 0 بايت ومُتحققاً منها قبل الحذف؛ `5114` الجذري غير موجود أصلاً).
- `README-UPDATE-4.txt` ‏(14KB، مذكرة تحديث قديمة) نُقلت بأمان إلى `docs/README-UPDATE-4.txt` في الريبو ثم حُذفت نسخة الجذر (commit 0acf9cd).

### بند 23 — إزالة بلاطات الخريطة من تتبع Git (القرص يُصان)
- ‏`git rm -r --cached backend/public/map-tiles` (2542 ملفاً متتبَّعاً) في dev ثم prod بنفس الأسلوب قبل المزامنة حتى لا يمسّها `reset --hard`.
- التحقق: عدد ملفات القرص بلا أي تغيير في النسختين (dev ‏2542، prod ‏4072 ملف/61MB)، وبلاطة PNG حقيقية تُخدم 200 ‏`image/png`. **تنظيف التاريخ بـfilter-repo مؤجّل رسمياً لمرحلة لاحقة بموافقة المالك** — التاريخ ما زال يحمل البلاطات.

### بند 24 — حذف وحدة subscriptions كودياً (commit 9c2d6cd)
- حذف ‏`backend/src/modules/subscriptions/` وفك مسارها من `app.js`، وحذف استعلام إحصاء الاشتراكات وحقلها من `reports.controller.js` (داشبورد التقارير)، وإزالة الاستعلامات الثلاثة عن جدولها في `devices.service.js` (دمج/رفض/حذف نهائي)، وتسميتها من خريطة كيانات التدقيق وواجهته، وحذف حزمة اختبارها (19 اختباراً).
- جدول `subscriptions` بقي مهجوراً في DB بقرار المالك (بلا migration)؛ ‏`push_subscriptions` الخاصة بإشعارات Web Push مستقلة وسليمة.
- التحقق: lint نظيف + **321/321 اختباراً (27 حزمة)** + بناء ويب + نسخة DB ‏`wifi_network_20261211_001326.dump` قبل النشر + فحص حي: الداشبورد 200 بلا الحقل، و`/api/subscriptions` ‏404.

### بند 25 — مصدر واحد للنسخ الثلاث
- قاعدة معتمدة: **dev ← push ← GitHub ← prod يسحب فقط**. أضيف ‏`scripts/verify-sync.ps1` (ASCII فقط لتوافق PowerShell 5.1) — فحص قراءة فقط لمطابقة HEAD مع `origin/main` ونظافة المتتبَّع.
- النتيجة المُتحقَّقة في النسختين: ‏`synced=True, trackedClean=True, untrackedVisible=0` (خروج 0)؛ و`git status` في prod أصبح نظيفاً تماماً بعد تجاهل المخرجات المحلية.

### بند 26 — GitHub: فحص الأسرار تم، والتبديلان بيد المالك
- فحص تاريخ كامل (عمل وتاريخ، أعداد فقط دون قيم): ملف البيئة الوحيد الذي تتبّع يوماً هو `backend/.env.example`؛ لا مفاتيح خاصة؛ **صفر مطابقة** بين أي قيمة تاريخية وأي سر حالي حقيقي (prod/dev) — كل الإصابات قيم CI/اختبار تجريبية أو عبارات تعليمية في التوثيق (إنجليزية وعربية).
- الريبو الرئيسي ما زال **Public** و`wifi-network-web` ما زال عاماً — التحويل إلى Private وأرشفة المكرر إجراءان من واجهة GitHub بيد المالك (لا `gh` CLI مثبتاً هنا)، ويُتحقق منهما بزيارة عامة (404) بعد التنفيذ.
- مؤجّل كقرارات لاحقة: ‏JWT refresh و2FA (أُخرجا من المرحلة 3)، وfilter-repo للتاريخ، وريپوهات قديمة أخرى (`wifi-network-backend`، ‏`wifi-network-cloud`، ‏`ntsm-*`).

---

## تحديث (2026-12-11) — المرحلة 4: إعدادات بيئة الإنتاج (5 بنود، بموافقة المالك)

### بند 27 — ‏NODE_ENV=production بقلب آمن (commit 0fc7f1e)
- القلب المباشر مُختبَر أولاً في dev وثبت كسره: فرض `production` كان يُفعّل SSL لقاعدة محلية لا تدعمه (`The server does not support SSL connections` → صحة 503 ودخول 500).
- فُكّ الارتباط قبل القلب: ‏`DB_SSL` مستقل (`sslmode=require` أو `DB_SSL=true` فقط — المحلي بلا SSL)؛ كوكي الجلسة `Secure` حسب بروتوكول الطلب الفعلي (HTTPS عام Secure+Lax، وLAN ‏HTTP يعمل)؛ ‏CSP إنتاج مضبوطة (صور https/data، ‏connect wss، بلا `upgrade-insecure-requests`).
- تجربة dev بوضع production على قاعدة مهاجرة: صحة 200 و`schema=current` ودخولا HTTPS/LAN صحيحان بالكوكي. ثم نشر مرحلي في prod (كود أولاً بلا قلب، تحقق، ثم قلب) — ‏`/api-docs` (Swagger) يعمل تحت CSP بلا سكربت مضمّن.
- ضبط prod: ‏`NODE_ENV=production`، ‏`AUTH_COOKIE_SAMESITE=lax`، ‏`DB_SSL=false` (نسخة env: `backups/env/backend.env.20261211_004345.bak`، ونسخة DB: `wifi_network_20261211_004245.dump`).

### بند 28 — ‏ALLOWED_ORIGINS
- قيمة الإنتاج الفعلية كانت صحيحة أصلاً (رابط Funnel) خلافاً للقطة الجدول (`localhost:5173` قيمة dev) — أُضيف `http://localhost:5173` صراحة للقائمة في prod. سياسة المصدر (قائمة + localhost/LAN خاص) كما هي ومُختبرة (غريب مرفوض).

### بند 29 — ‏RATE_LIMIT_MAX
- بقي **2000** في prod بقرار المالك (القيمة الحالية الفعلية — قيمة 1000 كانت من بيئة أخرى).

### بند 30 — سقف مواقع التقارير (كان مرفوضاً عند limit=200)
- ‏ReportBuilder كان قد خُفّض إلى 100 في P0 (زال الرفض 400)، والمتبقي اكتماله: رُفع سقف قائمة المواقع إلى 500 (تحقق المسار `sites.routes.js` + ‏`parsePagination(...,500)`) وطلب الواجهة `limit=500`. تحقق حي: ‏`limit=200` ‏200 (6 مواقع في prod)، و501 ما زال 400.

### بند 31 — ‏/health يبلّغ حالة المخطط الصحيحة
- أُضيف حقل ‏`schema` (‏`current`/`behind`/`unknown`) بفحص فعلي لجدول التدقيق وعمود سلة المهملات، بجانب حالة إقلاع migrations كما هي — فلم يعد `disabled` يضلّل (يثبته اختبار dev: قاعدة تطوير فارغة أبلغت `behind` بصدق).
- فُعّل ‏`RUN_MIGRATIONS=true` في prod: migrations الإقلاع اكتملت (`migration=done`) عند أول إقلاع production.

- **التحقق:** lint نظيف + **330/330 اختباراً (28 حزمة)** + بناء ويب (SW ‏v15) + فحص حي عبر Funnel وLAN: صحة `env=production, db=ok, schema=current`، دخولان ناجحان بكوكيز صحيحة لكل بروتوكول، ‏`/me` بالكوكي 200 في المسارين، ‏CSP مضبوطة، ‏Swagger 200، بلا أخطاء SSL في السجلات. التراجع عند الحاجة: استعادة نسخة `.env` الاحتياطية أعلاه وإعادة تشغيل (التوكنات تبقى صالحة — السر نفسه).

---

## تحديث (2026-12-11) — المرحلة 5: الأداء (10 بنود بعد المراجعة)

رُوجع كل بند مقابل الكود والقياس الفعلي قبل التنفيذ — بعضها كان منجزاً أصلاً من جولات سابقة، فأُضيفت له اختبارات قفل بدل إعادة العمل.

| # | البند | النتيجة |
|---|---|---|
| 32 | استعلام التكرارات | أُعيدت كتابته بـCTE ‏`GROUP BY` على مفاتيح مطبّعة (commit c00777f) بنفس الدلالة (كشف عالمي وعدّ بنطاق الموقع) |
| 33 | صور الأجهزة | **منجز أصلاً** قبل المرحلة (أعمدة قائمة خفيفة بلا صور + حماية تعديل من المحو) — أُضيفت اختبارات قفل |
| 34 | فهرس `(site_id, status)` | **موجود أصلاً** في prod ‏(`devices_site_status_idx`) — الجدول فعلياً 1295 صفاً لا 377k |
| 35 | ضبط PG | **بلا تغيير**: القياس أظهر `shared_buffers=128MB` و`work_mem=4MB` — عند الهدفين أصلاً، فلا إعادة تشغيل PG |
| 36 | فهرس trgm الوهمي | كان btree باسم مضلل — ‏ثُبّت `pg_trgm` وأُعيد إنشاء الفهرس GIN ‏`gin_trgm_ops` + 4 أعمدة بحث أخرى في الأجهزة |
| 37 | ‏refetchInterval | الافتراضي العام `InBackground:false` موجود في `main.jsx` أصلاً — أُضيف صراحة لاستطلاعات Tracking/Settings/SyncIndicator؛ الداشبورد والبلاغات تُحدَّث بالسوكيت من Layout بلا استطلاع (مقصود) |
| 38 | قياس قبل/بعد | الجدول أدناه |
| 39 | تجميع ميكروتك | لقطة جلسة واحدة + كاش 30s (commit 5ed9e07) — ‏`testConnection` كان يفتح جلستين |
| 40 | ‏manualChunks | ‏recharts ‏422KB وleaflet ‏150KB منفصلتان؛ ‏ReportsPage ‏440KB ← ‏31KB |
| 41 | حد pagination | منفذ في المرحلة 4 أصلاً (سقف المواقع 500) وتم التحقق مجدداً |

### قياسات موثقة (بند 38) — على إنتاج حي
| القياس | قبل | بعد |
|---|---|---|
| تنفيذ استعلام التكرارات (EXPLAIN ANALYZE) | ‏3423ms ‏(139,852 buffer) | ‏**4.5ms ‏(73 buffer)** |
| ‏GET /api/reports/dashboard | ‏3198 / 5284 / 5075ms | ‏**39 / 20 / 21ms** |
| قيمة `duplicates` | ‏153 | ‏153 (تطابق دلالي على البيانات الحقيقية) |
| ‏GET /api/devices?limit=100 | ‏181,976B ‏(42ms) | ‏181,976B ‏(37ms) — الصور مستثناة قبل وبعد |
| حزمة ReportsPage | ‏440.5KB | ‏30.8KB (+ ‏recharts ‏422KB عند الطلب فقط) |

- **التحقق:** lint نظيف + **336/336 اختباراً (29 حزمة)** + بناء ويب (SW ‏v16) + نشر prod بنسخة DB ‏`wifi_network_20261211_010126.dump` وهجرة (`pg_trgm` + الفهارس الخمسة مُتحقق منها) وإعادة تشغيل ( ‏`migration=done, schema=current`).

---

## تحديث (2026-12-11) — المرحلة 6: لمسات تصميم احترافية (42–47) — واجهة فقط

- **42 هياكل التحميل:** فُعّل `.skeleton` الموجود بمكونات `TableSkeleton/CardsSkeleton/ListSkeleton` على توكنات التصميم الحالية، واستُبدلت محمّلات كامل الصفحة في Users/Audit/Tickets/Sites/Devices/Reports/NetworkRoutes/MapPoints/Tracking وPageLoader. دوّارات الأزرار أثناء الإرسال بقيت كما هي (مكانها الصحيح).
- **43 مكوّن StatusBadge موحّد:** مكوّن واحد (`components/StatusBadge.jsx`) بنغمات لون موحدة و‏`toneForStatus`، استُبدلت به الشارات المكررة في Devices/Tickets/MapPoints/Users/AuditLogs وحُذفت خرائط الألوان المحلية. ألوان الخريطة وُحّدت على توكنات الهوية (نقاط التتبع تستخدم كلاسات `bg-success/warning/primary`؛ قيم Leaflet الحرفية بقيت ثوابت ألوان موحدة المصدر لأن divIcon يحتاجها صراحة).
- **44 خط عربي:** حُمّل ‏IBM Plex Sans Arabic ذاتياً (400/500/600/700، مجموعتا arabic+latin، 12 ملف woff2 في `public/fonts` بلا أي حزمة npm) واعتُمد أولاً في سلسلة الخط، مع `font-display: swap`. أُضيف `.tnum` (أرقام جدولية) على عناوين IP/MAC في جدول وبطاقات الأجهزة وعنوان IP في سجل التدقيق وأرقام الهواتف في بطاقات المستخدمين.
- **45 بطاقات موبايل تحت md:** الأجهزة — بطاقاتها الغنية الموجودة تُفرض تحت 768px عبر خطاف `matchMedia` مهما كان وضع سطح المكتب المحفوظ (ويُخفى مبدّل العرض على الموبايل)؛ المستخدمون — قائمة بطاقات جديدة بنفس البيانات والإجراءات والشارات، والجدول مخفي تحت md.
- **46 الوضع الليلي:** فحص سطري كامل للملفات الأربعة أظهر **صفر فجوات حقيقية** (كل كلاس فاتح مقترن بـ`dark:` مقابل، والبقايا زخارف `bg-white/5` مقصودة في الوضعين) — لا تغيير لزم، والادعاء القديم (20+13 فجوة) لا يطابق الكود الحالي.
- **47 الستايلات المضمنة:** الثابت منها حُوّل لكلاسات (مواضع تحكم الخريطة بأصناف مركّبة `map-ctrl-*` في CSS تنتصر على Leaflet، و`max-w` للشارات، وارتفاعات الخرائط، ومحاذاة النص، وتأخيرات الحركة الثابتة `[animation-delay:...]`). الديناميكي بقي مضمّناً بضرورة: عروض أشرطة التقدم، وتأخير التدرج حسب الفهرس، وHTML علامات Leaflet، ولوحة ألوان الرسوم.
- **التحقق:** بناء ويب ناجح بعد كل دفعة (بلا أي تغيير خلفي في هذه المرحلة — آخر تشغيل كامل 336/336 ما زال سارياً) + نشر ويب فقط في prod بلا إعادة تشغيل خادم (SW ‏v17): الخط يُخدم 200 ‏`font/woff2`، والـCSS الحي يحوي الخط والـ`.tnum` والهياكل، والدخول والصحة سليمان.
