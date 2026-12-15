// طبقة عرض التقارير — ترجمة وتنسيق وترتيب أعمدة (لا منطق بيانات)
// تُستعمل في المنشئ (عرض الشاشة + CSV + الطباعة) والتقارير المجدولة
import { formatDateTime } from '../../utils/formatDate'

export const SECTION_OPTIONS = [
  { key: 'devices', label: 'الأجهزة' },
  { key: 'tickets', label: 'البلاغات' },
  { key: 'disconnects', label: 'الأجهزة كثيرة الانقطاع' },
  { key: 'network_snapshot', label: 'تقرير الشبكات اللحظي' },
  { key: 'sites', label: 'الشبكات/المواقع' },
  { key: 'routes', label: 'المسارات' },
  { key: 'branches', label: 'الفروع' },
  { key: 'warehouses', label: 'المخازن (الرصيد الحالي)' },
  { key: 'stock_movements', label: 'حركات المخزون' },
  { key: 'users', label: 'المستخدمون' },
  { key: 'map_points', label: 'نقاط الخريطة' },
  { key: 'audit_logs', label: 'سجل التدقيق' },
  { key: 'discovery', label: 'سجل المزامنة' },
  { key: 'tracking', label: 'تتبع الفنيين (ملخص)' },
  { key: 'signal', label: 'قياسات الإشارة' },
]

const COLUMN_LABELS = {
  devices: {
    name: 'الاسم', device_number: 'رقم الجهاز', visible_network_number: 'الرقم المرئي', status: 'الحالة',
    ip_address: 'IP', mac_address: 'MAC', customer_name: 'العميل', customer_phone: 'الهاتف',
    site_name: 'الشبكة', route_name: 'المسار', branch_name: 'الفرع', model: 'الموديل', device_type: 'النوع',
    serial_number: 'السيريال', is_home_device: 'منزلي', in_review: 'قيد المراجعة', approval_status: 'الموافقة',
    last_seen: 'آخر ظهور', installed_at: 'تاريخ التركيب', created_at: 'تاريخ الإنشاء', hostname: 'اسم المضيف',
  },
  tickets: {
    title: 'العنوان', status: 'الحالة', priority: 'الأولوية', customer_name: 'العميل', customer_phone: 'الهاتف',
    technician_name: 'الفني', site_name: 'الشبكة', created_at: 'التاريخ',
  },
  sites: { name: 'الاسم', devices_count: 'الأجهزة', is_active: 'نشط', created_at: 'تاريخ الإنشاء' },
  routes: {
    name: 'الاسم', status: 'الحالة', site_name: 'الشبكة', outage_threshold_pct: 'عتبة السقوط %',
    devices_count: 'الأجهزة', branches_count: 'الفروع', created_at: 'تاريخ الإنشاء',
  },
  branches: {
    name: 'الفرع', route_name: 'المسار', site_name: 'الشبكة', devices_count: 'الأجهزة', is_active: 'نشط', created_at: 'تاريخ الإنشاء',
  },
  warehouses: {
    name: 'المخزن', site_name: 'الشبكة', location_address: 'العنوان', manager_name: 'المسؤول', manager_phone: 'الهاتف',
    is_active: 'نشط', items_count: 'الأصناف المخزنة', total_quantity: 'إجمالي الكمية', low_items_count: 'تحت الحد', notes: 'ملاحظات', created_at: 'تاريخ الإنشاء',
  },
  stock_movements: {
    created_at: 'الوقت', warehouse_name: 'المخزن', site_name: 'الشبكة', item_name: 'الصنف / الموديل', category_path: 'التصنيف',
    unit: 'الوحدة', type: 'نوع الحركة', quantity: 'الكمية', note: 'ملاحظة', created_by_name: 'المنفّذ', voided_at: 'أُلغيت في',
  },
  users: { full_name: 'الاسم', username: 'المستخدم', role: 'الصلاحية', is_active: 'نشط', created_at: 'تاريخ الإنشاء' },
  map_points: { name: 'الاسم', status: 'الحالة', site_name: 'الشبكة', created_at: 'التاريخ' },
  disconnects: {
    name: 'الاسم', status: 'الحالة الآن', offline_count: 'عدد الانقطاعات', offline_duration: 'إجمالي الانقطاع',
    longest_offline: 'أطول انقطاع', current_offline_since: 'منقطع منذ', last_seen: 'آخر ظهور', first_seen_at: 'أول ظهور',
    ip_address: 'IP', mac_address: 'MAC', site_name: 'الشبكة', route_name: 'المسار', branch_name: 'الفرع',
  },
  audit_logs: {
    created_at: 'الوقت', username: 'المستخدم', role: 'الصلاحية', action: 'الإجراء', entity_type: 'الكيان',
    entity_id: 'رقم الكيان', method: 'الطريقة', path: 'المسار', status_code: 'رمز الحالة', ip: 'IP',
  },
  discovery: {
    started_at: 'البدء', finished_at: 'الانتهاء', trigger_type: 'المصدر', status: 'الحالة',
    routers_total: 'الروترات', routers_ok: 'الناجحة', routers_failed: 'الفاشلة',
    seen_count: 'المرئي', new_count: 'الجديد', updated_count: 'المحدّث', offline_count: 'المنقطع', error: 'الخطأ',
  },
  tracking: {
    full_name: 'الفني', username: 'المستخدم', points_count: 'النقاط', last_at: 'آخر نقطة',
    last_battery: 'البطارية %', last_signal_dbm: 'الإشارة dBm',
  },
  signal: {
    ssid: 'SSID', readings_count: 'القراءات', avg_dbm: 'متوسط dBm', weakest_dbm: 'أضعف dBm',
    strongest_dbm: 'أقوى dBm', last_at: 'آخر قياس',
  },
  network_snapshot: {
    site_name: 'الشبكة', router_status: 'حالة اتصال الراوتر', router_host: 'رابط الراوتر', last_sync_at: 'آخر مزامنة',
    routes_total: 'المسارات', route_health_pct: 'صحة المسارات %', routes_healthy: 'مسارات سليمة',
    routes_partial: 'انقطاع جزئي', routes_outage: 'انقطاع كامل', branches_count: 'الفروع',
    devices_total: 'أجهزة مسجلة', devices_online: 'متصل الآن', devices_offline: 'منقطع الآن',
    duplicates: 'مكررة', in_review_count: 'قيد المراجعة', pending_count: 'بانتظار الموافقة', with_location: 'بها موقع',
  },
}

