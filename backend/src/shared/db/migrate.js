const { pool } = require('./index');
const logger = require('../utils/logger');

const migrations = [
    // Users table
    `CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        username VARCHAR(50) UNIQUE NOT NULL,
        email VARCHAR(100) UNIQUE,
        full_name VARCHAR(100) NOT NULL,
        hashed_password VARCHAR(255) NOT NULL,
        role VARCHAR(20) DEFAULT 'technician' CHECK (role IN ('admin', 'support', 'technician')),
        phone VARCHAR(20),
        is_active BOOLEAN DEFAULT true,
        tracking_enabled BOOLEAN DEFAULT false,
        tracking_veto BOOLEAN DEFAULT false,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,

    // Tickets table
    `CREATE TABLE IF NOT EXISTS tickets (
        id SERIAL PRIMARY KEY,
        title VARCHAR(200) NOT NULL,
        description TEXT,
        customer_name VARCHAR(100) NOT NULL,
        customer_phone VARCHAR(20),
        customer_address VARCHAR(255),
        location_lat DOUBLE PRECISION,
        location_lng DOUBLE PRECISION,
        status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'assigned', 'in_progress', 'completed', 'cancelled')),
        priority VARCHAR(20) DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        started_at TIMESTAMP WITH TIME ZONE,
        completed_at TIMESTAMP WITH TIME ZONE
    )`,

    // Map points table
    `CREATE TABLE IF NOT EXISTS map_points (
        id SERIAL PRIMARY KEY,
        name VARCHAR(200) NOT NULL,
        note TEXT,
        location_lat DOUBLE PRECISION NOT NULL,
        location_lng DOUBLE PRECISION NOT NULL,
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        reviewed_at TIMESTAMP WITH TIME ZONE
    )`,

    // Tracking logs table
    `CREATE TABLE IF NOT EXISTS tracking_logs (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        lat DOUBLE PRECISION NOT NULL,
        lng DOUBLE PRECISION NOT NULL,
        heading DOUBLE PRECISION,
        speed DOUBLE PRECISION,
        battery INTEGER,
        signal_dbm INTEGER,
        ticket_id INTEGER REFERENCES tickets(id) ON DELETE SET NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,

    // Signal readings table (for heatmap)
    `CREATE TABLE IF NOT EXISTS signal_readings (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        ticket_id INTEGER REFERENCES tickets(id) ON DELETE SET NULL,
        lat DOUBLE PRECISION NOT NULL,
        lng DOUBLE PRECISION NOT NULL,
        signal_dbm INTEGER NOT NULL,
        ssid VARCHAR(100),
        timestamp TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,

    // Devices table (with MikroTik integration)
    `CREATE TABLE IF NOT EXISTS devices (
        id SERIAL PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        device_type VARCHAR(30) DEFAULT 'router' CHECK (device_type IN ('router', 'switch', 'access_point', 'antenna', 'other')),
        model VARCHAR(100),
        manufacturer VARCHAR(100),
        serial_number VARCHAR(100),
        mac_address VARCHAR(17),
        ip_address VARCHAR(45),
        location_lat DOUBLE PRECISION,
        location_lng DOUBLE PRECISION,
        coordinate_source VARCHAR(20) DEFAULT 'manual' CHECK (coordinate_source IN ('gps', 'manual', 'mikrotik')),
        gps_accuracy DOUBLE PRECISION,
        installed_at TIMESTAMP WITH TIME ZONE,
        installed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        status VARCHAR(20) DEFAULT 'offline' CHECK (status IN ('online', 'offline')),
        is_mikrotik_linked BOOLEAN DEFAULT false,
        mikrotik_username VARCHAR(50) DEFAULT 'monitor',
        mikrotik_api_port INTEGER DEFAULT 8728,
        mikrotik_password_encrypted TEXT,
        last_ssid VARCHAR(100),
        last_seen TIMESTAMP WITH TIME ZONE,
        notes TEXT,
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,

    // Device status history (MikroTik monitoring)
    `CREATE TABLE IF NOT EXISTS device_status_logs (
        id SERIAL PRIMARY KEY,
        device_id INTEGER REFERENCES devices(id) ON DELETE CASCADE,
        status VARCHAR(20) NOT NULL,
        ssid VARCHAR(100),
        cpu_load INTEGER,
        free_memory_mb INTEGER,
        uptime VARCHAR(50),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,

    // WiFi networks managed/discovered
    `CREATE TABLE IF NOT EXISTS networks (
        id SERIAL PRIMARY KEY,
        ssid VARCHAR(100) NOT NULL,
        band DOUBLE PRECISION DEFAULT 2.4,
        channel INTEGER,
        frequency_mhz INTEGER,
        security_type VARCHAR(20) DEFAULT 'wpa2' CHECK (security_type IN ('open', 'wep', 'wpa', 'wpa2', 'wpa3')),
        location_lat DOUBLE PRECISION,
        location_lng DOUBLE PRECISION,
        status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'planned')),
        notes TEXT,
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,

    // ===== ترقيات مخطط قواعد بيانات قائمة (idempotent — آمنة على الإنتاج) =====
    // بيانات الجهاز الموسعة: الموديل، المصنّع، الرقم التسلسلي، MAC، التركيب، مصدر الإحداثية
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS model VARCHAR(100)`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS manufacturer VARCHAR(100)`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS serial_number VARCHAR(100)`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS mac_address VARCHAR(17)`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS coordinate_source VARCHAR(20) DEFAULT 'manual'`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS gps_accuracy DOUBLE PRECISION`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS installed_at TIMESTAMP WITH TIME ZONE`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS installed_by INTEGER REFERENCES users(id) ON DELETE SET NULL`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS accessories VARCHAR(500)`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS cable_length_m DOUBLE PRECISION`,
    // قيد مصدر الإحداثية يُضاف فقط إن لم يوجد (Postgres لا يدعم IF NOT EXISTS للقيود)
    `DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'devices_coordinate_source_check') THEN
            ALTER TABLE devices ADD CONSTRAINT devices_coordinate_source_check
                CHECK (coordinate_source IN ('gps', 'manual', 'mikrotik'));
        END IF;
    END $$`,
    // فهرس البحث السريع بالاسم/الرقم التسلسلي/MAC/IP
    `CREATE INDEX IF NOT EXISTS devices_name_trgm_idx ON devices (name)`,
    `CREATE INDEX IF NOT EXISTS devices_serial_idx ON devices (serial_number)`,
    `CREATE INDEX IF NOT EXISTS devices_mac_idx ON devices (mac_address)`,

    // ─── الاشتراكات: جوهر إدارة مزوّد خدمة WiFi ───
    // اشتراك عميل على جهاز/نقطة: خطة + سعر شهري + فترة صلاحية + حالة
    `CREATE TABLE IF NOT EXISTS subscriptions (
        id SERIAL PRIMARY KEY,
        customer_name VARCHAR(100) NOT NULL,
        customer_phone VARCHAR(20),
        customer_address VARCHAR(255),
        device_id INTEGER REFERENCES devices(id) ON DELETE SET NULL,
        plan VARCHAR(50) NOT NULL DEFAULT 'basic',
        monthly_price NUMERIC(10,2) NOT NULL DEFAULT 0,
        start_date DATE NOT NULL DEFAULT CURRENT_DATE,
        end_date DATE NOT NULL,
        status VARCHAR(20) DEFAULT 'active' CHECK (status IN ('active','expired','suspended','cancelled')),
        notes VARCHAR(1000),
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS subscriptions_status_idx ON subscriptions (status)`,
    `CREATE INDEX IF NOT EXISTS subscriptions_end_date_idx ON subscriptions (end_date)`,
    `CREATE INDEX IF NOT EXISTS subscriptions_device_idx ON subscriptions (device_id)`,

    // ─── FEATURE: الشبكات/المواقع (Sites) — تجميع البلاغات والأجهزة حسب شبكة العملاء ───
    // كل "شبكة" عند العميل = موقع تشغيل مستقل له راوتراته وبلاغاته؛ الفريق الفني واحد للجميع
    `CREATE TABLE IF NOT EXISTS sites (
        id SERIAL PRIMARY KEY,
        name VARCHAR(120) NOT NULL,
        location VARCHAR(200),
        notes TEXT,
        is_active BOOLEAN DEFAULT true,
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,
    // ─── FEATURE: ربط الشبكة/الموقع بأجهزة MikroTik ───
    // نفس نمط حقول الربط في جدول devices: api (8728) أو ssh (22)، وكلمة المرور مشفّرة.
    // ADD COLUMN IF NOT EXISTS آمن تماماً على المواقع الحالية (2, 3, 12, 13) وأجهزتها.
    `ALTER TABLE sites ADD COLUMN IF NOT EXISTS mikrotik_host VARCHAR(255)`,
    `ALTER TABLE sites ADD COLUMN IF NOT EXISTS mikrotik_port INTEGER DEFAULT 8728`,
    `ALTER TABLE sites ADD COLUMN IF NOT EXISTS mikrotik_username VARCHAR(50)`,
    `ALTER TABLE sites ADD COLUMN IF NOT EXISTS mikrotik_password_encrypted TEXT`,
    `ALTER TABLE sites ADD COLUMN IF NOT EXISTS mikrotik_mode VARCHAR(10) DEFAULT 'api'`,
    `ALTER TABLE sites ADD COLUMN IF NOT EXISTS mikrotik_enabled BOOLEAN DEFAULT false`,
    `ALTER TABLE sites ADD COLUMN IF NOT EXISTS last_sync_at TIMESTAMP WITH TIME ZONE`,
    `ALTER TABLE sites ADD COLUMN IF NOT EXISTS discovery_push_token_hash VARCHAR(128)`,
    `DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sites_mikrotik_mode_check') THEN
            ALTER TABLE sites ADD CONSTRAINT sites_mikrotik_mode_check
                CHECK (mikrotik_mode IN ('api', 'ssh'));
        END IF;
    END $$`,
    // ربط البلاغات والأجهزة بالشبكة (nullable — البيانات القديمة تبقى بلا شبكة وتظهر في "الكل")
    `ALTER TABLE tickets ADD COLUMN IF NOT EXISTS site_id INTEGER REFERENCES sites(id) ON DELETE SET NULL`,
    // ملاحظات إتمام البلاغ في عمود مستقل بدل إلحاقها بنص الوصف الأصلي
    `ALTER TABLE tickets ADD COLUMN IF NOT EXISTS completion_notes TEXT`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS site_id INTEGER REFERENCES sites(id) ON DELETE SET NULL`,
    `CREATE INDEX IF NOT EXISTS tickets_site_idx ON tickets (site_id)`,
    // فهارس لوحة مهام الفنيين والبلاغات: الحالة، الإسناد، آخر تحديث، وأجهزة الصيانة
    `CREATE INDEX IF NOT EXISTS tickets_status_idx ON tickets (status)`,
    `CREATE INDEX IF NOT EXISTS tickets_assigned_to_idx ON tickets (assigned_to)`,
    `CREATE INDEX IF NOT EXISTS tickets_updated_at_idx ON tickets (updated_at)`,
    `CREATE INDEX IF NOT EXISTS devices_site_idx ON devices (site_id)`,
    `CREATE INDEX IF NOT EXISTS devices_site_status_idx ON devices (site_id, status)`,

    // ─── FEATURE: المخازن والجرد (أصناف + كميات بحركات دخول/صرف/تسوية) ───
    // الكمية الحالية لكل صنف في مخزن = مجموع الحركات (in موجب، out سالب، adjust بدل موقّع)
    `CREATE TABLE IF NOT EXISTS warehouses (
        id SERIAL PRIMARY KEY,
        name VARCHAR(150) NOT NULL,
        site_id INTEGER REFERENCES sites(id) ON DELETE SET NULL,
        location_address VARCHAR(255),
        manager_name VARCHAR(120),
        manager_phone VARCHAR(30),
        notes TEXT,
        is_active BOOLEAN NOT NULL DEFAULT true,
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,
    `CREATE TABLE IF NOT EXISTS inventory_items (
        id SERIAL PRIMARY KEY,
        name VARCHAR(150) NOT NULL UNIQUE,
        unit VARCHAR(30) NOT NULL DEFAULT 'قطعة',
        notes TEXT,
        is_active BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,
    `CREATE TABLE IF NOT EXISTS stock_movements (
        id SERIAL PRIMARY KEY,
        warehouse_id INTEGER NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
        item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
        type VARCHAR(10) NOT NULL CHECK (type IN ('in', 'out', 'adjust')),
        quantity NUMERIC(12,3) NOT NULL,
        note VARCHAR(500),
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS stock_movements_wh_item_idx ON stock_movements (warehouse_id, item_id)`,
    // وحدات القياس للأصناف (قطعة/متر/علبة...) — قائمة يديرها المدير وتظهر في اختيار وحدة الصنف
    `CREATE TABLE IF NOT EXISTS inventory_units (
        id SERIAL PRIMARY KEY,
        name VARCHAR(50) NOT NULL UNIQUE,
        sort_order INTEGER NOT NULL DEFAULT 0,
        is_active BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,
    `INSERT INTO inventory_units (name, sort_order)
        SELECT v.name, v.sort_order FROM (VALUES ('قطعة',1),('متر',2),('علبة',3),('رول',4),('كرتون',5),('كيلوغرام',6)) AS v(name, sort_order)
        WHERE NOT EXISTS (SELECT 1 FROM inventory_units u WHERE u.name = v.name)`,
    `ALTER TABLE inventory_items ADD COLUMN IF NOT EXISTS unit_id INTEGER REFERENCES inventory_units(id) ON DELETE SET NULL`,
    `INSERT INTO inventory_units (name, sort_order)
        SELECT DISTINCT TRIM(unit), 100 FROM inventory_items
        WHERE unit IS NOT NULL AND TRIM(unit) <> ''
        ON CONFLICT (name) DO NOTHING`,
    `UPDATE inventory_items i SET unit_id = u.id FROM inventory_units u
        WHERE i.unit_id IS NULL AND LOWER(TRIM(COALESCE(i.unit,''))) = LOWER(u.name)`,
    `UPDATE inventory_items i SET unit = 'قطعة', unit_id = u.id FROM inventory_units u
        WHERE (i.unit IS NULL OR TRIM(i.unit) = '') AND u.name = 'قطعة'`,
    // خدمات جرد متقدمة: حد التنبيه لكل صنف + إلغاء الحركات + ربط التحويلات بين المخازن
    `ALTER TABLE inventory_items ADD COLUMN IF NOT EXISTS min_quantity NUMERIC(12,3) NOT NULL DEFAULT 0`,
    `ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS voided_at TIMESTAMP WITH TIME ZONE`,
    `ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS voided_by INTEGER REFERENCES users(id) ON DELETE SET NULL`,
    `ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS void_reason VARCHAR(500)`,
    `ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS transfer_id UUID`,
    `DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stock_movements_type_check') THEN
            ALTER TABLE stock_movements DROP CONSTRAINT stock_movements_type_check;
        END IF;
        ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_type_check
            CHECK (type IN ('in', 'out', 'adjust', 'damage'));
    END $$`,
    // شجرة التصنيفات: جذور ثابتة (أجهزة/أسلاك/توابع تركيب/معدات) ← فروع يضيفها المدير ← أنواع في inventory_items
    `CREATE TABLE IF NOT EXISTS inventory_categories (
        id SERIAL PRIMARY KEY,
        name VARCHAR(120) NOT NULL,
        parent_id INTEGER REFERENCES inventory_categories(id) ON DELETE CASCADE,
        sort_order INTEGER NOT NULL DEFAULT 0,
        is_active BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,
    `ALTER TABLE inventory_items ADD COLUMN IF NOT EXISTS category_id INTEGER REFERENCES inventory_categories(id) ON DELETE SET NULL`,
    `DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'inventory_items_name_key') THEN
            ALTER TABLE inventory_items DROP CONSTRAINT inventory_items_name_key;
        END IF;
    END $$`,
    `CREATE UNIQUE INDEX IF NOT EXISTS inventory_items_category_name_idx ON inventory_items (category_id, name)`,
    `INSERT INTO inventory_categories (name, parent_id, sort_order)
        SELECT v.name, NULL, v.sort_order FROM (VALUES ('أجهزة',1),('أسلاك',2),('توابع تركيب',3),('معدات',4)) AS v(name, sort_order)
        WHERE NOT EXISTS (SELECT 1 FROM inventory_categories c WHERE c.parent_id IS NULL AND c.name = v.name)`,
    // عهدة الفني: أصناف مسلمة لفني من مخزن (تخصم من كميته بحركة out، وتعود بحركة in عند الإرجاع)
    `CREATE TABLE IF NOT EXISTS technician_custody (
        id SERIAL PRIMARY KEY,
        technician_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        warehouse_id INTEGER NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
        item_id INTEGER NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
        quantity NUMERIC(12,3) NOT NULL CHECK (quantity > 0),
        notes VARCHAR(500),
        issued_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        issued_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        returned_at TIMESTAMP WITH TIME ZONE,
        returned_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS technician_custody_tech_idx ON technician_custody (technician_id, returned_at)`,
    `ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS custody_id INTEGER REFERENCES technician_custody(id) ON DELETE SET NULL`,

    // ─── FEATURE: اكتشاف الأجهزة تلقائياً من MikroTik (Neighbors/ARP/DHCP/WiFi) ───
    // بيانات الاكتشاف: اسم الجهاز على الشبكة، المصدر، الراوتر المكتشِف، الواجهة، قوة الإشارة
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS hostname VARCHAR(100)`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS discovery_source VARCHAR(30)`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS discovered_from VARCHAR(45)`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS interface_name VARCHAR(100)`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS signal_strength VARCHAR(50)`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS is_auto_discovered BOOLEAN DEFAULT false`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS discovery_updated_at TIMESTAMP WITH TIME ZONE`,
    `CREATE INDEX IF NOT EXISTS devices_status_idx ON devices (status)`,
    `CREATE INDEX IF NOT EXISTS devices_last_seen_idx ON devices (last_seen)`,
    `CREATE INDEX IF NOT EXISTS devices_discovery_idx ON devices (discovery_source)`,
    // FEATURE: أول مرة ظهور للجهاز (يُسجَّل مرة واحدة ولا يتغير)
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS first_seen_at TIMESTAMP WITH TIME ZONE`,
    // BUGFIX: يجب إنشاء neighbor_matched_at قبل السطر التالي — على قاعدة جديدة كان الـ UPDATE يفشل بعمود غير موجود
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS neighbor_matched_at TIMESTAMPTZ`,
    `UPDATE devices SET first_seen_at = COALESCE(neighbor_matched_at, created_at, last_seen) WHERE first_seen_at IS NULL`,
    `CREATE INDEX IF NOT EXISTS devices_first_seen_idx ON devices (first_seen_at)`,
    // إعدادات عامة (مفتاح/قيمة) — فترة الجلب التلقائي من MikroTik (الافتراضي 5 ثوانٍ = 5s)
    `CREATE TABLE IF NOT EXISTS app_settings (
        key VARCHAR(100) PRIMARY KEY,
        value TEXT,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,
    // القيد القديم يقبل الفترات الدقائقية فقط — يُزال أولاً قبل كتابة أي قيمة بالثواني
    `ALTER TABLE app_settings DROP CONSTRAINT IF EXISTS app_settings_discovery_interval_check`,
    `INSERT INTO app_settings (key, value) VALUES ('discovery_auto_interval_minutes', '5s')
     ON CONFLICT (key) DO NOTHING`,
    // توحيد القيم القديمة المخزّنة بالأرقام (دقائق) إلى مفاتيح الفترات الجديدة، مع الحفاظ على اختيار المستخدم
    `UPDATE app_settings SET value = CASE value
        WHEN '0' THEN 'off' WHEN '1' THEN '1m' WHEN '3' THEN '3m'
        WHEN '5' THEN '5m' WHEN '10' THEN '10m' WHEN '30' THEN '30m' WHEN '60' THEN '1h'
     END, updated_at = NOW()
     WHERE key = 'discovery_auto_interval_minutes' AND value ~ '^[0-9]+$'`,
    // الافتراضي الحالي 5s — نُحدّث القيم الافتراضية القديمة فقط ونحترم اختيار المستخدم الصريح
    `UPDATE app_settings SET value = '5s', updated_at = NOW()
      WHERE key = 'discovery_auto_interval_minutes' AND value IN ('1m', '10s')`,
    // القيد يُعاد إنشاؤه ليقبل كل الفترات السريعة واليدوية
    `DO $$ BEGIN
        ALTER TABLE app_settings ADD CONSTRAINT app_settings_discovery_interval_check
            CHECK (key <> 'discovery_auto_interval_minutes'
                   OR value IN ('off', '5s', '10s', '15s', '30s', '1m', '3m', '5m', '10m', '30m', '1h'));
     END $$`,
    // سجل عمليات جلب الأجهزة — آخر عملية تُعرض في تبويب الأجهزة
    `CREATE TABLE IF NOT EXISTS discovery_sync_log (
        id SERIAL PRIMARY KEY,
        started_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        finished_at TIMESTAMP WITH TIME ZONE,
        status VARCHAR(20) DEFAULT 'running',
        trigger_type VARCHAR(20) DEFAULT 'manual',
        routers_total INTEGER DEFAULT 0,
        routers_ok INTEGER DEFAULT 0,
        routers_failed INTEGER DEFAULT 0,
        seen_count INTEGER DEFAULT 0,
        new_count INTEGER DEFAULT 0,
        updated_count INTEGER DEFAULT 0,
        offline_count INTEGER DEFAULT 0,
        error TEXT,
        details JSONB
    )`,
    // ─── FEATURE: وضع اتصال MikroTik — 'api' (افتراضي، 8728) أو 'ssh' (22) ───
    // لماذا؟ صاحب النظام لديه RouterOS 6.48.6 ولا يريد تفعيل خدمة api —
    // وضع ssh يقرأ نفس جدول /ip neighbor عبر اتصال SSH مشفّر.
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS mikrotik_mode VARCHAR(10) DEFAULT 'api'`,
    `DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'devices_mikrotik_mode_check') THEN
            ALTER TABLE devices ADD CONSTRAINT devices_mikrotik_mode_check
                CHECK (mikrotik_mode IN ('api', 'ssh'));
        END IF;
    END $$`,
    // دعم روابط الوصول عن بعد والدومينات (MikroTik Cloud DDNS)
    `ALTER TABLE devices ALTER COLUMN ip_address TYPE VARCHAR(255)`,
    // ─── FEATURE: تتبع "طفت اليوم" → الصيانة ───
    // offline_since يبقى محفوظاً بعد العودة للاتصال حتى تأكيد الصيانة،
    // وmaintenance_at يُضبط عند التأكيد ويُفرَّغ معه offline_since.
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS offline_since TIMESTAMPTZ`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS maintenance_at TIMESTAMPTZ`,
    `CREATE INDEX IF NOT EXISTS devices_offline_since_idx ON devices (offline_since)`,
    // فهرس لوحة مهام الفنيين (أجهزة الصيانة) — بعد التأكد من وجود العمود
    `CREATE INDEX IF NOT EXISTS devices_maintenance_at_idx ON devices (maintenance_at) WHERE maintenance_at IS NOT NULL`,
    // ─── FEATURE: تصنيف "جهاز منزلي" (مستثنى من الصيانة الميدانية) ───
    // يبقى الجهاز ظاهراً في قائمة الأجهزة، لكنه يختفي من مرشحي الصيانة.
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS is_home_device BOOLEAN NOT NULL DEFAULT false`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS home_assigned_at TIMESTAMPTZ`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS home_assigned_by INTEGER REFERENCES users(id) ON DELETE SET NULL`,
    `CREATE INDEX IF NOT EXISTS devices_home_idx ON devices (is_home_device)`,
    // ─── FEATURE: تصنيف "جهاز خارجي" ───
    // تصنيف مستقل عن "منزلي": خارجي أو بدون تحديد — أُزيل تصنيف "داخلي".
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS is_external_device BOOLEAN NOT NULL DEFAULT false`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS external_assigned_at TIMESTAMPTZ`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS external_assigned_by INTEGER REFERENCES users(id) ON DELETE SET NULL`,
    `CREATE INDEX IF NOT EXISTS devices_external_idx ON devices (is_external_device)`,
    // ─── FEATURE: فصل حالة الاتصال الحقيقية عن الصيانة ───
    // أي جهاز كان status='maintenance' يعود إلى حالته الحقيقية من آخر ظهور،
    // ويبقى في الصيانة عبر maintenance_at (يُضبط إن لم يكن موجوداً).
    `UPDATE devices
        SET status = CASE WHEN last_seen >= NOW() - INTERVAL '24 hours' THEN 'online' ELSE 'offline' END,
            maintenance_at = COALESCE(maintenance_at, NOW()),
            updated_at = NOW()
      WHERE status = 'maintenance'`,
    `ALTER TABLE devices DROP CONSTRAINT IF EXISTS devices_status_check`,
    `ALTER TABLE devices ADD CONSTRAINT devices_status_check CHECK (status IN ('online', 'offline'))`,
    // ─── FEATURE: زر "تجاهل" لمرشح الصيانة ───
    // offline_ignored_at يخفي أزرار الصيانة حتى انقطاع جديد؛ يُمسح عند كل انقطاع فعلي.
    // لا يغيّر estado الاتصال ولا ينشئ صيانة، ولا يلمس offline_since.
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS offline_ignored_at TIMESTAMPTZ`,
    `CREATE INDEX IF NOT EXISTS devices_offline_ignored_idx ON devices (offline_ignored_at)`,

    // ─── FEATURE: الخرائط والتتبع والإحداثيات ───
    // تفضيل طبقة الخريطة لكل مستخدم — يُحفظ في قاعدة البيانات فينتقل بين الأجهزة والجلسات.
    // القيمة الافتراضية 'street' لا تلمس المستخدمين الحاليين.
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS map_layer VARCHAR(20) NOT NULL DEFAULT 'street'`,
    `DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'users_map_layer_check') THEN
            ALTER TABLE users DROP CONSTRAINT users_map_layer_check;
        END IF;
        ALTER TABLE users ADD CONSTRAINT users_map_layer_check
            CHECK (map_layer IN ('street', 'satellite', 'offline'));
     END $$`,
    // اقتراحات الإحداثيات: تُربط بالجهاز إن وُجد، وتبقى pending حتى اعتماد جهة مخوّلة.
    // تُضاف الأعمدة بـ IF NOT EXISTS فقط — لا حذف ولا تعديل لأي صف موجود (بما فيها المواقع 2/3/12/13).
    `ALTER TABLE map_points ADD COLUMN IF NOT EXISTS device_id INTEGER REFERENCES devices(id) ON DELETE SET NULL`,
    `ALTER TABLE map_points ADD COLUMN IF NOT EXISTS site_id INTEGER REFERENCES sites(id) ON DELETE SET NULL`,
    `CREATE INDEX IF NOT EXISTS map_points_device_idx ON map_points (device_id)`,
    `CREATE INDEX IF NOT EXISTS map_points_status_idx ON map_points (status)`,
    // الإحداثية المعتمدة تُوسم بمصدر جديد يميّزها عن GPS/اليدوي/MikroTik
    `DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'devices_coordinate_source_check') THEN
            ALTER TABLE devices DROP CONSTRAINT devices_coordinate_source_check;
        END IF;
        ALTER TABLE devices ADD CONSTRAINT devices_coordinate_source_check
            CHECK (coordinate_source IN ('gps', 'manual', 'mikrotik', 'suggestion'));
     END $$`,
    // سجل المناطق التي جُمعت بلاطاتها للعمل دون إنترنت (قراءة الحالة وعرضها للمستخدم)
    `CREATE TABLE IF NOT EXISTS map_tile_cache_areas (
        id SERIAL PRIMARY KEY,
        lat DOUBLE PRECISION NOT NULL,
        lng DOUBLE PRECISION NOT NULL,
        radius_m INTEGER NOT NULL DEFAULT 1000,
        layer VARCHAR(20) NOT NULL DEFAULT 'street',
        zoom_min INTEGER NOT NULL DEFAULT 12,
        zoom_max INTEGER NOT NULL DEFAULT 17,
        tile_count INTEGER NOT NULL DEFAULT 0,
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS map_tile_cache_areas_point_idx ON map_tile_cache_areas (lat, lng)`,
    `CREATE INDEX IF NOT EXISTS map_tile_cache_areas_created_idx ON map_tile_cache_areas (created_at DESC)`,

    // FEATURE: مسارات الشبكة — عتبة السقوط + جهاز الارتكاز + تأكيد قبل اعتماد الحالة
    `CREATE TABLE IF NOT EXISTS network_routes (
        id SERIAL PRIMARY KEY,
        site_id INTEGER REFERENCES sites(id) ON DELETE SET NULL,
        name VARCHAR(120) NOT NULL,
        outage_threshold_pct NUMERIC(5,2) NOT NULL DEFAULT 70
            CHECK (outage_threshold_pct > 0 AND outage_threshold_pct <= 100),
        anchor_device_id INTEGER REFERENCES devices(id) ON DELETE SET NULL,
        confirm_cycles INTEGER NOT NULL DEFAULT 2 CHECK (confirm_cycles >= 1),
        confirm_seconds INTEGER NOT NULL DEFAULT 60 CHECK (confirm_seconds >= 0),
        status VARCHAR(20) NOT NULL DEFAULT 'healthy'
            CHECK (status IN ('healthy', 'partial_outage', 'full_outage')),
        pending_status VARCHAR(20),
        pending_since TIMESTAMP WITH TIME ZONE,
        pending_hits INTEGER NOT NULL DEFAULT 0,
        last_checked_at TIMESTAMP WITH TIME ZONE,
        last_status_change_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        notes TEXT,
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,
    // FEATURE: التأكيد الافتراضي بدورتين متتاليتين (يُطبَّق أيضاً على قاعدة موجودة)
    `ALTER TABLE network_routes ALTER COLUMN confirm_cycles SET DEFAULT 2`,
    `CREATE INDEX IF NOT EXISTS network_routes_site_idx ON network_routes (site_id)`,
    `CREATE INDEX IF NOT EXISTS network_routes_status_idx ON network_routes (status)`,
    // FEATURE: إسناد كل جهاز إلى مسار صريح (اختياري) — يسمح بالنقل الجماعي وتصفية "بدون مسار"
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS route_id INTEGER REFERENCES network_routes(id) ON DELETE SET NULL`,
    `CREATE INDEX IF NOT EXISTS devices_route_id_idx ON devices (route_id)`,

    // FEATURE: سجل التنبيهات المرتبطة بالمسارات (يُعرض في الواجهة ويُبثّ فورياً)
    `CREATE TABLE IF NOT EXISTS network_route_alerts (
        id SERIAL PRIMARY KEY,
        route_id INTEGER NOT NULL REFERENCES network_routes(id) ON DELETE CASCADE,
        site_id INTEGER REFERENCES sites(id) ON DELETE SET NULL,
        event_type VARCHAR(30) NOT NULL
            CHECK (event_type IN ('full_outage', 'partial_outage', 'recovered')),
        status VARCHAR(20) NOT NULL,
        offline_count INTEGER NOT NULL DEFAULT 0,
        total_devices INTEGER NOT NULL DEFAULT 0,
        offline_devices JSONB NOT NULL DEFAULT '[]'::jsonb,
        message TEXT NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS network_route_alerts_route_idx ON network_route_alerts (route_id, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS network_route_alerts_created_idx ON network_route_alerts (created_at DESC)`,

    // ─── FEATURE: إشعارات Web Push (تصل للهاتف/المتصفح حتى والتاب مغلق) ───
    `CREATE TABLE IF NOT EXISTS push_subscriptions (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        endpoint TEXT NOT NULL,
        p256dh TEXT NOT NULL,
        auth TEXT NOT NULL,
        device_label VARCHAR(120),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        UNIQUE (user_id, endpoint)
    )`,
    `CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON push_subscriptions (user_id)`,

    // ─── FEATURE: نموذج إضافة مبسّط + مطابقة الأجهزة مع Neighbors ───
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS device_number VARCHAR(100)`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS visible_network_number VARCHAR(100)`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS customer_name VARCHAR(150)`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS customer_phone VARCHAR(30)`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS location_address VARCHAR(500)`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS is_pre_provisioned BOOLEAN NOT NULL DEFAULT false`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS pre_provisioned_at TIMESTAMPTZ`,
    `CREATE INDEX IF NOT EXISTS devices_device_number_idx ON devices (device_number)`,
    `CREATE INDEX IF NOT EXISTS devices_customer_phone_idx ON devices (customer_phone)`,
    `CREATE INDEX IF NOT EXISTS devices_pre_provisioned_idx ON devices (is_pre_provisioned)`,

    // لقطة Neighbors الأخيرة — تُستخدم للمطابقة الفورية عند إضافة جهاز دون اتصال جديد بالراوتر
    `CREATE TABLE IF NOT EXISTS neighbor_observations (
        mac VARCHAR(17) PRIMARY KEY,
        ip_address VARCHAR(255),
        neighbor_identity VARCHAR(100),
        hostname VARCHAR(100),
        interface_name VARCHAR(100),
        discovered_from VARCHAR(255),
        site_id INTEGER REFERENCES sites(id) ON DELETE SET NULL,
        source VARCHAR(30) DEFAULT 'neighbor',
        last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS neighbor_observations_ip_idx ON neighbor_observations (ip_address)`,
    `CREATE INDEX IF NOT EXISTS neighbor_observations_identity_idx ON neighbor_observations (neighbor_identity)`,
    `CREATE INDEX IF NOT EXISTS neighbor_observations_seen_idx ON neighbor_observations (last_seen DESC)`,

    // تصنيف «خارجي» اختياري: الجهاز يُحفظ أيضاً إذا تُرك التصنيف بدون تحديد
    `ALTER TABLE devices ALTER COLUMN is_external_device DROP NOT NULL`,

    // FEATURE: أُزيل تصنيف "داخلي" — ما كان داخلياً يصبح بلا تحديد، ويبقى "خارجي" فقط
    `UPDATE devices SET is_external_device = NULL, external_assigned_at = NULL, external_assigned_by = NULL WHERE is_external_device = false`,
    // لا يُنشأ جهاز جديد كـ "داخلي" بالقيمة الافتراضية
    `ALTER TABLE devices ALTER COLUMN is_external_device DROP DEFAULT`,

    // فتح الخريطة: آخر موقع GPS وآخر إحداثية اختارها كل حساب على حدة (مع مستوى التكبير)
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS map_gps_lat DOUBLE PRECISION`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS map_gps_lng DOUBLE PRECISION`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS map_gps_zoom INTEGER`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS map_gps_at TIMESTAMPTZ`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS map_manual_lat DOUBLE PRECISION`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS map_manual_lng DOUBLE PRECISION`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS map_manual_zoom INTEGER`,
    `ALTER TABLE users ADD COLUMN IF NOT EXISTS map_manual_at TIMESTAMPTZ`,

    // صور الجهاز وهوية العميل (اختيارية) - Data URL مضغوط من الواجهة
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS device_photo_data TEXT`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS customer_id_photo_data TEXT`,

    // FEATURE: موافقة المدير/الدعم على الأجهزة التي يضيفها الفني
    // القيمة الافتراضية approved حتى لا تتأثر الأجهزة القديمة، والفني يُنشئها pending صراحةً
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS approval_status VARCHAR(20) NOT NULL DEFAULT 'approved'`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS approval_requested_at TIMESTAMPTZ`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS approved_by INTEGER`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS rejection_reason TEXT`,
    `UPDATE devices SET approval_status = 'approved' WHERE approval_status IS NULL OR approval_status NOT IN ('pending', 'approved')`,
    `CREATE INDEX IF NOT EXISTS devices_approval_status_idx ON devices (approval_status, created_at DESC)`,

    // سجل إشعارات تشغيلية (لمنع التكرار / dedupe)
    `CREATE TABLE IF NOT EXISTS notification_log (
        id SERIAL PRIMARY KEY,
        dedupe_key VARCHAR(255) UNIQUE NOT NULL,
        event_type VARCHAR(80) NOT NULL,
        entity_type VARCHAR(40),
        entity_id INTEGER,
        payload JSONB,
        created_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS notification_log_event_created_idx ON notification_log (event_type, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS notification_log_entity_idx ON notification_log (entity_type, entity_id)`,

    // FEATURE: سلة مهملات الأجهزة (Soft Delete) — استرجاع/حذف نهائي لاحق
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS deleted_by INTEGER REFERENCES users(id) ON DELETE SET NULL`,
    `CREATE INDEX IF NOT EXISTS devices_deleted_at_idx ON devices (deleted_at)`,

    // FEATURE: تبويب المراجعة / قيد المراجعة (نقل يدوي)
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS in_review BOOLEAN NOT NULL DEFAULT false`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS review_moved_at TIMESTAMPTZ`,
    `CREATE INDEX IF NOT EXISTS devices_in_review_idx ON devices (in_review) WHERE in_review = true`,
    // FEATURE: التسلسل شبكة -> مسار -> فرع
    `CREATE TABLE IF NOT EXISTS network_branches (
        id SERIAL PRIMARY KEY,
        route_id INTEGER NOT NULL REFERENCES network_routes(id) ON DELETE CASCADE,
        name VARCHAR(120) NOT NULL,
        notes TEXT,
        is_active BOOLEAN NOT NULL DEFAULT true,
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        UNIQUE(route_id, name)
    )`,
    `CREATE INDEX IF NOT EXISTS network_branches_route_idx ON network_branches (route_id)`,
    `ALTER TABLE devices ADD COLUMN IF NOT EXISTS branch_id INTEGER REFERENCES network_branches(id) ON DELETE SET NULL`,
    `CREATE INDEX IF NOT EXISTS devices_branch_id_idx ON devices (branch_id)`,

    // FEATURE: سجل التدقيق الكامل — من فعل ماذا ومتى ومن أي IP (للإدارة فقط)
    // user_id/username لقطة وقت الحدث لتبقى بعد حذف المستخدم، ولا يُخزَّن جسم الطلب أبداً (أسرار/صور)
    `CREATE TABLE IF NOT EXISTS audit_logs (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        username VARCHAR(80),
        role VARCHAR(20),
        action VARCHAR(80) NOT NULL,
        entity_type VARCHAR(50),
        entity_id VARCHAR(80),
        method VARCHAR(10) NOT NULL,
        path VARCHAR(300) NOT NULL,
        status_code INTEGER NOT NULL,
        ip VARCHAR(64),
        user_agent VARCHAR(300),
        details JSONB,
        created_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS audit_logs_created_at_idx ON audit_logs (created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS audit_logs_user_id_idx ON audit_logs (user_id)`,
    `CREATE INDEX IF NOT EXISTS audit_logs_action_idx ON audit_logs (action)`,

    // PERFORMANCE: فهارس trigram حقيقية (GIN) لبحث ILIKE — الفهرس القديم devices_name_trgm_idx
    // كان btree عادياً باسم مضلل لا يفيد أي ILIKE. نُسقطه ونعيد إنشاءه GIN بنفس الاسم،
    // ونضيف أعمدة البحث الرئيسية في قائمة الأجهزة. إضافة pg_trgm تتطلب امتياز إنشاء الإضافات.
    `CREATE EXTENSION IF NOT EXISTS pg_trgm`,
    `DROP INDEX IF EXISTS devices_name_trgm_idx`,
    `CREATE INDEX IF NOT EXISTS devices_name_trgm_idx ON devices USING gin (name gin_trgm_ops)`,
    `CREATE INDEX IF NOT EXISTS devices_device_number_trgm_idx ON devices USING gin (device_number gin_trgm_ops)`,
    `CREATE INDEX IF NOT EXISTS devices_customer_name_trgm_idx ON devices USING gin (customer_name gin_trgm_ops)`,
    `CREATE INDEX IF NOT EXISTS devices_serial_number_trgm_idx ON devices USING gin (serial_number gin_trgm_ops)`,
    `CREATE INDEX IF NOT EXISTS devices_mac_address_trgm_idx ON devices USING gin (mac_address gin_trgm_ops)`,

    // FEATURE: التقارير المجدولة — توليد خادمي دوري مع حفظ آخر نتيجة
    `CREATE TABLE IF NOT EXISTS scheduled_reports (
        id SERIAL PRIMARY KEY,
        name VARCHAR(120) NOT NULL,
        sections JSONB NOT NULL DEFAULT '[]'::jsonb,
        site_id INTEGER REFERENCES sites(id) ON DELETE SET NULL,
        interval_hours INTEGER NOT NULL DEFAULT 24 CHECK (interval_hours BETWEEN 1 AND 8760),
        enabled BOOLEAN NOT NULL DEFAULT true,
        last_run_at TIMESTAMPTZ,
        last_status VARCHAR(20),
        last_error TEXT,
        last_result JSONB,
        next_run_at TIMESTAMPTZ,
        created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS scheduled_reports_due_idx ON scheduled_reports (next_run_at) WHERE enabled = true`,

    // FEATURE: قراءات صحة الراوتر (CPU/ذاكرة/حرارة/WAN) — الجدول كان موجوداً بلا كاتب
    `ALTER TABLE device_status_logs ADD COLUMN IF NOT EXISTS total_memory_mb INTEGER`,
    `ALTER TABLE device_status_logs ADD COLUMN IF NOT EXISTS temperature_c DOUBLE PRECISION`,
    `ALTER TABLE device_status_logs ADD COLUMN IF NOT EXISTS wan_status VARCHAR(20)`,
    `ALTER TABLE device_status_logs ADD COLUMN IF NOT EXISTS health_ok BOOLEAN`,
    `ALTER TABLE device_status_logs ADD COLUMN IF NOT EXISTS site_id INTEGER REFERENCES sites(id) ON DELETE SET NULL`,
    `ALTER TABLE device_status_logs ADD COLUMN IF NOT EXISTS router_label VARCHAR(120)`,

    // FEATURE: قياسات أداء الواجهة الحقيقية (Web Vitals) — تُرسل من المتصفح وتُعرض للمشرف
    // metric_id فريد: نفس القياس يُحدَّث بتقرير جديد (نفس id) بدل صف جديد — upsert في الـ controller
    // CLS يُحفظ مضروباً ×1000 (عدد صحيح) كما يرسله الواجهة — العرض يقسمه على 1000
    `CREATE TABLE IF NOT EXISTS web_vitals (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        metric_name VARCHAR(10) NOT NULL CHECK (metric_name IN ('LCP', 'CLS', 'INP', 'FCP', 'TTFB')),
        value DOUBLE PRECISION NOT NULL CHECK (value >= 0),
        metric_id VARCHAR(100) NOT NULL UNIQUE,
        page VARCHAR(255) NOT NULL,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS web_vitals_created_at_idx ON web_vitals (created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS web_vitals_metric_created_idx ON web_vitals (metric_name, created_at DESC)`,
    `CREATE INDEX IF NOT EXISTS web_vitals_page_metric_idx ON web_vitals (page, metric_name)`,

    // FEATURE: سجل أحداث انقطاع/عودة الأجهزة — أساس تقرير «الأجهزة كثيرة الانقطاع»
    // يُملأ من انتقالات المزامنة وفحص الانقطاع الدقيق، وبذرة أولية للمنقطعين حالياً عند offline_since
    `CREATE TABLE IF NOT EXISTS device_disconnect_events (
        id SERIAL PRIMARY KEY,
        device_id INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
        event_type VARCHAR(10) NOT NULL CHECK (event_type IN ('offline', 'online')),
        occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        source VARCHAR(40),
        created_at TIMESTAMPTZ DEFAULT NOW()
    )`,
    `CREATE INDEX IF NOT EXISTS device_disconnect_events_device_time_idx ON device_disconnect_events (device_id, occurred_at DESC)`,
    `CREATE INDEX IF NOT EXISTS device_disconnect_events_time_idx ON device_disconnect_events (occurred_at DESC)`,
    `INSERT INTO device_disconnect_events (device_id, event_type, occurred_at, source)
     SELECT d.id, 'offline', COALESCE(d.offline_since, d.last_seen, NOW()), 'backfill'
     FROM devices d
     WHERE d.status = 'offline' AND d.deleted_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM device_disconnect_events e WHERE e.device_id = d.id)`,
];

// إنشاء إضافة إحصائيات الاستعلامات خارج معاملة الترحيلات عمداً:
// فشلها (صلاحيات/غياب التحميل المسبق) لا يجب أن يُسقط بقية الترحيلات،
// وتُبلَّغ لاحقاً بحالة «غير متاحة» من واجهة صحة القاعدة بدل خطأ 500.
async function ensurePgStatStatements(client) {
    try {
        await client.query('CREATE EXTENSION IF NOT EXISTS pg_stat_statements');
        return true;
    } catch (err) {
        logger.warn('⚠️ pg_stat_statements extension not created (stats will report unavailable):', err.message);
        return false;
    }
}

async function migrate() {
    const client = await pool.connect();
    try {
        await ensurePgStatStatements(client);
        await client.query('BEGIN');
        for (const migration of migrations) {
            await client.query(migration);
            logger.debug('✅ Migration applied');
        }
        await client.query('COMMIT');
        logger.info('🎉 All migrations completed');
        return true;
    } catch (err) {
        await client.query('ROLLBACK');
        logger.error('❌ Migration failed:', err);
        throw err;
    } finally {
        client.release();
    }
}

// تتبع حالة الـ migration الذاتي عند الإقلاع (يُعرض في /health)
const migrationState = { status: 'idle', error: null, at: null };

// قفل استشاري موحّد: إذا انطلقت عدة حاويات معاً فالأولى تنفّذ والبقية تتجاوز
const MIGRATE_LOCK_KEY = 918273645;

/**
 * تشغيل migrations عند إقلاع الـ serverless (idempotent بالكامل).
 * يُفعّل بمتغير البيئة RUN_MIGRATIONS=true — تنفيذ واحد لكل حاوية.
 * حماية من التعليق: pg_try_advisory_lock + lock_timeout — الحاوية التي لا تحصل
 * على القفل تتجاوز فوراً (الـ DDL idempotent والمخطط سيكتمل من الحاوية الأولى).
 */
function runMigrationsOnBoot() {
    if (process.env.RUN_MIGRATIONS !== 'true') {
        migrationState.status = 'disabled';
        return;
    }
    if (migrationState.status === 'running' || migrationState.status === 'done') return;
    migrationState.status = 'running';
    migrationState.at = new Date().toISOString();

    (async () => {
        const client = await pool.connect();
        try {
            // مهلة قفل قصيرة: إن كان قفل المخطط محتجزاً فلا ننتظر أبداً
            await client.query('SET lock_timeout = 5000');
            const lock = await client.query('SELECT pg_try_advisory_lock($1) AS ok', [MIGRATE_LOCK_KEY]);
            if (!lock.rows[0].ok) {
                migrationState.status = 'skipped';
                migrationState.at = new Date().toISOString();
                logger.info('⏭️ Migration skipped — another instance holds the lock');
                return;
            }
            try {
                // مهلة لكل عبارة DDL: فشل سريع أفضل من تعليق الحاوية
                await client.query('SET statement_timeout = 60000');
                // إنقاذ: جلسات DDL عالقة idle-in-transaction (حاوية serverless مجمّدة
                // قبل COMMIT) تحتجز الأقفال إلى الأبد — تُنهى فقط إذا تجاوزت 3 دقائق
                // وكان آخر استعلام فيها DDL مخطط (وليس حركة تطبيق عادية)
                await client.query(`
                    SELECT pg_terminate_backend(pid)
                    FROM pg_stat_activity
                    WHERE state = 'idle in transaction'
                      AND pid <> pg_backend_pid()
                      AND xact_start < now() - interval '3 minutes'
                      AND (query ILIKE 'CREATE TABLE%'
                        OR query ILIKE 'ALTER TABLE%'
                        OR query ILIKE 'CREATE INDEX%'
                        OR query ILIKE 'DO $$%')
                `).catch(() => {});
                await ensurePgStatStatements(client);
                for (const migration of migrations) {
                    await client.query(migration);
                    logger.debug('✅ Migration applied');
                }
                logger.info('🎉 All migrations completed');
                migrationState.status = 'done';
                migrationState.at = new Date().toISOString();
            } finally {
                await client.query('SELECT pg_advisory_unlock($1)', [MIGRATE_LOCK_KEY]).catch(() => {});
            }
        } catch (err) {
            migrationState.status = 'failed';
            migrationState.error = err.message;
            logger.error('❌ Boot migration failed:', err.message);
        } finally {
            client.release();
        }
    })();
}

if (require.main === module) {
    migrate().then(() => process.exit(0)).catch(() => process.exit(1));
}

module.exports = { migrate, migrationState, runMigrationsOnBoot, ensurePgStatStatements };
