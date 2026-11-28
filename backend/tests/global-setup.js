// GLOBAL TEST SETUP: يرفض التشغيل على قاعدة التطوير، ثم يضمن وجود المخطط قبل أي اختبار.
// قاعدة الاختبار قد تكون جديدة تماماً (CI/حاوية نظيفة): CREATE TABLE IF NOT EXISTS يجعل التشغيل idempotent.
require('dotenv').config();
const fs = require('fs');
const path = require('path');

// استخراج اسم القاعدة (URL من وحدة url لتفادي no-undef في ESLint)
const { URL: NodeURL } = require('url');
const dbName = (value) => {
    if (!value) return null;
    try {
        return new NodeURL(value).pathname.slice(1) || null;
    } catch {
        return null;
    }
};

// الحارس: يُقارن بقاعدة التطوير المقروءة من backend/.env فقط، دون فرض لاحقة _test
// (كيلا يُكسر CI الذي يعمل بلا .env على قاعدة بلا لاحقة).
const devEnvPath = path.join(__dirname, '..', '.env');
let devDb = null;
if (fs.existsSync(devEnvPath)) {
    const match = fs.readFileSync(devEnvPath, 'utf8').match(/^DATABASE_URL=(.+)$/m);
    if (match) devDb = dbName(match[1].trim());
}
const currentDb = dbName(process.env.DATABASE_URL);
if (devDb && currentDb === devDb) {
    console.error(`رفض التشغيل: قاعدة الاختبار تطابق قاعدة التطوير (${devDb}). استخدم npm run test:isolated`);
    process.exit(1);
}

module.exports = async function globalSetup() {
    if (!process.env.DATABASE_URL || /file:/.test(process.env.DATABASE_URL)) {
        console.log('[global-setup] DATABASE_URL غير مضبوط على PostgreSQL — تخطي إنشاء المخطط');
        return;
    }
    const { migrate } = require('../src/shared/db/migrate');
    const { pool } = require('../src/shared/db/index');
    try {
        await migrate();
        console.log('[global-setup] المخطط جاهز على قاعدة الاختبار');
    } catch (err) {
        console.error('[global-setup] فشل إعداد المخطط:', err.message);
        throw err;
    } finally {
        // نغلق الاتصالات كي لا تعيق jest --runInBand أو تسرّب مقابض
        await pool.end().catch(() => {});
    }
};
