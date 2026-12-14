/**
 * بذرة حسابات اختبارات E2E (Playwright) — idempotent
 * الاستخدام: npm run seed:e2e   (يتطلب DATABASE_URL وتشغيل migrate قبلها)
 * ينشئ/يحدّث: e2e_runner (technician) + e2e_admin (admin) بكلمات المرور المتوقعة في web/e2e/*.spec.js
 */
const bcrypt = require('bcryptjs');
const { pool } = require('../src/shared/db');

const USERS = [
    {
        username: process.env.E2E_RUNNER_USERNAME || 'e2e_runner',
        password: process.env.E2E_RUNNER_PASSWORD || 'E2ePass@2026',
        fullName: process.env.E2E_RUNNER_FULL_NAME || 'E2E Runner',
        role: 'technician',
    },
    {
        username: process.env.E2E_ADMIN_USERNAME || 'e2e_admin',
        password: process.env.E2E_ADMIN_PASSWORD || 'E2eAdmin@2026',
        fullName: process.env.E2E_ADMIN_FULL_NAME || 'E2E Admin',
        role: 'admin',
    },
];

async function seed() {
    let adminId = null;
    for (const u of USERS) {
        const hashed = await bcrypt.hash(u.password, 10);
        const res = await pool.query(
            `INSERT INTO users (username, hashed_password, full_name, role, is_active)
             VALUES ($1, $2, $3, $4, true)
             ON CONFLICT (username) DO UPDATE
               SET hashed_password = EXCLUDED.hashed_password,
                   full_name = EXCLUDED.full_name,
                   role = EXCLUDED.role,
                   is_active = true
             RETURNING id`,
            [u.username, hashed, u.fullName, u.role]
        );
        if (u.role === 'admin') adminId = res.rows[0].id;
        console.log(`[e2e-seed] ${u.username} (${u.role}) جاهز`);
    }
    // جهاز بموقع ثابت: اختبارات العدّاد وعلامات الخريطة والجدول تعتمد عليه حتماً من أول تشغيل
    await pool.query(
        `INSERT INTO devices (name, device_number, status, approval_status, location_lat, location_lng, coordinate_source, created_by)
         SELECT 'E2E Seed Device', 'E2E-SEED-1', 'offline', 'approved', 15.3694, 44.1910, 'manual', $1
         WHERE NOT EXISTS (SELECT 1 FROM devices WHERE device_number = 'E2E-SEED-1')`,
        [adminId]
    );
    console.log('[e2e-seed] E2E Seed Device (located) جاهز');
}

seed()
    .then(async () => { await pool.end(); process.exit(0); })
    .catch(async (err) => {
        console.error('[e2e-seed] فشل:', err.message);
        await pool.end().catch(() => {});
        process.exit(1);
    });
