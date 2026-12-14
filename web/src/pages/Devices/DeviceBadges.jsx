import { formatDate } from '../../utils/formatDate'

const TYPE_LABELS = {
  router: 'راوتر', switch: 'سويتش', access_point: 'نقطة وصول', antenna: 'هوائي', other: 'أخرى',
}
const STATUS_LABELS = { online: 'متصل', offline: 'غير متصل', maintenance: 'صيانة' }
// أُزيل تصنيف «داخلي»: خارجي فقط، وكل ما عداه «بدون تحديد»
const externalLabel = (v) => (v === true ? 'خارجي' : 'بدون تحديد')
const externalCls = (v) => (v === true
  ? 'bg-orange-50 text-orange-700 ring-1 ring-orange-600/20 dark:bg-orange-500/10 dark:text-orange-400'
  : 'bg-gray-50 text-gray-600 ring-1 ring-gray-300/50 dark:bg-gray-500/10 dark:text-gray-300')
const SOURCE_BADGES = {
  gps: { label: 'GPS', cls: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/20' },
  manual: { label: 'يدوي', cls: 'bg-blue-50 text-blue-700 ring-1 ring-blue-600/20 dark:bg-blue-500/10 dark:text-blue-400 dark:ring-blue-500/20' },
  mikrotik: { label: 'MikroTik', cls: 'bg-purple-50 text-purple-700 ring-1 ring-purple-600/20 dark:bg-purple-500/10 dark:text-purple-400 dark:ring-purple-500/20' },
}

// FEATURE: شارة «جديد» تظهر من أول ظهور للجهاز وتبقى 7 أيام (تحسبها قاعدة البيانات)
function NewBadge({ until, compact = false }) {
  const title = until
    ? `ظهر الجهاز أول مرة — تبقى شارة «جديد» حتى ${formatDate(until)}`
    : 'ظهر الجهاز أول مرة — شارة «جديد» لمدة 7 أيام'
  return (
    <span
      title={title}
      className={`px-2 py-0.5 rounded-full font-bold bg-blue-600 text-white ring-1 ring-blue-700/20 shadow-sm shadow-blue-500/20 ${compact ? 'text-[9px]' : 'text-[10px]'}`}
    >
      جديد
    </span>
  )
}

// FEATURE: شارة جهاز أضافه فني وبانتظار موافقة المدير/الدعم
function PendingBadge({ compact = false, name, by }) {
  return (
    <span
      title={by ? `أضافه ${by} — بانتظار موافقة المدير أو الدعم` : 'بانتظار موافقة المدير أو الدعم'}
      className={`px-2 py-0.5 rounded-full font-bold bg-violet-50 text-violet-700 ring-1 ring-violet-600/20 dark:bg-violet-500/10 dark:text-violet-300 dark:ring-violet-500/20 ${compact ? 'text-[9px]' : 'text-[10px]'}`}
    >
      بانتظار الموافقة{name ? ` · ${name}` : ''}
    </span>
  )
}

// FEATURE: خيارات عرض الأجهزة في تبويب الأجهزة — حسب حالة الاكتشاف من MikroTik
// ('' = كل الأجهزة) | الشغالة | المنقطعة خلال 24 ساعة | المنقطعة أكثر | طفت اليوم | قيد الصيانة | منزلي
const DEVICE_FILTER_OPTIONS = [
  { value: '', label: 'كل الأجهزة' },
  { value: 'active', label: 'الأجهزة الشغالة' },
  { value: 'offline_24h', label: 'المنقطعة خلال 24 ساعة' },
  { value: 'offline_gt_24h', label: 'المنقطعة أكثر من 24 ساعة' },
  { value: 'offline_today', label: 'طفت اليوم' },
  { value: 'maintenance_today', label: 'قيد الصيانة' },
  { value: 'home_devices', label: 'الأجهزة المنزلية' },
  { value: 'external_devices', label: 'الأجهزة الخارجية' },
  { value: 'installed_this_month', label: 'المركبة هذا الشهر' },
  { value: 'pending_approval', label: 'بانتظار الموافقة' },
]
// FEATURE: مصدر اكتشاف الجهاز من الميكروتك — يظهر كشارة على بطاقة الجهاز
// المصدر الوحيد: Neighbors (لا الأكتيف ولا قوة الإشارة ولا ARP/DHCP بطلب صاحب النظام)
const DISCOVERY_BADGES = {
  neighbor: { label: 'Neighbors', cls: 'bg-purple-50 text-purple-700 ring-1 ring-purple-600/20 dark:bg-purple-500/10 dark:text-purple-400 dark:ring-purple-500/20' },
}

// FEATURE: فترات جلب MikroTik — الافتراضية من الخادم (5s)، وهذه نسخة احتياطية للعرض
const INTERVAL_FALLBACK = [
  { value: 'off', label: 'متوقف (يدوي فقط)' },
  { value: '5s', label: 'كل 5 ثوانٍ' },
  { value: '10s', label: 'كل 10 ثوانٍ' },
  { value: '15s', label: 'كل 15 ثانية' },
  { value: '30s', label: 'كل 30 ثانية' },
  { value: '1m', label: 'كل دقيقة' },
  { value: '3m', label: 'كل 3 دقائق' },
  { value: '5m', label: 'كل 5 دقائق' },
  { value: '10m', label: 'كل 10 دقائق' },
  { value: '30m', label: 'كل نصف ساعة' },
  { value: '1h', label: 'كل ساعة' },
]

// FEATURE: حقول الترتيب المتاحة في عرض القائمة/البطاقات (تُرسل للخادم لتطبيقها قبل الترقيم)
const SORT_FIELD_LABELS = {
  name: 'اسم الجهاز',
  ip: 'عنوان IP (رقمي)',
  mac: 'عنوان MAC',
  status: 'الحالة',
  last_seen: 'آخر ظهور',
  route: 'المسار',
}
const SORT_OPTIONS = [
  { value: '', label: 'الترتيب الافتراضي (الأحدث)' },
  ...Object.entries(SORT_FIELD_LABELS).map(([value, label]) => ({ value, label })),
]

// FEATURE: فتح واجهة الجهاز في المتصفح (للإدارة/الدعم فقط) — لا يظهر للفني

// السطر الفرعي تحت اسم الجهاز في القوائم/البطاقات: عميل المنزلي، ثم تركيب الخارجي، وإلا النوع/الموديل
function DeviceSubline({ d }) {
  if (d.is_home_device) {
    const customer = [d.customer_name, d.customer_phone].filter(Boolean).join(' • ')
    if (customer) {
      return <div className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 truncate" title="بيانات العميل (جهاز منزلي)">{customer}</div>
    }
  }
  if (d.is_external_device === true) {
    const inst = [
      d.installed_at ? `رُكّب ${formatDate(d.installed_at)}` : null,
      d.installed_by_name || null,
    ].filter(Boolean).join(' • ')
    if (inst) {
      return <div className="text-[10px] font-semibold text-orange-600 dark:text-orange-400 truncate" title="بيانات التركيب (جهاز خارجي)">{inst}</div>
    }
  }
  return <div className="text-[10px] text-gray-400 dark:text-gray-500">{TYPE_LABELS[d.device_type]}{d.model ? ` · ${d.model}` : ''}</div>
}

export { TYPE_LABELS, STATUS_LABELS, externalLabel, externalCls, SOURCE_BADGES, DISCOVERY_BADGES, DEVICE_FILTER_OPTIONS, INTERVAL_FALLBACK, SORT_FIELD_LABELS, SORT_OPTIONS, NewBadge, PendingBadge, DeviceSubline }