// أعمدة العرض بالترتيب المقصود لكل قسم (تُستكمل بباقي الأعمدة الموجودة في الصفوف)
const PREFERRED_COLUMNS = {
  devices: ['name', 'status', 'ip_address', 'mac_address', 'customer_name', 'customer_phone', 'site_name', 'route_name', 'branch_name', 'last_seen', 'created_at'],
  tickets: ['title', 'status', 'priority', 'customer_name', 'customer_phone', 'technician_name', 'site_name', 'created_at'],
  sites: ['name', 'devices_count', 'is_active', 'created_at'],
  routes: ['name', 'status', 'site_name', 'devices_count', 'branches_count', 'outage_threshold_pct'],
  branches: ['name', 'route_name', 'site_name', 'devices_count', 'is_active'],
  warehouses: ['name', 'site_name', 'manager_name', 'items_count', 'total_quantity', 'low_items_count', 'is_active', 'location_address'],
  stock_movements: ['created_at', 'warehouse_name', 'item_name', 'category_path', 'type', 'quantity', 'unit', 'note', 'created_by_name', 'voided_at'],
  users: ['full_name', 'username', 'role', 'is_active', 'created_at'],
  map_points: ['name', 'status', 'site_name', 'created_at'],
  disconnects: ['name', 'status', 'offline_count', 'offline_duration', 'longest_offline', 'current_offline_since', 'last_seen', 'first_seen_at', 'ip_address', 'site_name', 'route_name', 'branch_name'],
  audit_logs: ['created_at', 'username', 'action', 'entity_type', 'entity_id', 'status_code', 'method', 'path', 'ip'],
  discovery: ['started_at', 'status', 'trigger_type', 'routers_ok', 'routers_failed', 'seen_count', 'new_count', 'offline_count', 'finished_at', 'error'],
  tracking: ['full_name', 'username', 'points_count', 'last_at', 'last_battery', 'last_signal_dbm'],
  signal: ['ssid', 'avg_dbm', 'weakest_dbm', 'strongest_dbm', 'readings_count', 'last_at'],
  network_snapshot: ['site_name', 'router_status', 'routes_total', 'route_health_pct', 'branches_count', 'devices_total', 'devices_online', 'devices_offline', 'duplicates', 'in_review_count', 'pending_count', 'last_sync_at'],
}

