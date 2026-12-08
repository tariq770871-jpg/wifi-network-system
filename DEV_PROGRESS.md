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
- **التاريخ/الوقت:** 2026-12-08 08:29:29 +03:00
- **المسار الذي تم العمل منه:** `C:\Users\lenovo\wifi-network-system-dev` (نسخة التطوير)
- **الفرع:** `docs/dev-progress-log` (تم دفعه إلى GitHub ثم دمجه إلى `main`)
- **commit هذا السجل على GitHub:** `dad0875` — "docs: add DEV_PROGRESS log and safe GitHub-first workflow"
- **آخر commit معروف على main قبل هذا السجل:** `e6f99bbd3fb46117aefff4f32e9b8641bb95046a` — "Apply review fixes: tile CORP, isolated tests, env proxy, a11y, polling"
- **ملخص آخر تطوير (حرفي):**
  1. تم التحقق أن المحلي الرئيسي وGitHub كانا متطابقين على `e6f99bb` قبل بدء هذا الإجراء.
  2. تم إنشاء نسخة تطوير محلية جديدة مرتبطة بـ GitHub في `C:\Users\lenovo\wifi-network-system-dev` (clone من المستودع).
  3. تم إنشاء ملف `DEV_PROGRESS.md` هذا ليكون سجل التطوير الإلزامي الذي يحدد آخر حالة عمل لمن يكمل بعد ذلك.
  4. لم يتم تعديل ملفات النظام الإنتاجي المحلي (`C:\Users\lenovo\wifi-network-system`) ولم يتم لمس قاعدة البيانات أو بيانات التشغيل.

## حالة النظام/المزامنة وقت هذا السجل
- **GitHub `origin/main`:** تم دفع هذا السجل وهو الآن عند `dad0875` (يتضمن `DEV_PROGRESS.md`).
- **المحلي الرئيسي (إنتاج):** `C:\Users\lenovo\wifi-network-system` على `main` عند `e6f99bb`، **لم يُسحب عليه التحديث** (آمن، بدون لمس التشغيل/DB). عند اعتماد النقل: تنفيذ `git pull --rebase origin main` من مجلد الإنتاج.
- **نسخة التطوير:** `C:\Users\lenovo\wifi-network-system-dev` على `main` ومطابق لـ `origin/main`.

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
- 2026-12-08 08:29:29 +03:00 — إنشاء نسخة التطوير `C:\Users\lenovo\wifi-network-system-dev` + إنشاء ملف `DEV_PROGRESS.md` لتتبع آخر تطوير ونقل التحديثات بأمان. (لا تغيير على الإنتاج/DB)
