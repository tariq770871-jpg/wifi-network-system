/**
 * حماية /api-docs بحساب المدير
 * ----------------------------
 * - متصفح غير مسجل → إعادة توجيه لواجهة الدخول بدل JSON خام.
 * - طلب API بلا توكن → 401 (من authenticate).
 * - مستخدم غير مدير → 403.
 * - مدير → 200 (Swagger UI).
 * الكوكي HttpOnly المدعوم في authenticate يجعل الصفحة تعمل من المتصفح بعد الدخول.
 */
const { authenticate } = require('./auth');

const ACCESS_DENIED_HTML = `<!doctype html>
<html lang="ar" dir="rtl">
<head><meta charset="utf-8"><title>غير مصرح</title></head>
<body style="font-family:system-ui,sans-serif;padding:48px;text-align:center">
  <h1>403</h1>
  <p>هذه الصفحة متاحة للمدير فقط.</p>
  <p><a href="/">العودة إلى النظام</a></p>
</body>
</html>`;

module.exports = function docsAuth(req, res, next) {
    const bearer = req.headers.authorization?.split(' ')[1];
    const hasToken = !!(bearer || req.cookies?.token);
    const wantsHtml = (req.headers.accept || '').includes('text/html');

    if (!hasToken && wantsHtml) return res.redirect('/');

    authenticate(req, res, () => {
        if (req.user.role !== 'admin') {
            if (wantsHtml) return res.status(403).type('html').send(ACCESS_DENIED_HTML);
            return res.status(403).json({ success: false, error: 'ليس لديك صلاحية للوصول' });
        }
        next();
    });
};
