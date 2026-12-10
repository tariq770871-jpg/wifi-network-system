// تشغيل Jest على قاعدة اختبار منفصلة (<DATABASE_URL>_test) بدل قاعدة التطوير.
// الاستخدام: npm run test:isolated [-- <args>]
const path = require('path');
const { spawn } = require('child_process');

require('dotenv').config();
const { Client } = require('pg');

async function main() {
    const devUrl = process.env.DATABASE_URL;
    if (!devUrl) {
        console.error('[test] DATABASE_URL غير محدد في البيئة أو backend/.env');
        process.exit(1);
    }

    let url;
    try {
        url = new URL(devUrl);
    } catch {
        console.error('[test] DATABASE_URL غير صالح');
        process.exit(1);
    }

    const base = url.pathname.slice(1);
    const testDb = base.endsWith('_test') ? base : `${base}_test`;
    if (!/^[A-Za-z0-9_]+$/.test(testDb)) {
        console.error(`[test] اسم قاعدة اختبار غير صالح: ${testDb}`);
        process.exit(1);
    }

    const admin = new Client({ connectionString: devUrl });
    try {
        await admin.connect();
        // قاعدة نظيفة في كل تشغيل: الاختبارات تفترض غياب البيانات القديمة (مثل فلتر التكرارات)
        // وكان التراكم بين التشغيلات المحلية يُفشل اختبارات سليمة.
        const found = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [testDb]);
        if (found.rowCount > 0) {
            await admin.query(`DROP DATABASE "${testDb}"`);
            console.log(`[test] حُذفت قاعدة الاختبار القديمة ${testDb} لبدء نظيف`);
        }
        try {
            await admin.query(`CREATE DATABASE "${testDb}"`);
            console.log(`[test] أُنشئت قاعدة الاختبار ${testDb}`);
        } catch (err) {
            console.error(`[test] تعذّر إنشاء ${testDb}: ${err.message}`);
            console.error('[test] نفّذ مرة واحدة بحساب مدير PostgreSQL ثم أعد المحاولة:');
            console.error(`       CREATE DATABASE ${testDb} OWNER ${url.username};`);
            process.exit(1);
        }
    } catch (err) {
        console.error(`[test] تعذّر الاتصال بقاعدة البيانات: ${err.message}`);
        process.exit(1);
    } finally {
        await admin.end().catch(() => {});
    }

    url.pathname = `/${testDb}`;
    const jestBin = path.join(__dirname, 'node_modules', 'jest', 'bin', 'jest.js');
    console.log(`[test] تشغيل Jest على ${testDb}`);
    const child = spawn(
        process.execPath,
        [jestBin, '--runInBand', ...process.argv.slice(2)],
        {
            cwd: __dirname,
            stdio: 'inherit',
            env: { ...process.env, NODE_ENV: 'test', DATABASE_URL: url.toString() },
        }
    );
    child.on('close', (code) => process.exit(code ?? 1));
}

main().catch((err) => {
    console.error('[test] خطأ غير متوقع:', err.message);
    process.exit(1);
});
