const express = require('express');
const path = require('path');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const helmet = require('helmet');
const compression = require('compression');
const morgan = require('morgan');
const cookieParser = require('cookie-parser');
const jwt = require('jsonwebtoken');
const swaggerUi = require('swagger-ui-express');
const config = require('./shared/config');
const logger = require('./shared/utils/logger');
const { requestId } = require('./shared/middleware/requestId');
const { i18n } = require('./shared/i18n');
const { runMigrationsOnBoot, migrationState } = require('./shared/db/migrate');
const { startSchedulers, getSchedulerHeartbeat } = require('./shared/services/scheduler.service');
const { setIo } = require('./shared/realtime');
const { query } = require('./shared/db');

const errorHandler = require('./shared/middleware/errorHandler');
const docsAuth = require('./shared/middleware/docs-auth');
const { loginLimiter } = require('./shared/middleware/login-rate-limit');
const { auditLog } = require('./shared/middleware/audit-log');
const { isAllowedOrigin } = require('./shared/utils/origin');

const { authRoutes } = require('./modules/auth');
const { usersRoutes } = require('./modules/users');
const { ticketsRoutes } = require('./modules/tickets');
const { trackingRoutes } = require('./modules/tracking');
const { mapPointsRoutes } = require('./modules/map-points');
const { mapTilesRoutes } = require('./modules/map-tiles');
const { reportsRoutes } = require('./modules/reports');
const { signalRoutes } = require('./modules/signal');
const { networksRoutes } = require('./modules/networks');
const { devicesRoutes } = require('./modules/devices');
const { sitesRoutes } = require('./modules/sites');
const { warehousesRoutes } = require('./modules/warehouses');
const { networkRoutes } = require('./modules/network-routes');
// FEATURE: إشعارات Web Push (تصل للهاتف والمتصفح حتى والتاب مغلق)
const { pushRoutes } = require('./modules/push');
// FEATURE: فحص حالة النظام (سجل الأخطاء + المزامنة) — للإعدادات فقط
const { systemRoutes } = require('./modules/system');
const { auditRoutes } = require('./modules/audit');
// FEATURE: قياسات أداء الواجهة (Web Vitals) — استقبال من المتصفح وعرض للمشرف
const { telemetryRoutes } = require('./modules/telemetry');

const specs = require('./shared/swagger');

const app = express();

// MIGRATIONS: عند تفعيل RUN_MIGRATIONS=true تعمل ترقيات المخطط (idempotent) مرة
// واحدة عند إقلاع كل حاوية — تستخدم لدفع تغييرات المخطط إلى قاعدة الإنتاج
// بدون وصول مباشر، وتُعرض حالتها في /health للتحقق
runMigrationsOnBoot();

// PROXY: Vercel يضع الطلب خلف وكيل واحد — بدون هذا يرفض express-rate-limit
// ترويسة X-Forwarded-For (ERR_ERL_UNEXPECTED_X_FORWARDED_FOR) ويفشل تحديد IP المستخدم
app.set('trust proxy', 1);

// SECURITY: حماية HTTP headers (XSS، clickjacking، sniffing...)
// CSP في production مضبوطة لطبيعة التطبيق (بلاطات خرائط https، صور أجهزة data:،
// سوكيت wss) وبدون upgrade-insecure-requests حتى لا تنكسر الواجهة عبر LAN ‏HTTP.
app.use(helmet({
    contentSecurityPolicy: config.env === 'production' ? {
        directives: {
            defaultSrc: ["'self'"],
            baseUri: ["'self'"],
            fontSrc: ["'self'", 'https:', 'data:'],
            formAction: ["'self'"],
            frameAncestors: ["'self'"],
            imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
            mediaSrc: ["'self'", 'data:', 'blob:'],
            objectSrc: ["'none'"],
            scriptSrc: ["'self'"],
            scriptSrcAttr: ["'none'"],
            styleSrc: ["'self'", 'https:', "'unsafe-inline'"],
            connectSrc: ["'self'", 'https:', 'wss:'],
            workerSrc: ["'self'", 'blob:'],
            upgradeInsecureRequests: null,
        },
    } : false,
    crossOriginEmbedderPolicy: false,
}));

// SECURITY: بلاطات الخريطة تُضمَّن كصور من أصل مختلف (واجهة 5174 أو Vercel ← Render).
// نسمح لها وحدها بترويسة CORP = cross-origin، وتبقى بقية المسارات same-origin.
const allowCrossOriginTiles = (req, res, next) => {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    next();
};
app.use(['/map-tiles', '/api/map-tiles'], allowCrossOriginTiles);

// PERFORMANCE: ضغط الاستجابات (gzip/deflate)
app.use(compression());

// Correlation: معرّف فريد لكل طلب + ترجمة حسب Accept-Language
app.use(requestId);
app.use(i18n);

// Create HTTP server for Socket.IO
const server = http.createServer(app);

// Initialize Socket.IO
const corsOrigins = config.cors.origins;

