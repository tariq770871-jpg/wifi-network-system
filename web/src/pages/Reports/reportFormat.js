// طبقة عرض التقارير — ترجمة وتنسيق وترتيب أعمدة (لا منطق بيانات)
// تُستعمل في المنشئ (عرض الشاشة + CSV + الطباعة) والتقارير المجدولة
export const SECTION_OPTIONS = [
  { key: 'devices', label: 'الأجهزة' },
  { key: 'tickets', label: 'البلاغات' },
  { key: 'sites', label: 'الشبكات/المواقع' },
  { key: 'routes', label: 'المسارات' },
  { key: 'branches', label: 'الفروع' },
  { key: 'users', label: 'المستخدمون' },
  { key: 'map_points', label: 'نقاط الخريطة' },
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
  users: { full_name: 'الاسم', username: 'المستخدم', role: 'الصلاحية', is_active: 'نشط', created_at: 'تاريخ الإنشاء' },
  map_points: { name: 'الاسم', status: 'الحالة', site_name: 'الشبكة', created_at: 'التاريخ' },
}

// أعمدة العرض بالترتيب المقصود لكل قسم (تُستكمل بباقي الأعمدة الموجودة في الصفوف)
const PREFERRED_COLUMNS = {
  devices: ['name', 'status', 'ip_address', 'mac_address', 'customer_name', 'customer_phone', 'site_name', 'route_name', 'branch_name', 'last_seen', 'created_at'],
  tickets: ['title', 'status', 'priority', 'customer_name', 'customer_phone', 'technician_name', 'site_name', 'created_at'],
  sites: ['name', 'devices_count', 'is_active', 'created_at'],
  routes: ['name', 'status', 'site_name', 'devices_count', 'branches_count', 'outage_threshold_pct'],
  branches: ['name', 'route_name', 'site_name', 'devices_count', 'is_active'],
  users: ['full_name', 'username', 'role', 'is_active', 'created_at'],
  map_points: ['name', 'status', 'site_name', 'created_at'],
}

export const SUMMARY_LABELS = {
  total: 'الإجمالي', online: 'متصل', offline: 'غير متصل', in_review: 'قيد المراجعة', home: 'منزلي',
  pending: 'قيد الانتظار', assigned: 'مُسندة', in_progress: 'قيد التنفيذ', completed: 'مكتملة', cancelled: 'ملغية',
  approved: 'معتمدة',
}

const STATUS_LABELS = {
  devices: { online: 'متصل', offline: 'غير متصل' },
  tickets: { pending: 'قيد الانتظار', assigned: 'مُسندة', in_progress: 'قيد التنفيذ', completed: 'مكتملة', cancelled: 'ملغية' },
  map_points: { pending: 'قيد الانتظار', approved: 'معتمدة', rejected: 'مرفوضة' },
  routes: { healthy: 'سليم', partial_outage: 'انقطاع جزئي', full_outage: 'انقطاع كامل' },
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
  if (key === 'status') return STATUS_LABELS[section]?.[value] ?? String(value)
  if (key === 'role') return STATUS_LABELS.users?.[value] ?? String(value)
  if (key === 'priority') return PRIORITY_LABELS[value] ?? String(value)
  if (key === 'approval_status') return APPROVAL_LABELS[value] ?? String(value)
  if (/_at$/.test(key) || key === 'date') {
    const d = new Date(value)
    if (!Number.isNaN(d.getTime())) return d.toLocaleString('ar-EG')
  }
  if (typeof value === 'number') return value.toLocaleString('en-US')
  return String(value)
}

export function formatCount(v) {
  const n = Number(v)
  return Number.isFinite(n) ? n.toLocaleString('en-US') : String(v ?? '—')
}