export const SUMMARY_LABELS = {
  total: 'الإجمالي', online: 'متصل', offline: 'غير متصل', in_review: 'قيد المراجعة', home: 'منزلي',
  pending: 'قيد الانتظار', assigned: 'مُسندة', in_progress: 'قيد التنفيذ', completed: 'مكتملة', cancelled: 'ملغية',
  approved: 'معتمدة',
  affected_devices: 'أجهزة متأثرة', total_offline_events: 'إجمالي الانقطاعات', currently_offline: 'منقطع حالياً',
  total_offline_minutes: 'دقائق الانقطاع الكلية',
  total_runs: 'عمليات مزامنة', success_runs: 'ناجحة', failed_runs: 'فاشلة', seen_total: 'إجمالي المرئي',
  new_total: 'إجمالي الجديد', offline_total: 'إجمالي المنقطع', success: 'ناجحة', failed: 'فاشلة',
  total_points: 'إجمالي النقاط', active_techs: 'فنيون نشطون',
  total_readings: 'إجمالي القراءات', networks: 'شبكات', weakest_dbm: 'أضعف إشارة dBm',
  sites_count: 'الشبكات', routes_total: 'المسارات', healthy_routes: 'مسارات سليمة', branches_total: 'الفروع',
  devices_total: 'أجهزة مسجلة', devices_online: 'متصل الآن', devices_offline: 'منقطع الآن',
  duplicates_total: 'مكررة', in_review_total: 'قيد المراجعة', pending_total: 'بانتظار الموافقة',
  warehouses_total: 'المخازن', active_warehouses: 'نشطة', stock_items_total: 'أصناف بالمخزون', low_stock_items: 'تحت الحد الأدنى', total_quantity: 'إجمالي الكميات',
  movements_total: 'الحركات', in_total: 'إجمالي الدخول', out_total: 'إجمالي الصرف والإتلاف', adjust_net: 'صافي التسويات', voided_count: 'حركات ملغاة',
}

const STATUS_LABELS = {
  devices: { online: 'متصل', offline: 'غير متصل' },
  tickets: { pending: 'قيد الانتظار', assigned: 'مُسندة', in_progress: 'قيد التنفيذ', completed: 'مكتملة', cancelled: 'ملغية' },
  map_points: { pending: 'قيد الانتظار', approved: 'معتمدة', rejected: 'مرفوضة' },
  routes: { healthy: 'سليم', partial_outage: 'انقطاع جزئي', full_outage: 'انقطاع كامل' },
  discovery: { running: 'جارية', success: 'ناجحة', failed: 'فاشلة', partial: 'جزئية' },
  disconnects: { online: 'متصل', offline: 'غير متصل' },
  users: { admin: 'مدير', support: 'دعم فني', technician: 'فني' },
}

const PRIORITY_LABELS = { urgent: 'عاجل', high: 'عالٍ', medium: 'متوسط', low: 'منخفض' }
const APPROVAL_LABELS = { pending: 'بانتظار الموافقة', approved: 'معتمد', rejected: 'مرفوض' }

export const STATUS_TEXT = {
  online: 'متصل', offline: 'غير متصل', pending: 'قيد الانتظار', assigned: 'مُسندة',
  in_progress: 'قيد التنفيذ', completed: 'مكتملة', cancelled: 'ملغية',
  healthy: 'سليم', partial_outage: 'انقطاع جزئي', full_outage: 'انقطاع كامل',
  approved: 'معتمدة', rejected: 'مرفوضة',
}

export function columnLabel(section, key) {
  return COLUMN_LABELS[section]?.[key] || key.replace(/_/g, ' ')
}

export function sectionColumns(section, rows, maxCols = 8) {
  if (!rows || !rows.length) return []
  const present = Object.keys(rows[0])
  const preferred = PREFERRED_COLUMNS[section] || []
  const ordered = [...preferred.filter((c) => present.includes(c)), ...present.filter((c) => !preferred.includes(c))]
  return ordered.slice(0, maxCols)
}

export function formatCell(section, key, value) {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'boolean') return value ? 'نعم' : 'لا'
  if (key === 'type' && section === 'stock_movements') {
    return ({ in: 'دخول', out: 'صرف', damage: 'إتلاف', adjust: 'تسوية' })[value] || String(value)
  }
  if (key === 'status') return STATUS_LABELS[section]?.[value] ?? String(value)
  if (key === 'role') return STATUS_LABELS.users?.[value] ?? String(value)
  if (key === 'priority') return PRIORITY_LABELS[value] ?? String(value)
  if (key === 'approval_status') return APPROVAL_LABELS[value] ?? String(value)
  if (key === 'trigger_type') return value === 'auto' ? 'تلقائي' : value === 'manual' ? 'يدوي' : String(value)
  if (/(_at|since)$/.test(key) || key === 'date') {
    const d = new Date(value)
    if (!Number.isNaN(d.getTime())) return formatDateTime(d)
  }
  if (typeof value === 'number') return value.toLocaleString('en-US')
  return String(value)
}

export function formatCount(v) {
  const n = Number(v)
  return Number.isFinite(n) ? n.toLocaleString('en-US') : String(v ?? '—')
}