const io = new Server(server, {
  cors: {
    // SECURITY: لا allow-all — قائمة صريحة + localhost/LAN فقط
    origin: (origin, callback) => callback(null, isAllowedOrigin(origin, corsOrigins)),
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
    credentials: true,
  },
});

// الخدمات التي تعمل بدون طلب HTTP (الجلب التلقائي) تحتاج نفس منفذ البث
setIo(io);

// SECURITY: مصادقة إلزامية على مصافحة Socket.IO — لا اتصالات مجهولة
// يقبل: handshake.auth.token أو ترويسة Authorization أو كوكي الجلسة HttpOnly
io.use(async (socket, next) => {
  try {
    const bearer = (socket.handshake.headers?.authorization || '').replace(/^Bearer\s+/i, '');
    let cookieToken = null;
    const rawCookie = socket.handshake.headers?.cookie;
    if (rawCookie) {
      const match = /(?:^|;\s*)token=([^;]+)/.exec(rawCookie);
      if (match) cookieToken = decodeURIComponent(match[1]);
    }
    const token = socket.handshake.auth?.token || bearer || cookieToken;
    if (!token) return next(new Error('unauthorized'));
    const payload = jwt.verify(token, config.jwt.secret);
    // SECURITY: نتحقق من المستخدم ودوره وحالته من قاعدة البيانات (لا نثق بغرف JWT القديمة)
    const result = await query('SELECT id, username, role, is_active FROM users WHERE id = $1', [payload.userId]);
    const user = result.rows[0];
    if (!user || user.is_active === false) return next(new Error('unauthorized'));
    socket.data.user = { userId: user.id, username: user.username, role: user.role };
    next();
  } catch {
    next(new Error('unauthorized'));
  }
});

// Make io accessible in routes/controllers via req.io
app.use((req, res, next) => {
  req.io = io;
  next();
});

// Socket.IO connection handling
io.on('connection', (socket) => {
  const { role, userId } = socket.data.user || {};
  // غرفة المستخدم الشخصية: تسمح بإشعار الفني المعيَّن ببلاغه دون بثّه لبقية الفنيين
  if (userId != null) socket.join(`user:${userId}`);

  socket.on('join_room', (room) => {
    // SECURITY: يُسمح بالانضمام لغرفة دوره فقط — لا انتحال غرف admin/support
    if (typeof room !== 'string' || room !== role) return;
    socket.join(room);
  });

  socket.on('leave_room', (room) => {
    if (typeof room === 'string' && room === role) socket.leave(room);
  });

  socket.on('disconnect', () => {
    /* تنظيف تلقائي */
  });
});

// CORS - قائمة صريحة + localhost/LAN فقط (كان origin:true يفتح كل المصادر)
app.use(cors({
    origin: (origin, callback) => callback(null, isAllowedOrigin(origin, corsOrigins)),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
    allowedHeaders: ['Content-Type', 'Authorization'],
}));

// OFFLINE TILES: بلاطات خريطة محلية للعمل دون إنترنت — backend/public/map-tiles/{layer}/{z}/{x}/{y}.png
// تُخدَم قبل حارس معدل الطلبات لأن تحميل الخريطة يولّد عشرات الطلبات الصغيرة في الدقيقة
app.use('/map-tiles', express.static(path.join(__dirname, '..', 'public', 'map-tiles'), {
    maxAge: '7d',
    immutable: true,
}));

// Rate limiting
// الحد قابل للضبط عبر RATE_LIMIT_MAX — الإنتاج الافتراضي 200/15د،
// وترفعه بيئة الاختبار المحلية (E2E) لأن الحزمة الكاملة تتجاوز 200 طلب من نفس IP
const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: parseInt(process.env.RATE_LIMIT_MAX, 10) || 200,
    message: { success: false, error: 'طلبات كثيرة جداً، حاول لاحقاً' },
    standardHeaders: true,
    legacyHeaders: false,
    // تحميل الخريطة يولّد عشرات الطلبات — لا تُحتسب ضمن حد API
    skip: (req) => /^\/api\/map-tiles\/(?:street|satellite|offline)\/\d+\/\d+\/\d+\.png$/.test(req.path),
});
app.use(limiter);

// Body parsing
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// AUDIT: سجل تدقيق كل العمليات المعدِّلة (يُسجَّل عند finish بعد تعيين req.user في المسارات)
app.use(auditLog);

// SECURITY: حد محاولات الدخول (10 فاشلة/15د لكل مستخدم+IP) — الناجحة لا تُحتسب
app.use('/api/auth/login', loginLimiter);

// Logging: morgan يمر عبر الـ logger المنظم مع request-id
morgan.token('id', (req) => req.id);
app.use(morgan(':id :method :url :status :res[content-length] - :response-time ms', {
    stream: { write: (line) => logger.info(line.trim()) },
    skip: (req) => req.url === '/health',
}));

