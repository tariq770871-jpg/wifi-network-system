require('dotenv').config();
const logger = require('../utils/logger');

// مدة الجلسة: JWT + كوكي "تذكرني" بنفس المدة. الافتراضي 72 ساعة (قُلّصت من 7 أيام)،
// قابلة للضبط عبر SESSION_TTL_HOURS ومحدودة بسقف 7 أيام كحد أقصى.
const sessionTtlHoursRaw = parseInt(process.env.SESSION_TTL_HOURS, 10);
const sessionTtlHours = Number.isFinite(sessionTtlHoursRaw)
    ? Math.min(168, Math.max(1, sessionTtlHoursRaw))
    : 72;

// SSL قاعدة البيانات منفصل عن NODE_ENV: خادم PostgreSQL المحلي لا يدعم SSL
// (فرضه عبر production كان يكسر الاتصال كلياً)، بينما السحابي يفرضه عبر
// sslmode=require في DATABASE_URL أو DB_SSL=true صراحة.
function dbSslEnabled(databaseUrl, dbSslFlag) {
    return dbSslFlag === 'true' || /sslmode\s*=\s*require/i.test(databaseUrl || '');
}

const config = {
    env: process.env.NODE_ENV || 'development',
    port: process.env.PORT || 3000,
    database: {
        url: process.env.DATABASE_URL,
        ssl: dbSslEnabled(process.env.DATABASE_URL, process.env.DB_SSL),
        pool: {
            // TEST-STABILITY: كل ملف اختبار يحصل على نسخة pool مستقلة (Jest يعزل
            // الوحدات لكل ملف)، فبعد 47 ملفاً تتجاوز الاتصالات حد PostgreSQL (100).
            // الاختبارات تضبط DB_POOL_MAX=1 عبر jest.config.js؛ الإنتاج يبقى 20.
            max: (() => {
                const n = parseInt(process.env.DB_POOL_MAX, 10);
                return Number.isFinite(n) && n > 0 ? Math.min(n, 50) : 20;
            })(),
            idleTimeoutMillis: 30000,
            // 10s: واقعي للاتصالات TLS عبر Pooler السحابي (Supabase/Neon) من مناطق بعيدة
            connectionTimeoutMillis: 10000,
        },
    },
    jwt: {
        secret: process.env.JWT_SECRET,
        expiresIn: `${sessionTtlHours}h`,
        ttlHours: sessionTtlHours,
        ttlMs: sessionTtlHours * 60 * 60 * 1000,
    },
    cors: {
        get origins() {
            const raw = process.env.ALLOWED_ORIGINS;
            if (!raw || raw.trim() === '') {
                // SECURITY: في الإنتاج يُمنع السماح بكل المصادر — لا بد من قائمة صريحة
                // (allow-all مع credentials يفتح باب هجمات CSRF/CORS من أي موقع)
                if ((process.env.NODE_ENV || 'development') === 'production') {
                    logger.error('FATAL: ALLOWED_ORIGINS مطلوب في الإنتاج (قائمة أصول مفصولة بفواصل) — رفض بدء التشغيل');
                    process.exit(1);
                }
                logger.warn('[WARN] ALLOWED_ORIGINS فارغ — يُسمح فقط بـ localhost وشبكات LAN الخاصة (تطوير)');
                return null;
            }
            return raw.split(',').map(o => o.trim()).filter(Boolean);
        },
    },
};

const required = ['DATABASE_URL', 'JWT_SECRET'];
const missing = required.filter(key => !process.env[key]);
if (missing.length > 0 && config.env === 'production') {
    logger.error(`Missing required env variables: ${missing.join(', ')}`);
    process.exit(1);
}
if (missing.length > 0) {
    logger.warn(`[WARN] Missing env variables: ${missing.join(', ')}`);
}

module.exports = config;
module.exports.dbSslEnabled = dbSslEnabled;