// Health check: يتضمن فحص قاعدة البيانات
app.get('/health', async (req, res) => {
    let db = 'ok';
    let schema = 'unknown';
    try {
        await query('SELECT 1');
        // حالة المخطط الفعلية (بغض النظر عن تشغيل migrations عند الإقلاع):
        // جدول التدقيق + عمود حذف الأجهزة + جدول قياسات الأداء تمثل آخر الترقيات المعروفة.
        const schemaRes = await query(
            `SELECT to_regclass('public.audit_logs') AS audit_tbl,
                    to_regclass('public.web_vitals') AS vitals_tbl,
                    EXISTS (SELECT 1 FROM information_schema.columns
                            WHERE table_schema = 'public' AND table_name = 'devices' AND column_name = 'deleted_at') AS deleted_col`
        );
        schema = (schemaRes.rows[0]?.audit_tbl && schemaRes.rows[0]?.deleted_col && schemaRes.rows[0]?.vitals_tbl) ? 'current' : 'behind';
    } catch {
        db = 'degraded';
    }
    const schedulers = getSchedulerHeartbeat();
    const payload = {
        status: 'ok',
        db,
        // حالة ترقيات المخطط الذاتية (disabled/running/done/failed)
        migration: migrationState.status,
        schema,
        schedulers,
        schedulerStale: schedulers.some((s) => s.stale),
        timestamp: new Date().toISOString(),
        env: config.env,
        uptime_s: Math.floor(process.uptime()),
    };
    if (migrationState.error) payload.migration_error = migrationState.error;
    res.status(db === 'ok' ? 200 : 503).json(payload);
});

// Swagger — محمي بحساب المدير (كان مكشوفاً للعامة)
app.use('/api-docs', docsAuth, swaggerUi.serve, swaggerUi.setup(specs, {
    customCss: '.swagger-ui .topbar { display: none }',
    swaggerOptions: { persistAuthorization: true },
}));

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/tickets', ticketsRoutes);
app.use('/api/tracking', trackingRoutes);
app.use('/api/map-points', mapPointsRoutes);
app.use('/api/map-tiles', mapTilesRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api/signal', signalRoutes);
app.use('/api/networks', networksRoutes);
app.use('/api/devices', devicesRoutes);
// FEATURE: الشبكات/المواقع — مبدّل الشبكات في الواجهة يجلب من هنا
app.use('/api/sites', sitesRoutes);
app.use('/api/warehouses', warehousesRoutes);
// FEATURE: مسارات الشبكة — عتبة السقوط + تأكيد + تنبيهات فورية
app.use('/api/network-routes', networkRoutes);
// FEATURE: إشعارات Web Push — الاشتراك/المفتاح العام/الحالة
app.use('/api/push', pushRoutes);
app.use('/api/system', systemRoutes);
app.use('/api/audit-logs', auditRoutes);
app.use('/api/telemetry', telemetryRoutes);

// TEST-LINK: خدمة واجهة React المبنية (web/dist) من نفس الخادم — للنسخة التجريبية فقط
const webDist = path.resolve(__dirname, '..', '..', 'web', 'dist');
if (require('fs').existsSync(path.join(webDist, 'index.html'))) {
    app.use(express.static(webDist, { index: false, maxAge: '1h', setHeaders: (res, filePath) => {
        const normalized = filePath.split(path.sep).join('/');
        if (normalized.includes('/assets/')) {
            // أسماء Vite مُجزّأة (hash) — لا تتغير أبداً لنفس النسخة: تخزين دائم يسرّع عودة الهاتف
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else if (normalized.includes('/fonts/')) {
            res.setHeader('Cache-Control', 'public, max-age=2592000');
        }
    }}));
    app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api') || req.path.startsWith('/socket.io') ||
            req.path.startsWith('/map-tiles') || req.path.startsWith('/api-docs')) return next();
        res.sendFile(path.join(webDist, 'index.html'));
    });
    logger.info('TEST-LINK: serving web dist from ' + webDist);
}

// 404
app.use((req, res) => {
    res.status(404).json({ success: false, error: req.t ? req.t('ROUTE_NOT_FOUND') : 'المسار غير موجود' });
});

// Error handler
app.use(errorHandler);

// STABILITY: منع انهيار العملية على أخطاء غير معالجة
process.on('unhandledRejection', (reason) => {
    logger.error('Unhandled Rejection', { reason: reason instanceof Error ? reason.stack : reason });
});
process.on('uncaughtException', (err) => {
    logger.error('Uncaught Exception - exiting', { reason: err.stack });
    process.exit(1);
});

const PORT = config.port;

// Only start listening when run directly (not during tests / imports)
if (process.env.NODE_ENV !== 'test' && require.main === module) {
    server.listen(PORT, () => {
        logger.info(`Server running on port ${PORT}`, { env: config.env, docs: `/api-docs` });
        // STABILITY: تشغيل مهام المجدول (فحص الانقطاع كل دقيقة + تنبيهات التشغيل + مزامنة الاكتشاف)
        // كان الاستيراد موجوداً بدون استدعاء — أي المهام لم تكن تعمل أبداً.
        try {
            startSchedulers();
            logger.info('Schedulers started (disconnect-check + ops-alerts + discovery-sync)');
        } catch (err) {
            logger.error('Failed to start schedulers', { reason: err.message });
        }
    });
}

module.exports = { app, server, io };