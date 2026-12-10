import { useState, useMemo, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useLocation, useNavigate } from 'react-router-dom'
import { devicesApi } from '../../services/devices.service'
import { networkRoutesApi } from '../../services/network-routes.service'
import { sitesApi } from '../../services/sites.service'
import { useAuthStore } from '../../hooks/useAuth'
import { useSiteStore } from '../../hooks/useSiteStore'
import DeviceFormModal from './DeviceFormModal'
import PingPanel from './PingPanel'
import ConfirmDialog from '../../components/ConfirmDialog'
import StatusBadge, { toneForStatus } from '../../components/StatusBadge'
import { TableSkeleton } from '../../components/Skeleton'
import toast from 'react-hot-toast'
import {
  Router, Plus, Search, Loader2, MapPin, Wifi, WifiOff, Wrench, Radio,
  Pencil, Trash2, ChevronDown, Inbox, Satellite, ClipboardList, Download, RefreshCw, ExternalLink,
  LayoutGrid, List, Home, CheckCircle2, Ban, GitBranch, Bell, Hash, UserRound, CalendarCheck, FileText,
  Activity,
} from 'lucide-react'
import { downloadCSV } from '../../utils/csv'
import { downloadDevicesPDF, downloadDevicePDF } from '../../utils/pdf'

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
    ? `ظهر الجهاز أول مرة — تبقى شارة «جديد» حتى ${new Date(until).toLocaleDateString('ar-EG')}`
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
const canOpenInBrowser = (d, roleAllowed) => roleAllowed && !!String(d?.ip_address || '').trim()
function openDeviceInBrowser(d) {
  const ip = String(d?.ip_address || '').trim()
  if (!ip) return
  const url = /^https?:\/\//i.test(ip) ? ip : `http://${ip}`
  window.open(url, '_blank', 'noopener,noreferrer')
}

// FEATURE: تبديل عرض الأجهزة (بطاقات/قوائم) — حالة محلية جديدة باتباع نمط الملف النشط
const VIEW_MODE_KEY = 'devices_view_mode'
function getInitialViewMode() {
  return localStorage.getItem(VIEW_MODE_KEY) === 'list' ? 'list' : 'cards'
}

/** رأس عمود قابل للفرز: النقر الأول تصاعدي ▲ ثم تنازلي ▼ مع تمييز العمود النشط */
function SortableHeader({ field, label, sort, onSort }) {
  const active = sort.by === field
  return (
    <th
      className="px-3 py-2.5 font-semibold"
      aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
    >
      <button
        type="button"
        onClick={() => onSort(field)}
        title={`ترتيب حسب ${label}`}
        className={`inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
          active ? 'text-primary dark:text-blue-400' : 'hover:text-gray-700 dark:hover:text-gray-200'
        }`}
      >
        <span>{label}</span>
        <span className="inline-flex flex-col text-[8px] leading-[7px]" aria-hidden="true">
          <span className={active && sort.dir === 'asc' ? 'text-primary dark:text-blue-400 font-bold' : 'text-gray-400 dark:text-gray-500'}>▲</span>
          <span className={active && sort.dir === 'desc' ? 'text-primary dark:text-blue-400 font-bold' : 'text-gray-400 dark:text-gray-500'}>▼</span>
        </span>
      </button>
    </th>
  )
}

/** إجراءات الجهاز مشتركة بين البطاقات والقوائم */
function DeviceActions({ d, isAdmin, canReview, onEdit, onDelete, onConfirm, onIgnore, onSetHome, onResume, onApprove, onReject, onPing, approvePending, rejectPending, ignorePending, homePending, resumePending, inTable = false }) {
  const btnCls = 'flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition-colors'
  return (
    <div
      className={`flex items-center gap-1.5 flex-wrap ${inTable ? '' : 'mt-3 pt-3 border-t border-gray-100 dark:border-gray-700/50'}`}
      onClick={(e) => e.stopPropagation()}
    >
      {canOpenInBrowser(d, isAdmin || canReview) && (
        <button
          onClick={() => openDeviceInBrowser(d)}
          className={`${btnCls} text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-900/20`}
          title="فتح واجهة الجهاز في المتصفح (للإدارة/الدعم فقط)"
        >
          <ExternalLink size={12} /> فتح في المتصفح
        </button>
      )}
      {canReview && (
        <button
          onClick={() => onPing && onPing(d)}
          className={`${btnCls} text-purple-600 dark:text-purple-400 hover:bg-purple-50 dark:hover:bg-purple-900/20`}
          title="نبض هذا الجهاز من الراوتر (Winbox-like) — Admin/Support"
        >
          <Activity size={12} /> نبض / Ping
        </button>
      )}
      {canReview && d.approval_status === 'pending' && (
        <>
          <button
            onClick={() => onApprove(d)}
            disabled={approvePending}
            className={`${btnCls} text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 disabled:opacity-60`}
            title="الموافقة تجعل الجهاز نشطاً وتسمح بمطابقته مع MikroTik Neighbors"
          >
            <CheckCircle2 size={12} /> موافقة
          </button>
          <button
            onClick={() => onReject(d)}
            disabled={rejectPending}
            className={`${btnCls} text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 disabled:opacity-60`}
            title="الرفض يحذف الجهاز المعلّق نهائياً"
          >
            <Ban size={12} /> رفض
          </button>
        </>
      )}
      {isAdmin && d.approval_status !== 'pending' && (
        <>
          {d.maintenance_candidate && (
            <>
              <button
                onClick={() => onConfirm(d)}
                className={`${btnCls} text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-500/10`}
                title="جهاز غير متصل أو انقطع اليوم — أكّد تحويله إلى الصيانة"
              >
                <Wrench size={12} /> تأكيد الصيانة
              </button>
              <button
                onClick={() => onSetHome(d, true)}
                disabled={homePending}
                className={`${btnCls} text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 disabled:opacity-60`}
                title="تصنيف الجهاز كمنزلي — مستثنى من الصيانة الميدانية ويختفي من قائمة المرشحين"
              >
                <Home size={12} /> تعيين منزلي
              </button>
              <button
                onClick={() => onIgnore(d)}
                disabled={ignorePending}
                className={`${btnCls} text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-60`}
                title="تجاهل طلب الصيانة لهذا الانقطاع — تختفي الأزرار ويعودان عند انقطاع جديد، بدون تغيير حالة الاتصال"
              >
                <Ban size={12} /> تجاهل
              </button>
            </>
          )}
          {d.maintenance_at && (
            <button
              onClick={() => onResume(d)}
              disabled={resumePending}
              className={`${btnCls} text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-500/10 disabled:opacity-60`}
              title="ينهي الصيانة ويجعل الجهاز متصلاً — أي انقطاع لاحق يعيد طلب تأكيد الصيانة أو التعيين المنزلي"
            >
              <CheckCircle2 size={12} /> تحويل إلى نشط
            </button>
          )}
          {d.is_home_device && !d.maintenance_candidate && (
            <button
              onClick={() => onSetHome(d, false)}
              disabled={homePending}
              className={`${btnCls} text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-60`}
              title="إلغاء تصنيف الجهاز المنزلي وإعادته لدورة الصيانة"
            >
              <Home size={12} /> إلغاء المنزلي
            </button>
          )}
          <button
            onClick={() => onEdit(d)}
            className={`${btnCls} text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700`}
          >
            <Pencil size={12} /> تعديل
          </button>
        </>
      )}
      {isAdmin && d.approval_status !== 'pending' && (
        <button
          onClick={() => onDelete(d)}
          className={`${btnCls} text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 mr-auto`}
        >
          <Trash2 size={12} /> حذف
        </button>
      )}
    </div>
  )
}

export default function DevicesPage() {
  const { user } = useAuthStore()
  const { selectedSiteId } = useSiteStore()
  const isAdmin = user?.role === 'admin'
  const canReview = isAdmin || user?.role === 'support'
  const queryClient = useQueryClient()
  const location = useLocation()
  const navigate = useNavigate()

  // مزامنة التبويبات: الوصول من popup الخريطة يفتح تفاصيل الجهاز مباشرة
  // FEATURE: فتح تفاصيل الجهاز مباشرة من إشعار Push (/devices?device=<id>)
  const focusDeviceId = location.state?.focusDeviceId
    ?? new URLSearchParams(location.search).get('device')
    ?? null

  // زر «إضافة جهاز» على الخريطة يفتح النموذج هنا مباشرة
  useEffect(() => {
    if (location.state?.openAddDevice) {
      setFormTarget('new')
      navigate(location.pathname, { replace: true, state: {} })
    }
  }, [location.state?.openAddDevice, location.pathname, navigate])

  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [sourceFilter, setSourceFilter] = useState('')
  // FEATURE: فلتر عرض الأجهزة — كل الأجهزة / الشغالة / المنقطعة خلال 24 ساعة / المنقطعة أكثر / طفت اليوم / قيد الصيانة
  const [deviceFilter, setDeviceFilter] = useState('')
  // FEATURE: فلتر المسار + تحديد متعدد للنقل الجماعي
  const [routeFilter, setRouteFilter] = useState('')
  const [branchFilter, setBranchFilter] = useState('')
  const [selectedIds, setSelectedIds] = useState([])
  const [bulkOpen, setBulkOpen] = useState(false)
  const [bulkRouteId, setBulkRouteId] = useState('')
  // FEATURE: ترتيب تفاعلي — first click = asc، second click = desc، مع إبقاء الترتيب مزامناً مع البحث/الفلاتر
  const [sort, setSort] = useState({ by: '', dir: 'asc' })
  const [viewMode, setViewMode] = useState(getInitialViewMode)
  // تحت md: بطاقات دائماً بدل الجدول (قراءة مريحة بالهاتف) مهما كان وضع سطح المكتب المحفوظ
  const [isMobile, setIsMobile] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 767px)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)')
    const onChange = (e) => setIsMobile(e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  const [formTarget, setFormTarget] = useState(null)   // null | 'new' | device
  // FEATURE: تبويب الأجهاز / نبض-Ping — التبويب "نبض / Ping" يعرض لوحة النبض
  const [activeTab, setActiveTab] = useState('devices')
  const [detailsDevice, setDetailsDevice] = useState(null)
  const [detailsLoading, setDetailsLoading] = useState(false)
  const [confirmDialog, setConfirmDialog] = useState(null)
  // تصدير PDF (شامل/مجموعة/فردي)
  const [pdfMenuOpen, setPdfMenuOpen] = useState(false)
  const [exportAllPdfPending, setExportAllPdfPending] = useState(false)

  // P0: جلب تفاصيل الجهاز كاملة عند الفتح (الصور غير موجودة في القائمة لتقليل حجم الاستجابة)
  const openEditForm = async (d) => {
    if (!d?.id) { setFormTarget(d); return; }
    try {
      const res = await devicesApi.get(d.id);
      setFormTarget(res?.data || d);
    } catch {
      setFormTarget(d);
      toast.error('تعذر تحميل بيانات الجهاز كاملة للتعديل');
    }
  };

  const openDeviceDetails = async (d) => {
    if (!d?.id) return;
    setDetailsLoading(true);
    try {
      const res = await devicesApi.get(d.id);
      setDetailsDevice(res?.data || d);
    } catch {
      setDetailsDevice(d);
      toast.error('تعذر تحميل تفاصيل الجهاز كاملة');
    } finally {
      setDetailsLoading(false);
    }
  };
  // FEATURE: نبض جهاز موجود من الراوتر (Winbox-like) — Admin/Support
  // يعتمد الحل التلقائي للراوتر (جهاز من discovery) أو يطلب اختياراً عند التعذر
    const [pingingId, setPingingId] = useState(null)
  const handlePingDevice = async (d) => {
    if (!d?.id) return
    if (pingingId) return
    setPingingId(d.id)
    const t = toast.loading(`جارٍ نبض ${d.name || d.ip_address || d.id} (~60 ثانية)...`)
    try {
      const res = await devicesApi.pingDevice(d.id, { count: 60 })
      const r = res && res.data ? res.data : null
      if (r && (r.reachable || r.ok)) {
        toast.success(`${d.name || d.ip_address}: يستجيب ✅ فقدان ${r.packet_loss_pct ?? 0}% | avg ${r.avg_ms ?? '-'}ms`, { id: t, duration: 7000 })
      } else {
        toast.error(`${d.name || d.ip_address}: لا يستجيب ❌ فقدان ${r?.packet_loss_pct ?? 100}%`, { id: t, duration: 7000 })
      }
    } catch (err) {
      const data = err && err.response ? err.response.data : null
      if (data && data.needs_router_selection) {
        toast.error(data.error || 'تعذر تحديد الراوتر تلقائياً — استخدم تبويب نبض/ Ping لاختيار الراوتر', { id: t, duration: 7000 })
      } else {
        toast.error((data && data.error) || 'فشل تنفيذ النبض', { id: t })
      }
    } finally {
      setPingingId(null)
    }
  }

  // تحديد/إجراءات جماعية
  const [selectMenuOpen, setSelectMenuOpen] = useState(false)
  const [bulkMenuOpen, setBulkMenuOpen] = useState(false)
  const [bulkSiteOpen, setBulkSiteOpen] = useState(false)
  const [bulkSiteId, setBulkSiteId] = useState('')

  // FEATURE: البحث العام في الهيدر يفتح صفحة الأجهزة والكلمة جاهزة داخل حقل البحث
  useEffect(() => {
    const params = new URLSearchParams(location.search)
    const fromUrl = params.get('search')
    if (fromUrl != null) setSearch(fromUrl)
    // FEATURE: رابط الداشبورد "المركبة هذا الشهر" يفتح التبويب مباشرة
    const filterFromUrl = params.get('device_filter')
    const allowedDeviceFilters = new Set(['active','offline_24h','offline_gt_24h','offline_today','maintenance_today','home_devices','external_devices','installed_this_month','pending_approval','duplicates'])
    if (filterFromUrl && allowedDeviceFilters.has(filterFromUrl)) setDeviceFilter(filterFromUrl)
    // FEATURE: الضغط على مسار في صفحة المسارات يفتح أجهزته مع فلتر المسار جاهزاً
    const routeId = params.get('route_id')
    if (routeId === 'none' || /^\d+$/.test(routeId || '')) setRouteFilter(routeId)
  }, [location.search])

  const filters = useMemo(() => ({
    ...(search.trim() ? { search: search.trim() } : {}),
    ...(statusFilter ? { status: statusFilter } : {}),
    ...(typeFilter ? { device_type: typeFilter } : {}),
    ...(sourceFilter ? { coordinate_source: sourceFilter } : {}),
    // FEATURE: فلتر عرض الأجهزة (الشغالة / المنقطعة / طفت اليوم / قيد الصيانة)
    ...(deviceFilter ? { device_filter: deviceFilter } : {}),
    // FEATURE: فلترة الأجهزة حسب الشبكة المختارة من المبدّل.
    // عند اختيار مسار محدد يُعرض كل أجهزته (المسار نفسه تابع لشبكة واحدة)،
    // حتى لو كان مبدّل الشبكة العام على شبكة أخرى — هذا يمنع اختفاء أجهزة المسار.
    ...(selectedSiteId !== 'all' && !(routeFilter && routeFilter !== 'none') ? { site_id: Number(selectedSiteId) } : {}),
    // FEATURE: فلتر المسار — 'none' للأجهزة غير المُصنّفة
    ...(routeFilter ? { route_id: routeFilter } : {}),
    ...(branchFilter ? { branch_id: branchFilter } : {}),
    // FEATURE: الترتيب يُطبَّق على الخادم قبل LIMIT/OFFSET — لا يقتصر على الصفحة الحالية
    ...(sort.by ? { sort_by: sort.by, sort_dir: sort.dir } : {}),
    // FEATURE: عرض كل الأجهزة المطابقة للفلتر بلا تقطيع صفحات
    all: true,
  }), [search, statusFilter, typeFilter, sourceFilter, deviceFilter, routeFilter, branchFilter, sort.by, sort.dir, selectedSiteId])

  const handleSort = (field) => {
    setSort((prev) => prev.by === field
      ? { by: field, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
      : { by: field, dir: 'asc' })
  }
  const toggleSortDir = () => setSort((prev) => ({ ...prev, dir: prev.dir === 'asc' ? 'desc' : 'asc' }))

  const { data, isLoading } = useQuery({
    queryKey: ['devices', filters],
    queryFn: () => devicesApi.list(filters),
    placeholderData: (prev) => prev,
  })

  const devices = Array.isArray(data?.data?.items) ? data.data.items : []

  // refresh-open-details: عند بقاء نافذة التفاصيل مفتوحة، حدّث التفاصيل من API (عنصر واحد فقط)
  useEffect(() => {
    if (!detailsDevice?.id) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await devicesApi.get(detailsDevice.id);
        if (!cancelled && res?.data) setDetailsDevice((prev) => (prev?.id === detailsDevice.id ? { ...prev, ...res.data } : prev));
      } catch { /* ignore */ }
    })();
    return () => { cancelled = true; };
  }, [detailsDevice?.id, data?.data?.pagination?.total]);
  const pagination = data?.data?.pagination

  // FEATURE: مسارات الشبكة المختارة — تُحدَّث تلقائياً عند تغيير الشبكة، وتُستخدم للفلترة والملخص والنقل الجماعي
  // الشبكات (للنقل الجماعي إلى شبكة)
  const { data: sitesData } = useQuery({
    queryKey: ['sites', 'all'],
    queryFn: () => sitesApi.getAll({ page: 1, limit: 200 }),
    staleTime: 60000,
    refetchOnWindowFocus: false,
  })
  const sites = Array.isArray(sitesData?.data?.items) ? sitesData.data.items : (Array.isArray(sitesData?.data) ? sitesData.data : [])

  const { data: routesData } = useQuery({
    queryKey: ['network-routes', selectedSiteId !== 'all' ? Number(selectedSiteId) : 'all'],
    queryFn: () => networkRoutesApi.getAll(selectedSiteId !== 'all' ? { site_id: Number(selectedSiteId) } : {}),
  })

  const { data: branchesData } = useQuery({
    queryKey: ['branches-for-devices', selectedSiteId, routeFilter],
    queryFn: () => networkRoutesApi.listBranches(routeFilter && routeFilter !== 'none' ? { route_id: routeFilter } : (selectedSiteId !== 'all' ? { site_id: selectedSiteId } : {})).then((r) => r.data),
  })
  const branches = Array.isArray(branchesData) ? branchesData : (branchesData?.data || [])
  const allRoutes = Array.isArray(routesData?.data) ? routesData.data : []
  // حماية إضافية: حتى لو تجاهل الخادم فلتر الشبكة لا تظهر مسارات شبكات أخرى
  const routes = useMemo(() => (selectedSiteId === 'all'
    ? allRoutes
    : allRoutes.filter((r) => Number(r.site_id) === Number(selectedSiteId))), [allRoutes, selectedSiteId])
  // المسار القادم من الرابط قد يتبع شبكة أخرى غير المبدّل الحالي — نجلبه ليظهر في القائمة والفلتر
  const pickedRouteId = routeFilter && routeFilter !== 'none' ? routeFilter : null
  const { data: pickedRouteData } = useQuery({
    queryKey: ['network-route', pickedRouteId],
    queryFn: () => networkRoutesApi.getById(pickedRouteId),
    enabled: pickedRouteId != null && !routes.some((r) => String(r.id) === pickedRouteId),
  })
  const visibleRoutes = useMemo(() => {
    const picked = pickedRouteData?.data
    if (!picked || routes.some((r) => String(r.id) === String(picked.id))) return routes
    return [...routes, picked]
  }, [routes, pickedRouteData])

  // تغيير الشبكة يُعيد ضبط فلتر المسار والنقل الجماعي حتى لا يبقى مسار من شبكة سابقة
  // (المرة الأولى تُتخطى حتى لا يُمحَح فلتر المسار القادم من رابط صفحة المسارات)
  const firstSiteEffect = useRef(true)
  useEffect(() => {
    if (firstSiteEffect.current) {
      firstSiteEffect.current = false
      return
    }
    setRouteFilter('')
    setBranchFilter('')
    setSelectedIds([])
    setBulkRouteId('')
  }, [selectedSiteId])

  // إن نُقل المسار المختار إلى شبكة أخرى أو حُذف، يعود الفلتر إلى «الكل»
  useEffect(() => {
    if (routesData && routeFilter && routeFilter !== 'none'
        && !visibleRoutes.some((r) => String(r.id) === routeFilter) && !pickedRouteId) {
      setRouteFilter('')
      setBranchFilter('')
    }
  }, [routesData, visibleRoutes, routeFilter, pickedRouteId])

  // عدّاد الأجهزة غير المُصنّفة لملخص المسارات — ملتزم بالشبكة المختارة أيضاً
  const { data: unassignedData } = useQuery({
    queryKey: ['devices', 'route-none-count', selectedSiteId],
    queryFn: () => devicesApi.list({
      route_id: 'none',
      all: true,
      ...(selectedSiteId !== 'all' ? { site_id: Number(selectedSiteId) } : {}),
    }),
    staleTime: 30000,
  })
  const unassignedCount = unassignedData?.data?.pagination?.total ?? 0

  // FEATURE: عدّاد التركيب هذا الشهر — COUNT خفيف ويلتزم بالشبكة المختارة في المبدّل العام
  const { data: monthlyInstallsData } = useQuery({
    queryKey: ['devices', 'monthly-installs-count', selectedSiteId],
    queryFn: () => devicesApi.monthlyInstallsCount(selectedSiteId !== 'all' ? Number(selectedSiteId) : null),
    staleTime: 60000,
  })
  const monthlyInstallsCount = monthlyInstallsData?.data?.count ?? 0

  // FEATURE: عدّاد خفيف للموافقات — يظهر تنبيه للمدير/الدعم دون جلب حمولة إضافية
  const { data: pendingCountData } = useQuery({
    queryKey: ['devices', 'pending-approval-count'],
    queryFn: devicesApi.pendingApprovalCount,
    enabled: canReview,
    // RATE LIMIT: 30s بدل 10s — يقلل استهلاك حد الطلبات دون تأخير ملحوظ للموافقات
    refetchInterval: canReview ? 30000 : false,
    refetchIntervalInBackground: false,
    staleTime: 5000,
  })
  const pendingApprovalCount = pendingCountData?.data?.count ?? 0

  // جلب جهاز محدد عند القدوم من خريطة النظام (فتح التفاصيل تلقائياً)
  const { data: focusData } = useQuery({
    queryKey: ['device', focusDeviceId],
    queryFn: () => devicesApi.get(focusDeviceId),
    enabled: focusDeviceId != null,
  })
  useEffect(() => {
    if (focusDeviceId != null && focusData?.data) {
      setDetailsDevice(focusData.data)
      // مسح الحالة حتى لا يعاد الفتح عند كل عودة للصفحة
      navigate('/devices', { replace: true, state: {} })
    }
  }, [focusDeviceId, focusData, navigate])

  // إبطال موحّد: أي تغيير على جهاز ينعكس على كل التبويبات (القائمة + الخريطة + الداشبورد)
  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['devices'] })
    queryClient.invalidateQueries({ queryKey: ['devices-map'] })
    queryClient.invalidateQueries({ queryKey: ['map-points'] })
    queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    queryClient.invalidateQueries({ queryKey: ['network-routes'] })
  }

  // FEATURE: النقل الجماعي للأجهزة المحددة إلى مسار (أو إزالة الإسناد)
  // نقل جماعي إلى مسار
  const bulkMutation = useMutation({
    mutationFn: () => devicesApi.bulkRoute(selectedIds, bulkRouteId || null),
    onSuccess: (resp) => {
      invalidateAll()
      toast.success(resp?.data?.message || `تم نقل ${resp?.data?.updated ?? selectedIds.length} جهاز`)
      setSelectedIds([])
      setBulkOpen(false)
      setBulkRouteId('')
    },
    onError: (err) => toast.error(err.response?.data?.error || 'فشل نقل الأجهزة إلى المسار'),
  })

  // نقل جماعي إلى شبكة
  const bulkSiteMutation = useMutation({
    mutationFn: () => devicesApi.bulkSite(selectedIds, bulkSiteId || null),
    onSuccess: (resp) => {
      invalidateAll()
      toast.success(resp?.data?.message || `تم نقل ${resp?.data?.updated ?? selectedIds.length} جهاز`)
      setSelectedIds([])
      setBulkSiteOpen(false)
      setBulkSiteId('')
    },
    onError: (err) => toast.error(err.response?.data?.error || 'فشل نقل الأجهزة إلى الشبكة'),
  })

  // FEATURE: تعيين تصنيف "منزلي" جماعي — مستثنى من الصيانة الميدانية (admin فقط)
  const bulkSetHomeMutation = useMutation({
    mutationFn: () => devicesApi.bulkHome(selectedIds, true),
    onSuccess: (resp) => {
      invalidateAll()
      toast.success(resp?.data?.message || `تم تعيين ${resp?.data?.updated ?? selectedIds.length} جهاز كمنزلي`)
      setSelectedIds([])
      setBulkMenuOpen(false)
    },
    onError: (err) => toast.error(err.response?.data?.error || 'فشل تعيين الأجهاز كمنزلي'),
  })

  // FEATURE: تعيين تصنيف "خارجي" جماعي — admin فقط
  const bulkSetExternalMutation = useMutation({
    mutationFn: () => devicesApi.bulkExternal(selectedIds, true),
    onSuccess: (resp) => {
      invalidateAll()
      toast.success(resp?.data?.message || `تم تعيين ${resp?.data?.updated ?? selectedIds.length} جهاز كخارجي`)
      setSelectedIds([])
      setBulkMenuOpen(false)
    },
    onError: (err) => toast.error(err.response?.data?.error || 'فشل تعيين الأجهاز كخارجي'),
  })

  // FEATURE: حذف جماعي للأجهزة المحددة (admin فقط)
  const bulkAssignBranchMutation = useMutation({
    mutationFn: (branchId) => devicesApi.bulkBranch(selectedIds, branchId),
    onSuccess: (resp) => {
      qc.invalidateQueries({ queryKey: ['devices'] })
      toast.success(resp?.data?.message || 'تم تحديث الفرع للأجهزة المحددة')
      setSelectedIds([])
      setBulkMenuOpen(false)
    },
    onError: (err) => toast.error(err.response?.data?.error || 'فشل تعيين الفرع')
  })

  const bulkSetReviewMutation = useMutation({
    mutationFn: (inReview) => Promise.all(selectedIds.map((id) => devicesApi.setReview(id, inReview))),
    onSuccess: (_r, inReview) => {
      qc.invalidateQueries({ queryKey: ['devices'] })
      qc.invalidateQueries({ queryKey: ['devices-review'] })
      toast.success(inReview ? `تم نقل ${selectedIds.length} جهاز/أجهزة إلى المراجعة` : `تم إخراج ${selectedIds.length} جهاز/أجهزة من المراجعة`)
      setSelectedIds([])
      setBulkMenuOpen(false)
    },
    onError: (err) => toast.error(err.response?.data?.error || 'فشل تحديث المراجعة'),
  })

  const bulkDeleteMutation = useMutation({
    mutationFn: () => devicesApi.bulkDelete(selectedIds),
    onSuccess: () => {
      invalidateAll()
      toast.success(`تم حذف ${selectedIds.length} جهازاً`)
      setSelectedIds([])
    },
    onError: (err) => toast.error(err.response?.data?.error || 'فشل الحذف الجماعي'),
  })

  // FEATURE: دمج جهازين (source يدمج بياناته في target) — admin فقط
  const bulkMergeMutation = useMutation({
    mutationFn: () => devicesApi.bulkMerge(selectedIds.slice(0, 2)),
    onSuccess: (resp) => {
      invalidateAll()
      toast.success(resp?.data?.message || 'تم دمج الأجهاز بنجاح')
      setSelectedIds([])
      setBulkMenuOpen(false)
    },
    onError: (err) => toast.error(err.response?.data?.error || 'فشل الدمج'),
  })

  const toggleSelected = (id) => setSelectedIds((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id])
  const allSelected = devices.length > 0 && devices.every((d) => selectedIds.includes(d.id))
  const someSelected = selectedIds.length > 0 && !allSelected
  const selectAllCurrent = () => setSelectedIds(devices.map((d) => d.id))
  const clearSelection = () => setSelectedIds([])
  const invertSelection = () => {
    const selected = new Set(selectedIds)
    setSelectedIds(devices.filter((d) => !selected.has(d.id)).map((d) => d.id))
  }

  // إغلاق القوائم المنسدلة عند الضغط خارجها
  useEffect(() => {
    if (!pdfMenuOpen && !selectMenuOpen && !bulkMenuOpen) return undefined
    const close = () => { setPdfMenuOpen(false); setSelectMenuOpen(false); setBulkMenuOpen(false) }
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [pdfMenuOpen, selectMenuOpen, bulkMenuOpen])

  const requestDelete = (d) => setConfirmDialog({
    title: 'نقل الجهاز إلى سلة المهملات؟',
    message: `سيتم نقل الجهاز "${d.name || d.ip_address || d.id}" إلى سلة المهملات (يمكن استرجاعه لاحقاً).`,
    details: ['لن يظهر الجهاز في القوائم/الخريطة بعد النقل.', 'يمكن للأدمن استرجاعه أو حذفه نهائياً من تبويب سلة المهملات.'],
    confirmLabel: 'نقل إلى السلة',
    variant: 'danger',
    run: () => deleteMutation.mutate(d.id),
  })

  const deleteMutation = useMutation({
    mutationFn: (id) => devicesApi.delete(id),
    onSuccess: () => {
      invalidateAll()
      toast.success('تم نقل الجهاز إلى سلة المهملات')
      setDetailsDevice(null)
    },
    onError: (err) => toast.error(err.response?.data?.error || 'تعذر نقل الجهاز إلى سلة المهملات'),
  })

  const changeViewMode = (mode) => {
    setViewMode(mode)
    localStorage.setItem(VIEW_MODE_KEY, mode)
  }

  // FEATURE: تأكيد الصيانة لمرشح "طفت اليوم" عاد للاتصال أو ما زال غير متصل (admin فقط)
  const confirmMutation = useMutation({
    mutationFn: (id) => devicesApi.confirmMaintenance(id),
    onSuccess: (resp) => {
      invalidateAll()
      toast.success('تم تأكيد الصيانة')
      if (detailsDevice?.id === resp?.data?.id) setDetailsDevice(resp.data)
    },
    onError: (err) => toast.error(err.response?.data?.error || 'تعذر تأكيد الصيانة'),
  })

  const handleConfirm = (d) => setConfirmDialog({
    title: 'تحويل الجهاز إلى الصيانة؟',
    message: `الجهاز «${d.name}» مرشح للصيانة. سيُحوَّل إلى حالة صيانة ويختفي من عدّاد غير المتصلين.`,
    details: ['يمكن إعادته إلى «نشط» لاحقاً من زر تحويل إلى نشط.'],
    confirmLabel: 'تأكيد الصيانة',
    tone: 'warning',
    run: () => confirmMutation.mutate(d.id),
  })

  // FEATURE: تجاهل مرشح الصيانة — يخفي الأزرار دون لمس حالة الاتصال، ويعود عند انقطاع جديد
  const ignoreMutation = useMutation({
    mutationFn: (id) => devicesApi.ignoreMaintenance(id),
    onSuccess: (resp) => {
      invalidateAll()
      toast.success('تم تجاهل طلب الصيانة — تعود الأزرار عند انقطاع جديد')
      if (detailsDevice?.id === resp?.data?.id) setDetailsDevice(resp.data)
    },
    onError: (err) => toast.error(err.response?.data?.error || 'تعذر تجاهل طلب الصيانة'),
  })

  const handleIgnore = (d) => ignoreMutation.mutate(d.id)

  // FEATURE: تعيين/إلغاء تصنيف "جهاز منزلي" — يخرج الجهاز من مرشحي الصيانة ويبقى في قائمة الأجهزة
  const homeMutation = useMutation({
    mutationFn: ({ id, isHome }) => devicesApi.setHome(id, isHome),
    onSuccess: (resp, vars) => {
      invalidateAll()
      toast.success(vars.isHome ? 'تم تعيين الجهاز كمنزلي — مستثنى من الصيانة الميدانية' : 'تم إلغاء تصنيف الجهاز المنزلي')
      if (detailsDevice?.id === vars.id) {
        setDetailsDevice({ ...detailsDevice, ...(resp?.data || {}) })
      }
    },
    onError: (err) => toast.error(err.response?.data?.error || 'تعذر تحديث تصنيف الجهاز'),
  })

  const handleSetHome = (d, isHome) => {
    if (isHome) {
      homeMutation.mutate({ id: d.id, isHome })
      return
    }
    setConfirmDialog({
      title: 'إلغاء التصنيف المنزلي؟',
      message: `سيعود الجهاز «${d.name}» إلى دورة الصيانة الميدانية.`,
      confirmLabel: 'إلغاء التصنيف',
      tone: 'warning',
      run: () => homeMutation.mutate({ id: d.id, isHome }),
    })
  }

  // FEATURE: تعيين/إزالة تصنيف "خارجي" فقط — شارة واضحة على البطاقة والتفاصيل
  const externalMutation = useMutation({
    mutationFn: ({ id, isExternal }) => devicesApi.setExternal(id, isExternal),
    onSuccess: (resp, vars) => {
      invalidateAll()
      toast.success(vars.isExternal ? 'تم تعيين الجهاز كخارجي' : 'تمت إزالة تصنيف الجهاز الخارجي')
      if (detailsDevice?.id === vars.id) {
        setDetailsDevice({ ...detailsDevice, ...(resp?.data || {}) })
      }
    },
    onError: (err) => toast.error(err.response?.data?.error || 'تعذر تحديث تصنيف الجهاز'),
  })
  const handleSetExternal = (d, isExternal) => externalMutation.mutate({ id: d.id, isExternal })

  // FEATURE: إتمام الصيانة — إعادة الجهاز إلى "نشط" وإزالته من فلتر الصيانة
  const resumeMutation = useMutation({
    mutationFn: (id) => devicesApi.resumeMaintenance(id),
    onSuccess: (resp) => {
      invalidateAll()
      toast.success('تم إتمام الصيانة — الجهاز نشط الآن')
      if (detailsDevice?.id === resp?.data?.id) setDetailsDevice(resp.data)
    },
    onError: (err) => toast.error(err.response?.data?.error || 'تعذر تحويل الجهاز إلى نشط'),
  })

  const handleResume = (d) => setConfirmDialog({
    title: 'تحويل الجهاز إلى نشط؟',
    message: `سيُنهى وضع الصيانة للجهاز «${d.name}» ويصبح متصلاً في القائمة.`,
    details: ['أي انقطاع لاحق يعيد طلب تأكيد الصيانة أو التصنيف المنزلي.'],
    confirmLabel: 'تحويل إلى نشط',
    tone: 'primary',
    run: () => resumeMutation.mutate(d.id),
  })

  // FEATURE: موافقة المدير/الدعم على جهاز أضافه فني — تسمح بمطابقته مع MikroTik لاحقاً
  const approveMutation = useMutation({
    mutationFn: (id) => devicesApi.approve(id),
    onSuccess: (resp) => {
      invalidateAll()
      queryClient.invalidateQueries({ queryKey: ['devices', 'pending-approval-count'] })
      toast.success('تمت الموافقة على الجهاز — سيُفعّل عند ظهوره في MikroTik Neighbors')
      if (detailsDevice?.id === resp?.data?.id) setDetailsDevice(resp.data)
      setDeviceFilter((prev) => (prev === 'pending_approval' ? '' : prev))
    },
    onError: (err) => toast.error(err.response?.data?.error || 'تعذرت الموافقة على الجهاز'),
  })

  const rejectMutation = useMutation({
    mutationFn: (id) => devicesApi.reject(id),
    onSuccess: () => {
      invalidateAll()
      queryClient.invalidateQueries({ queryKey: ['devices', 'pending-approval-count'] })
      toast.success('تم رفض الجهاز وحذفه')
      setDetailsDevice(null)
    },
    onError: (err) => toast.error(err.response?.data?.error || 'تعذر رفض الجهاز'),
  })

  const handleApprove = (d) => setConfirmDialog({
    title: 'الموافقة على الجهاز؟',
    message: `سيصبح الجهاز «${d.name}» مقبولاً وسيُفعّل تلقائياً عند ظهوره في MikroTik Neighbors.`,
    details: ['الجهاز الذي أضافه الفني يبقى ظاهراً بشارة انتظار حتى هذه الموافقة.'],
    confirmLabel: 'موافقة',
    tone: 'primary',
    run: () => approveMutation.mutate(d.id),
  })

  const handleReject = (d) => setConfirmDialog({
    title: 'رفض الجهاز وحذفه؟',
    message: `سيُحذف الجهاز «${d.name}» الذي أضافه الفني نهائياً.`,
    details: ['يختفي الجهاز من القائمة والخريطة، ولا يمكن التراجع بعد الرفض.'],
    confirmLabel: 'رفض وحذف',
    tone: 'danger',
    run: () => rejectMutation.mutate(d.id),
  })

  // FEATURE: حالة جلب الأجهزة من MikroTik (آخر مزامنة + الفاصل التلقائي)
  const { data: discData } = useQuery({
    queryKey: ['discovery-status'],
    queryFn: devicesApi.discoveryStatus,
    // RATE LIMIT: 20s بدل 5s — كان 5s يستهلك 180 طلباً/15د من حد 200
    refetchInterval: 20000,
    refetchIntervalInBackground: false,
  })
  const disc = discData?.data

  // FEATURE: زر "جلب أجهزة MikroTik" — يسحب الأجهزة الظاهرة في Neighbors فقط فوراً
  const syncMutation = useMutation({
    mutationFn: devicesApi.discoverySync,
    onSuccess: (resp) => {
      const s = resp?.data || {}
      invalidateAll()
      queryClient.invalidateQueries({ queryKey: ['discovery-status'] })
      toast.success(
        `تم جلب ${s.seen_count ?? 0} جهاز — جديد: ${s.new_count ?? 0} · تحديث: ${s.updated_count ?? 0} · انقطع: ${s.offline_count ?? 0}`,
        { duration: 6000 }
      )
      if (Array.isArray(s.errors) && s.errors.length > 0) {
        toast.error(`ملاحظات: ${s.errors.slice(0, 2).join(' — ')}`, { duration: 6000 })
      }
    },
    onError: (err) => toast.error(err.response?.data?.error || 'تعذر جلب الأجهزة من MikroTik', { duration: 6000 }),
  })

  // FEATURE: تغيير فترة الجلب التلقائي فوراً — تُحفظ في قاعدة البيانات وتُطبَّق بعد إعادة التشغيل
  const settingsMutation = useMutation({
    mutationFn: (value) => devicesApi.discoverySettings(value),
    onSuccess: (resp) => {
      queryClient.invalidateQueries({ queryKey: ['discovery-status'] })
      toast.success(resp?.message || 'تم تحديث فترة الجلب التلقائي')
    },
    onError: (err) => toast.error(err.response?.data?.error || 'تعذر تحديث فترة الجلب التلقائي'),
  })

  const activeFilters = [statusFilter, typeFilter, sourceFilter, deviceFilter, routeFilter, branchFilter].filter(Boolean).length

  const buildPdfMeta = (scopeLabel) => {
    const siteLabel = selectedSiteId === 'all'
      ? 'كل الشبكات'
      : (Array.isArray(data?.data?.items) && devices.find((d) => String(d.site_id) === String(selectedSiteId))?.site_name) || `شبكة #${selectedSiteId}`;
    const routeLabel = routeFilter === 'none'
      ? 'بدون مسار / غير مصنف'
      : (routeFilter ? (routes.find((r) => String(r.id) === String(routeFilter))?.name || `مسار #${routeFilter}`) : 'كل المسارات');
    return [
      { label: 'النطاق', value: scopeLabel },
      { label: 'الشبكة', value: siteLabel },
      { label: 'المسار', value: routeLabel },
      { label: 'البحث', value: search.trim() || '' },
      { label: 'فلتر الحالة', value: statusFilter ? (STATUS_LABELS[statusFilter] || statusFilter) : '' },
      { label: 'فلتر النوع', value: typeFilter ? (TYPE_LABELS[typeFilter] || typeFilter) : '' },
      { label: 'فلتر المصدر', value: sourceFilter || '' },
      { label: 'فلتر الأجهزة', value: deviceFilter || '' },
    ];
  };

  const decorateForPdf = (list) => (Array.isArray(list) ? list : []).map((d) => ({
    ...d,
    device_type_label: TYPE_LABELS[d.device_type] || d.device_type || '',
    status_label: STATUS_LABELS[d.status] || d.status || '',
    route_name: d.route_name || (d.route_id ? `#${d.route_id}` : ''),
  }));

  const exportDevicesPdf = async (scope) => {
    try {
      if (scope === 'selected') {
        const rows = devices.filter((d) => selectedIds.includes(d.id));
        if (rows.length === 0) return toast.error('لم يتم تحديد أجهزة');
        const ok = downloadDevicesPDF({
          title: 'تقرير الأجهزة (مجموعة محددة)',
          devices: decorateForPdf(rows),
          meta: buildPdfMeta(`مجموعة محددة (${rows.length})`),
        });
        if (!ok) toast.error('تعذر فتح نافذة التصدير (تحقق من مانع النوافذ المنبثقة)');
        return;
      }

      if (scope === 'current') {
        if (devices.length === 0) return toast.error('لا توجد أجهزة للتصدير');
        const ok = downloadDevicesPDF({
          title: 'تقرير الأجهزة (النتائج الحالية)',
          devices: decorateForPdf(devices),
          meta: buildPdfMeta(`النتائج الحالية (${devices.length})`),
        });
        if (!ok) toast.error('تعذر فتح نافذة التصدير (تحقق من مانع النوافذ المنبثقة)');
        return;
      }

      if (scope === 'all') {
        setExportAllPdfPending(true);
        // "شامل" = كل الأجهزة ضمن نطاق الشبكة المختارة (بدون فلاتر البحث/الحالة/النوع...)
        const allFilters = { all: true, ...(selectedSiteId !== 'all' ? { site_id: Number(selectedSiteId) } : {}) };
        const res = await devicesApi.list(allFilters);
        const all = Array.isArray(res?.data?.items) ? res.data.items : [];
        if (all.length === 0) {
          toast.error('لا توجد أجهزة للتصدير');
          return;
        }
        const ok = downloadDevicesPDF({
          title: 'تقرير الأجهزة (شامل)',
          devices: decorateForPdf(all),
          meta: buildPdfMeta(`كل الأجهزة (${all.length})${selectedSiteId !== 'all' ? ' - ضمن الشبكة المختارة' : (all.length ? ' - كل الشبكات' : '')}`),
        });
        if (!ok) toast.error('تعذر فتح نافذة التصدير (تحقق من مانع النوافذ المنبثقة)');
      }
    } catch (err) {
      toast.error(err?.response?.data?.error || 'فشل تصدير PDF');
    } finally {
      setExportAllPdfPending(false);
    }
  };

  // FEATURE: عدّادو الحالة — تتحدث تلقائياً مع الفلاتر الحالية (شبكة/مسار/بحث/تصنيف)
  // تُحسب من النتائج نفسها المعروضة، فلا تحتاج طلباً إضافياً ولا تتأخر عن التصفية.
  const onlineCount = devices.filter((d) => d.status === 'online').length
  const offlineCount = devices.filter((d) => d.status === 'offline').length

  return (
    <div className="space-y-5 animate-fade-in">
      {/* FEATURE: تبويب الأجهاز / نبض-Ping */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('devices')}
          aria-pressed={activeTab === 'devices'}
          className={`px-4 py-2 rounded-xl text-sm font-bold border transition-colors ${
            activeTab === 'devices'
              ? 'bg-indigo-600 text-white border-indigo-600'
              : 'bg-white dark:bg-gray-900/60 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700'
          }`}
        >
          الأجهزة
        </button>
        {(isAdmin || canReview) && (
          <button
            type="button"
            onClick={() => setActiveTab('ping')}
            aria-pressed={activeTab === 'ping'}
            className={`px-4 py-2 rounded-xl text-sm font-bold border transition-colors ${
              activeTab === 'ping'
                ? 'bg-purple-600 text-white border-purple-600'
                : 'bg-white dark:bg-gray-900/60 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-500/30 hover:bg-purple-50 dark:hover:bg-purple-500/10'
            }`}
          >
            نبض / Ping
          </button>
        )}

        {(isAdmin || canReview) && (
          <button
            type="button"
            onClick={() => setActiveTab('review')}
            aria-pressed={activeTab === 'review'}
            className={`px-4 py-2 rounded-xl text-sm font-bold border transition-colors ${
              activeTab === 'review'
                ? 'bg-amber-600 text-white border-amber-600'
                : 'bg-white dark:bg-gray-900/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-500/30 hover:bg-amber-50 dark:hover:bg-amber-500/10'
            }`}
          >
            قيد المراجعة
          </button>
        )}
        {isAdmin && (
          <button
            type="button"
            onClick={() => setActiveTab('trash')}
            aria-pressed={activeTab === 'trash'}
            className={`px-4 py-2 rounded-xl text-sm font-bold border transition-colors ${
              activeTab === 'trash'
                ? 'bg-red-600 text-white border-red-600'
                : 'bg-white dark:bg-gray-900/60 text-red-700 dark:text-red-300 border-red-200 dark:border-red-500/30 hover:bg-red-50 dark:hover:bg-red-500/10'
            }`}
          >
            سلة المهملات
          </button>
        )}
      </div>
      {activeTab === 'ping' && <PingPanel />}
      {activeTab === 'review' && <ReviewPanel />}
      {activeTab === 'trash' && <TrashPanel />}
      {activeTab === 'devices' && (<>
      {/* Header */}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">الأجهزة</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">إدارة أجهزة الشبكة وبيانات التركيب والمواقع</p>
          {/* FEATURE: معلومات آخر جلب للأجهزة من MikroTik */}
          {(disc?.last_sync?.finished_at || disc?.sync_running) && (
            <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">
              {disc.sync_running
                ? 'جلب تلقائي جارٍ من MikroTik...'
                : `آخر جلب من MikroTik: ${new Date(disc.last_sync.finished_at).toLocaleString('ar-EG')}`}
              {!disc.sync_running && disc.last_sync.seen_count != null ? ` — ${disc.last_sync.seen_count} جهاز ظاهر` : ''}
              {disc.interval && disc.interval !== 'off'
                ? ` — ${disc.interval_options?.find((o) => o.value === disc.interval)?.label || `تلقائي كل ${disc.interval_seconds || disc.interval_minutes} ${disc.interval_seconds ? 'ثانية' : 'دقيقة'}`}`
                : ' — المزامنة التلقائية موقفة'}
            </p>
          )}
          {/* FEATURE: اختيار فترة الجلب التلقائي (مدير فقط) — يُطبَّق فوراً ويبقى بعد إعادة تشغيل الخادم */}
          {isAdmin && (
            <div className="mt-2 flex items-center gap-2 flex-wrap">
              <span className="text-xs text-gray-500 dark:text-gray-400">فترة الجلب التلقائي:</span>
              <select
                value={disc?.interval || '5s'}
                onChange={(e) => settingsMutation.mutate(e.target.value)}
                disabled={settingsMutation.isPending}
                title="تُحفظ الفترة في قاعدة البيانات وتُطبَّق فوراً على المجدول"
                className="text-xs rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 px-2 py-1 focus:outline-none focus:ring-2 focus:ring-purple-400 disabled:opacity-60"
              >
                {(disc?.interval_options?.length ? disc.interval_options : INTERVAL_FALLBACK).map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
              {settingsMutation.isPending && <Loader2 size={13} className="animate-spin text-purple-500" />}
            </div>
          )}
          {/* FEATURE: عدّادات مباشرة — شغّالة/طافية ضمن الفلاتر الحالية */}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/20">
              <span className="w-2 h-2 rounded-full bg-emerald-500" /> الأجهزة الشغالة: {onlineCount}
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-red-50 text-red-700 ring-1 ring-red-600/20 dark:bg-red-500/10 dark:text-red-400 dark:ring-red-500/20">
              <span className="w-2 h-2 rounded-full bg-red-500" /> الأجهزة الطافية: {offlineCount}
            </span>
            <button
              type="button"
              onClick={() => setDeviceFilter(deviceFilter === 'installed_this_month' ? '' : 'installed_this_month')}
              aria-pressed={deviceFilter === 'installed_this_month'}
              title="الأجهزة المركّبة في الشهر الحالي ضمن الشبكة المختارة أعلى الشاشة"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold ring-1 transition-colors ${
                deviceFilter === 'installed_this_month'
                  ? 'bg-indigo-600 text-white ring-indigo-600'
                  : 'bg-indigo-50 text-indigo-700 ring-indigo-600/20 dark:bg-indigo-500/10 dark:text-indigo-300 dark:ring-indigo-500/20 hover:bg-indigo-100 dark:hover:bg-indigo-500/20'
              }`}
            >
              <CalendarCheck size={13} /> المركبة هذا الشهر: {monthlyInstallsCount}
            </button>
            {canReview && (
              <button
                type="button"
                onClick={() => setDeviceFilter(deviceFilter === 'pending_approval' ? '' : 'pending_approval')}
                aria-pressed={deviceFilter === 'pending_approval'}
                title="الأجهزة التي أضافها الفنيون وبانتظار مراجعتك"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold ring-1 transition-colors ${
                  deviceFilter === 'pending_approval'
                    ? 'bg-violet-600 text-white ring-violet-600'
                    : pendingApprovalCount > 0
                      ? 'bg-violet-50 text-violet-700 ring-violet-600/20 dark:bg-violet-500/10 dark:text-violet-300 dark:ring-violet-500/20 hover:bg-violet-100 dark:hover:bg-violet-500/20'
                      : 'bg-gray-50 text-gray-500 ring-gray-300/50 dark:bg-gray-500/10 dark:text-gray-300'
                }`}
              >
                <Bell size={13} /> بانتظار الموافقة: {pendingApprovalCount}
              </button>
            )}
          </div>
          {disc && disc.linked_routers === 0 && (
            <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">
              لا توجد شبكة مفعّلة باكتشاف MikroTik — لتظهر الأجهزة تلقائياً: فعّل الميكروتك من إعدادات الشبكة (التبويب الشبكات)
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          {/* FEATURE: جلب الأجهزة الآن من كل الراوترات المرتبطة (admin) */}
          {isAdmin && (
            <button
              onClick={() => syncMutation.mutate()}
              disabled={syncMutation.isPending}
              className="flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm font-medium bg-purple-500 text-white hover:bg-purple-600 shadow-sm shadow-purple-500/25 disabled:opacity-60 transition-all"
              title="يسحب الأجهزة الظاهرة في تبويب Neighbors في Winbox إلى النظام"
            >
              <RefreshCw size={15} className={syncMutation.isPending ? 'animate-spin' : ''} /> جلب أجهزة MikroTik
            </button>
          )}
          {/* تصدير CSV — حسب النتائج الحالية */}
          <button
            onClick={() => {
              const ok = downloadCSV(
                `devices-${new Date().toISOString().slice(0, 10)}.csv`,
                devices,
                [
                  { label: 'الاسم', value: (d) => d.name },
                  { label: 'رقم الجهاز', value: (d) => d.device_number },
                  { label: 'رقم الشبكة الظاهرة', value: (d) => d.visible_network_number },
                  { label: 'اسم العميل', value: (d) => d.customer_name },
                  { label: 'تلفون العميل', value: (d) => d.customer_phone },
                  { label: 'النوع', value: (d) => TYPE_LABELS[d.device_type] || d.device_type },
                  { label: 'الموديل', value: (d) => d.model },
                  { label: 'المصنع', value: (d) => d.manufacturer },
                  { label: 'MAC', value: (d) => d.mac_address },
                  { label: 'IP', value: (d) => d.ip_address },
                  { label: 'اسم الجهاز على الشبكة', value: (d) => d.hostname },
                  { label: 'مصدر الاكتشاف', value: (d) => DISCOVERY_BADGES[d.discovery_source]?.label || d.discovery_source },
                  { label: 'المنفذ', value: (d) => d.interface_name },
                  { label: 'آخر ظهور', value: (d) => d.last_seen },
                  { label: 'الحالة', value: (d) => STATUS_LABELS[d.status] || d.status },
                  { label: 'صيانة', value: (d) => d.maintenance_at ? 'قيد الصيانة' : '' },
                  { label: 'تصنيف منزلي', value: (d) => d.is_home_device ? 'منزلي' : '' },
                  { label: 'خط العرض', value: (d) => d.location_lat },
                  { label: 'خط الطول', value: (d) => d.location_lng },
                  { label: 'مصدر الإحداثيات', value: (d) => SOURCE_BADGES[d.coordinate_source]?.label || d.coordinate_source },
                  { label: 'العنوان', value: (d) => d.location_address },
                  { label: 'مطابقة Neighbors', value: (d) => d.neighbor_matched_at ? 'مطابق' : (d.is_pre_provisioned ? 'بانتظار المطابقة' : '') },
                  { label: 'تاريخ التركيب', value: (d) => d.installed_at },
                  { label: 'جديد (7 أيام)', value: (d) => (d.is_new ? 'جديد' : '') },
                ]
              )
              if (ok) toast.success(`تم تصدير ${devices.length} جهاز`)
            }}
            disabled={devices.length === 0}
            className="flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm font-medium border border-gray-200 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50 transition-all"
            aria-label="تصدير الأجهزة CSV"
          >
            <Download size={15} /> تصدير CSV
          </button>
          {/* تصدير PDF — شامل / النتائج الحالية / مجموعة محددة */}
          <div className="relative">
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); setPdfMenuOpen((v) => !v); setSelectMenuOpen(false); setBulkMenuOpen(false); }}
              className="flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm font-medium border border-gray-200 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-all"
              aria-label="تصدير PDF"
              aria-haspopup="menu"
              aria-expanded={pdfMenuOpen}
            >
              <FileText size={15} /> تصدير PDF
              <ChevronDown size={14} className={`transition-transform ${pdfMenuOpen ? 'rotate-180' : ''}`} />
            </button>
            {pdfMenuOpen && (
              <div className="absolute left-0 mt-2 w-72 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-lg z-30 p-1.5" role="menu">
                <button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 disabled:opacity-50"
                  disabled={devices.length === 0}
                  onClick={() => { exportDevicesPdf('current'); setPdfMenuOpen(false); }}>
                  النتائج الحالية ({devices.length})
                </button>
                <button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 disabled:opacity-50"
                  disabled={exportAllPdfPending}
                  onClick={() => { exportDevicesPdf('all'); setPdfMenuOpen(false); }}>
                  {exportAllPdfPending ? 'جارٍ تجهيز كل الأجهزة...' : 'كل الأجهزة (شامل)'}
                </button>
                <button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 disabled:opacity-50"
                  disabled={selectedIds.length === 0}
                  onClick={() => { exportDevicesPdf('selected'); setPdfMenuOpen(false); }}>
                  الأجهزة المحددة ({selectedIds.length})
                </button>
                <div className="my-1 border-t border-gray-100 dark:border-gray-700" />
                <p className="px-3 py-1.5 text-[11px] text-gray-400 dark:text-gray-500">لتصدير جهاز واحد: افتح تفاصيل الجهاز ثم اضغط &quot;PDF&quot;.</p>
              </div>
            )}
          </div>
          {(isAdmin || user?.role === 'technician') && (
            <button
              onClick={() => setFormTarget('new')}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium bg-emerald-500 text-white hover:bg-emerald-600 shadow-sm shadow-emerald-500/25 transition-all"
            >
              <Plus size={15} /> إضافة جهاز
            </button>
          )}
        </div>
      </div>

      {/* Search + Filters */}
      <div className="card p-4 flex flex-col md:flex-row gap-3 md:items-center">
        <div className="relative flex-1">
          <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={search}
            onChange={(e) => { setSearch(e.target.value) }}
            placeholder="بحث بالاسم، الموديل، الرقم التسلسلي، MAC أو IP…"
            className="w-full pr-9 pl-3 py-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900/60 text-sm text-gray-900 dark:text-white placeholder-gray-400 focus:ring-2 focus:ring-primary/40 focus:border-primary outline-none transition-all"
            aria-label="بحث في الأجهزة"
          />
        </div>
        <div className="flex gap-2 flex-wrap">
          {/* FEATURE: فلتر عرض الأجهزة — الشغالة/الكل/المنقطعة/طفت اليوم/قيد الصيانة */}
          <select value={deviceFilter} onChange={(e) => { setDeviceFilter(e.target.value) }} aria-label="عرض الأجهزة حسب الحالة"
            className="px-3 py-2.5 rounded-xl text-xs font-bold border border-purple-200 dark:border-purple-500/30 bg-purple-50/50 dark:bg-purple-500/10 text-purple-700 dark:text-purple-300 outline-none focus:ring-2 focus:ring-purple-400/40">
            {DEVICE_FILTER_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          {/* FEATURE: اختصار فلتر منزلي — ضغطة واحدة للعرض/الإلغاء */}
          <button
            type="button"
            onClick={() => setDeviceFilter(deviceFilter === 'home_devices' ? '' : 'home_devices')}
            aria-pressed={deviceFilter === 'home_devices'}
            className={`px-3 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition-colors ${
              deviceFilter === 'home_devices'
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-white dark:bg-gray-900/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30 hover:bg-emerald-50 dark:hover:bg-emerald-500/10'
            }`}
          >
            <Home size={13} /> فلتر منزلي
          </button>
          {/* FEATURE: اختصار فلتر خارجي — ضغطة واحدة للعرض/الإلغاء */}
          <button
            type="button"
            onClick={() => setDeviceFilter(deviceFilter === 'external_devices' ? '' : 'external_devices')}
            aria-pressed={deviceFilter === 'external_devices'}
            className={`px-3 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition-colors ${
              deviceFilter === 'external_devices'
                ? 'bg-orange-600 text-white border-orange-600'
                : 'bg-white dark:bg-gray-900/60 text-orange-700 dark:text-orange-300 border-orange-200 dark:border-orange-500/30 hover:bg-orange-50 dark:hover:bg-orange-500/10'
            }`}
          >
            <MapPin size={13} /> فلتر خارجي
          </button>
          {/* FEATURE: فلتر المكررة — زر خارجي منفصل (ليس ضمن قائمة الفلاتر) */}
          <button
            type="button"
            onClick={() => setDeviceFilter(deviceFilter === 'duplicates' ? '' : 'duplicates')}
            aria-pressed={deviceFilter === 'duplicates'}
            className={`px-3 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition-colors ${
              deviceFilter === 'duplicates'
                ? 'bg-amber-600 text-white border-amber-600'
                : 'bg-white dark:bg-gray-900/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-500/30 hover:bg-amber-50 dark:hover:bg-amber-500/10'
            }`}
            title="عرض الأجهزة المكررة (نفس MAC أو IP أو الرقم التسلسلي)"
          >
            مكررة
          </button>
          {/* FEATURE: فلتر المسار — كل المسارات / مسار محدد / بدون مسار */}
          <select value={routeFilter} onChange={(e) => { setRouteFilter(e.target.value); setBranchFilter('') }} aria-label="تصفية بالمسار"
            className="px-3 py-2.5 rounded-xl text-xs font-bold border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 outline-none focus:ring-2 focus:ring-indigo-400/40">
            <option value="">كل المسارات</option>
            <option value="none">بدون مسار / غير مصنّف</option>
            {visibleRoutes.map((r) => <option key={r.id} value={String(r.id)}>{r.name}</option>)}
          </select>
          <select value={branchFilter} onChange={(e) => setBranchFilter(e.target.value)} aria-label="فلترة حسب الفرع"
            className="px-3 py-2.5 rounded-xl text-xs font-bold border border-violet-200 dark:border-violet-500/30 bg-violet-50/50 dark:bg-violet-500/10 text-violet-700 dark:text-violet-300 outline-none focus:ring-2 focus:ring-violet-400/40">
            <option value="">كل الفروع</option>
            <option value="none">بدون فرع</option>
            {branches.map((b) => <option key={b.id} value={String(b.id)}>{b.route_name ? b.route_name + ' / ' : ''}{b.name}</option>)}
          </select>
          {selectedIds.length > 0 && branchFilter && branchFilter !== 'none' && (
            <button type="button" onClick={() => bulkAssignBranchMutation.mutate(branchFilter)}
              disabled={bulkAssignBranchMutation.isPending}
              className="px-3 py-2.5 rounded-xl text-xs font-bold border border-violet-300 bg-violet-600 text-white hover:bg-violet-700 disabled:opacity-50">
              تعيين المحدد للفرع
            </button>
          )}
          <select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value) }} aria-label="تصفية بالحالة"
            className="px-3 py-2.5 rounded-xl text-xs font-medium border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900/60 text-gray-700 dark:text-gray-200 outline-none focus:ring-2 focus:ring-primary/40">
            <option value="">كل الحالات</option>
            <option value="online">متصل</option>
            <option value="offline">غير متصل</option>
          </select>
          <select value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value) }} aria-label="تصفية بالنوع"
            className="px-3 py-2.5 rounded-xl text-xs font-medium border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900/60 text-gray-700 dark:text-gray-200 outline-none focus:ring-2 focus:ring-primary/40">
            <option value="">كل الأنواع</option>
            {Object.entries(TYPE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <select value={sourceFilter} onChange={(e) => { setSourceFilter(e.target.value) }} aria-label="تصفية بمصدر الإحداثية"
            className="px-3 py-2.5 rounded-xl text-xs font-medium border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900/60 text-gray-700 dark:text-gray-200 outline-none focus:ring-2 focus:ring-primary/40">
            <option value="">كل مصادر الموقع</option>
            <option value="gps">GPS</option>
            <option value="manual">يدوي</option>
            <option value="mikrotik">MikroTik</option>
          </select>
          {/* FEATURE: شريط الترتيب في عرض البطاقات — اختيار الحقل + زر اتجاه ▲/▼ */}
          {viewMode === 'cards' && (
            <div className={`flex items-center gap-1 px-1.5 py-1 rounded-xl border transition-colors ${
              sort.by ? 'border-primary/40 bg-blue-50/60 dark:bg-blue-500/10' : 'border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900/60'
            }`}>
              <select
                value={sort.by}
                onChange={(e) => setSort({ by: e.target.value, dir: 'asc' })}
                aria-label="ترتيب الأجهزة"
                className="max-w-[170px] px-2 py-1.5 rounded-lg text-xs font-medium bg-transparent text-gray-700 dark:text-gray-200 outline-none"
              >
                {SORT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              <button
                type="button"
                disabled={!sort.by}
                onClick={toggleSortDir}
                title={sort.dir === 'asc' ? 'ترتيب تصاعدي ▲ — اضغط للعكس' : 'ترتيب تنازلي ▼ — اضغط للعكس'}
                className={`w-7 h-7 rounded-lg text-xs font-bold transition-colors ${
                  sort.by
                    ? 'text-primary dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-500/20'
                    : 'text-gray-300 dark:text-gray-600 cursor-not-allowed'
                }`}
              >
                {sort.by ? (sort.dir === 'asc' ? '▲' : '▼') : '▲'}
              </button>
            </div>
          )}
          {/* FEATURE: تبديل نمط العرض — بطاقات / قوائم (يُحفظ في localStorage) */}
          <div className="hidden md:flex items-center gap-1 p-1 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-900/60" role="group" aria-label="نمط عرض الأجهزة">
            <button
              onClick={() => changeViewMode('cards')}
              aria-pressed={viewMode === 'cards'}
              title="عرض البطاقات"
              className={`p-2 rounded-lg transition-colors ${viewMode === 'cards' ? 'bg-primary text-white' : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'}`}
            >
              <LayoutGrid size={14} />
            </button>
            <button
              onClick={() => changeViewMode('list')}
              aria-pressed={viewMode === 'list'}
              title="عرض القوائم"
              className={`p-2 rounded-lg transition-colors ${viewMode === 'list' ? 'bg-primary text-white' : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'}`}
            >
              <List size={14} />
            </button>
          </div>
          {activeFilters > 0 && (
            <button
              onClick={() => { setStatusFilter(''); setTypeFilter(''); setSourceFilter(''); setDeviceFilter(''); setRouteFilter(''); setBranchFilter('') }}
              className="px-3 py-2.5 rounded-xl text-xs font-medium text-primary hover:bg-blue-50 dark:hover:bg-blue-500/10 transition-colors"
            >
              مسح التصفية ({activeFilters})
            </button>
          )}
        </div>
      </div>

      {/* FEATURE: ملخص المسارات — ضغطة لعرض أجهزة المسار أو ما طفى فيه */}
      {(visibleRoutes.length > 0 || unassignedCount > 0) && (
        <div className="card p-3 sm:p-4">
          <div className="flex items-center gap-2 mb-2.5">
            <GitBranch size={15} className="text-indigo-500 dark:text-indigo-400" />
            <h3 className="text-xs font-bold text-gray-700 dark:text-gray-200">ملخص المسارات</h3>
            {selectedSiteId !== 'all' && <span className="text-[11px] text-gray-400">للشبكة المختارة</span>}
          </div>
          <div className="flex flex-wrap gap-2">
            {visibleRoutes.map((r) => (
              <div key={r.id} className={`flex items-center gap-1 rounded-xl border px-2 py-1.5 text-[11px] transition-colors ${
                routeFilter === String(r.id)
                  ? 'border-indigo-400 bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                  : 'border-gray-200 dark:border-gray-700 bg-gray-50/60 dark:bg-gray-800/60 text-gray-600 dark:text-gray-300'
              }`}>
                <button type="button" onClick={() => { setRouteFilter(String(r.id)); setStatusFilter('') }} className="flex items-center gap-1 font-bold hover:underline" title="عرض كل أجهزة المسار">
                  <GitBranch size={11} /> <span className="max-w-[130px] truncate">{r.name}</span>
                  <span className="text-gray-400">({Number(r.total_devices) || 0})</span>
                </button>
                <button type="button" onClick={() => { setRouteFilter(String(r.id)); setStatusFilter('offline') }}
                  className={`px-1.5 py-0.5 rounded-lg font-bold ${Number(r.offline_count) > 0 ? 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300' : 'text-gray-400'}`}
                  title="عرض الأجهزة التي طفت في هذا المسار">
                  طفت: {Number(r.offline_count) || 0}
                </button>
              </div>
            ))}
            <button type="button" onClick={() => setRouteFilter('none')}
              className={`flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition-colors ${
                routeFilter === 'none' ? 'border-amber-400 bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300' : 'border-gray-200 dark:border-gray-700 bg-gray-50/60 dark:bg-gray-800/60 text-gray-500 dark:text-gray-400'
              }`}>
              بدون مسار ({unassignedCount})
            </button>
          </div>
        </div>
      )}

      {/* شريط تحديد/إجراءات جماعية */}
      <div className="card p-3 flex flex-wrap items-center gap-2 sticky top-2 z-20 shadow-sm">
        <div className="relative" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => { setSelectMenuOpen((v) => !v); setBulkMenuOpen(false); setPdfMenuOpen(false); }}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
            aria-haspopup="menu"
            aria-expanded={selectMenuOpen}
            title="خيارات التحديد"
          >
            تحديد
            <span className="px-1.5 py-0.5 rounded-md bg-gray-100 dark:bg-gray-700 text-[10px] font-extrabold">{selectedIds.length}</span>
            <ChevronDown size={14} className={`transition-transform ${selectMenuOpen ? 'rotate-180' : ''}`} />
          </button>
          {selectMenuOpen && (
            <div className="absolute right-0 mt-2 w-64 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-lg z-30 p-1.5" role="menu">
              <button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 disabled:opacity-50"
                disabled={devices.length === 0}
                onClick={() => { selectAllCurrent(); setSelectMenuOpen(false); }}>
                تحديد الكل (النتائج الحالية)
              </button>
              <button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 disabled:opacity-50"
                disabled={devices.length === 0}
                onClick={() => { invertSelection(); setSelectMenuOpen(false); }}>
                عكس التحديد
              </button>
              <button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 disabled:opacity-50"
                disabled={selectedIds.length === 0}
                onClick={() => { clearSelection(); setSelectMenuOpen(false); }}>
                إلغاء تحديد الكل
              </button>
              <div className="my-1 border-t border-gray-100 dark:border-gray-700" />
              <p className="px-3 py-1.5 text-[11px] text-gray-400 dark:text-gray-500">يمكنك تحديد الأجهزة فردياً من مربعات الاختيار.</p>
            </div>
          )}
        </div>

        <span className="text-xs text-gray-500 dark:text-gray-400">المحدد: <b className="text-gray-800 dark:text-gray-100">{selectedIds.length}</b> / {devices.length}</span>
        {someSelected && <span className="text-[11px] px-2 py-1 rounded-lg bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300 border border-amber-100 dark:border-amber-500/20">تحديد جزئي</span>}

        <div className="flex-1" />

        {isAdmin && (
          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => { setBulkMenuOpen((v) => !v); setSelectMenuOpen(false); setPdfMenuOpen(false); }}
              disabled={selectedIds.length === 0}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-500/20 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              aria-haspopup="menu"
              aria-expanded={bulkMenuOpen}
              title="إجراءات جماعية على الأجهزة المحددة"
            >
              إجراءات جماعية
              <ChevronDown size={14} className={`transition-transform ${bulkMenuOpen ? 'rotate-180' : ''}`} />
            </button>
            {bulkMenuOpen && (
              <div className="absolute left-0 mt-2 w-72 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-lg z-30 p-1.5" role="menu">
                <button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200"
                  onClick={() => { setBulkRouteId(''); setBulkOpen(true); setBulkMenuOpen(false); }}>
                  نقل إلى مسار...
                </button>
                <button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200"
                  onClick={() => { setBulkSiteId(''); setBulkSiteOpen(true); setBulkMenuOpen(false); }}>
                  نقل إلى شبكة...
                </button>
                <div className="my-1 border-t border-gray-100 dark:border-gray-700" />
                <button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200"
                  onClick={() => { setBulkMenuOpen(false); bulkSetHomeMutation.mutate(); }}>
                  تعيين منزلي (مستثنى من الصيانة)...
                </button>
                <button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200"
                  onClick={() => { setBulkMenuOpen(false); bulkSetExternalMutation.mutate(); }}>
                  تعيين خارجي...
                </button>
                <div className="my-1 border-t border-gray-100 dark:border-gray-700" />
                <button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200"
                  onClick={() => {
                    setBulkMenuOpen(false);
                    if (selectedIds.length !== 2) { toast.error('حدد جهازين فقط للدمج (الأول = المصدر، الثاني = الهدف)'); return; }
                    setConfirmDialog({
                      title: 'دمج الجهازين المحددين؟',
                      message: 'سيتم دمج الجهاز الأول (المصدر) داخل الجهاز الثاني (الهدف) ثم حذف المصدر.',
                      details: ['حدد جهازين فقط: الأول = المصدر، الثاني = الهدف.', 'سيتم نقل بيانات المصدر الناقصة إلى الهدف ثم حذف المصدر.', 'لا يمكن التراجع بعد التنفيذ.'],
                      confirmLabel: 'نعم، ادمج',
                      tone: 'danger',
                      run: () => bulkMergeMutation.mutate(),
                    });
                  }}>
                  دمج جهازين...
                </button>
                                <button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200"
                  onClick={() => { if(!branchFilter || branchFilter==='none'){ toast.error('اختر فرعاً من فلتر الفروع أولاً'); return; } bulkAssignBranchMutation.mutate(branchFilter); }}>
                  نقل للفرع المحدد (حسب الفلتر)
                </button>
                <button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200"
                  onClick={() => { bulkAssignBranchMutation.mutate(null); }}>
                  إزالة الفرع من المحدد
                </button>
                <div className="my-1 border-t border-gray-100 dark:border-gray-700" />
                <button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200"
                  onClick={() => { bulkSetReviewMutation.mutate(true); }}>
                  نقل للمراجعة
                </button>
                <button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200"
                  onClick={() => { bulkSetReviewMutation.mutate(false); }}>
                  إخراج من المراجعة
                </button>
                <div className="my-1 border-t border-gray-100 dark:border-gray-700" />
<button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-red-50 dark:hover:bg-red-900/20 text-red-600 dark:text-red-400"
                  onClick={() => { setBulkMenuOpen(false); setConfirmDialog({ title: 'حذف الأجهزة المحددة؟', message: `سيتم حذف ${selectedIds.length} جهازاً نهائياً من القائمة والخريطة والداشبورد.`, details: ['لا يمكن التراجع عن الحذف بعد تنفيذه.', 'تبقى سجلات الاكتشاف السابقة محفوظة في قاعدة البيانات.'], confirmLabel: 'نعم، احذف', tone: 'danger', run: () => bulkDeleteMutation.mutate() }); }}>
                  حذف جماعي...
                </button>
                <button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200"
                  onClick={() => { exportDevicesPdf('selected'); setBulkMenuOpen(false); }}>
                  تصدير المحدد PDF
                </button>
              </div>
            )}
          </div>
        )}

        {selectedIds.length > 0 && (
          <button type="button" onClick={clearSelection} className="px-3 py-2 rounded-xl text-xs font-bold text-gray-500 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
            مسح التحديد
          </button>
        )}
      </div>

      {/* Loading */}
      {isLoading && devices.length === 0 && (
        <TableSkeleton rows={8} />
      )}

      {/* Empty */}
      {!isLoading && devices.length === 0 && (
        <div className="card p-12 text-center">
          <Inbox size={36} className="text-gray-300 dark:text-gray-600 mx-auto mb-3" />
          <p className="text-gray-500 dark:text-gray-400 font-medium">لا توجد أجهزة مطابقة</p>
          <p className="text-sm text-gray-400 dark:text-gray-500 mt-1">
            {search || activeFilters ? 'جرّب تعديل البحث أو التصفية' : 'ابدأ بإضافة أول جهاز للشبكة'}
          </p>
        </div>
      )}

      {/* Devices — بطاقات أو قوائم (كل المطابقين بلا تقطيع صفحات) */}
      {devices.length > 0 && ((viewMode === 'cards' || isMobile) ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {devices.map((d, idx) => (
            <div
              key={d.id}
              className="card p-4 hover:shadow-lg transition-all duration-200 cursor-pointer animate-fade-in"
              style={{ animationDelay: `${Math.min(idx, 12) * 0.03}s` }}
              onClick={() => openDeviceDetails(d)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => e.key === 'Enter' && openDeviceDetails(d)}
              aria-label={`تفاصيل الجهاز ${d.name}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className={`p-2 rounded-lg text-white shadow-sm flex-shrink-0 ${
                    d.status === 'online' ? 'bg-emerald-500' : d.maintenance_at ? 'bg-amber-500' : 'bg-gray-400'
                  }`}>
                    <Router size={17} />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-sm text-gray-900 dark:text-white truncate">{d.name}</h3>
                    <p className="text-xs text-gray-400 dark:text-gray-500">{TYPE_LABELS[d.device_type]}{d.model ? ` · ${d.model}` : ''}</p>
                    {d.site_name && (
                      <p className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 mt-0.5">{d.site_name}</p>
                    )}
                    {d.route_name && (
                      <p className="text-[10px] font-semibold text-violet-600 dark:text-violet-400 mt-0.5 flex items-center gap-1"><GitBranch size={10} /> {d.route_name}</p>
                    )}
                    {d.branch_name && (
                      <p className="text-[10px] font-semibold text-fuchsia-600 dark:text-fuchsia-400 mt-0.5">فرع: {d.branch_name}</p>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1 flex-shrink-0">
                  <input type="checkbox" checked={selectedIds.includes(d.id)} onChange={() => toggleSelected(d.id)}
                    onClick={(e) => e.stopPropagation()} aria-label={`تحديد ${d.name} للتصدير`}
                    className="w-3.5 h-3.5 accent-emerald-600 cursor-pointer" />
                  {d.approval_status === 'pending' && <PendingBadge by={d.created_by_name} />}
                  {d.is_new && <NewBadge until={d.new_until} />}
                  {d.is_home_device && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/20">منزلي</span>
                  )}
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${externalCls(d.is_external_device)}`}>
                    {externalLabel(d.is_external_device)}
                  </span>
                  {d.maintenance_at && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 ring-1 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/20">صيانة</span>
                  )}
                  <StatusBadge size="sm" tone={toneForStatus(d.status)}>
                    {STATUS_LABELS[d.status]}
                  </StatusBadge>
                </div>
              </div>

              <div className="mt-3 space-y-1.5 text-xs text-gray-500 dark:text-gray-400">
                {d.device_number && (
                  <div className="flex items-center gap-1.5"><Hash size={11} /> {d.device_number}</div>
                )}
                {d.customer_name && (
                  <div className="flex items-center gap-1.5"><UserRound size={11} /> {d.customer_name}</div>
                )}
                {d.is_pre_provisioned && (
                  <div className="flex items-center gap-1.5">
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-50 text-amber-700 ring-1 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-400">
                      بانتظار الظهور في Neighbors
                    </span>
                  </div>
                )}
                {d.ip_address && (
                  <div className="flex items-center gap-1.5"><Wifi size={11} /><span className="font-mono tnum" dir="ltr">{d.ip_address}</span></div>
                )}
                {d.mac_address && (
                  <div className="flex items-center gap-1.5"><Radio size={11} /><span className="font-mono tnum" dir="ltr">{d.mac_address}</span></div>
                )}
                {/* FEATURE: اسم الجهاز على الشبكة + شارة مصدر الاكتشاف */}
                {d.hostname && d.hostname !== d.name && (
                  <div className="flex items-center gap-1.5 truncate"><Inbox size={11} /> {d.hostname}</div>
                )}
                {d.discovery_source && (
                  <div className="flex items-center gap-1.5">
                    <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${DISCOVERY_BADGES[d.discovery_source]?.cls || ''}`}>
                      {DISCOVERY_BADGES[d.discovery_source]?.label || d.discovery_source}
                    </span>
                  </div>
                )}
                {d.location_lat != null && (
                  <div className="flex items-center gap-1.5">
                    <MapPin size={11} />
                    <span className="font-mono" dir="ltr">{d.location_lat.toFixed(4)}, {d.location_lng.toFixed(4)}</span>
                    {d.coordinate_source && (
                      <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${SOURCE_BADGES[d.coordinate_source]?.cls || ''}`}>
                        {SOURCE_BADGES[d.coordinate_source]?.label}
                      </span>
                    )}
                  </div>
                )}
                {d.installed_at && (
                  <div className="flex items-center gap-1.5"><ClipboardList size={11} /> رُكّب في {new Date(d.installed_at).toLocaleDateString('ar-SA')}</div>
                )}
              </div>

              <DeviceActions
                d={d}
                isAdmin={isAdmin}
                canReview={canReview}
                onEdit={openEditForm}
                onPing={handlePingDevice}
                onDelete={requestDelete}
                onConfirm={handleConfirm}
                onIgnore={handleIgnore}
                onSetHome={handleSetHome}
                onResume={handleResume}
                onApprove={handleApprove}
                onReject={handleReject}
                approvePending={approveMutation.isPending}
                rejectPending={rejectMutation.isPending}
                ignorePending={ignoreMutation.isPending}
                homePending={homeMutation.isPending}
                resumePending={resumeMutation.isPending}
              />
            </div>
          ))}
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[900px] text-xs text-right">
            <thead className="bg-gray-50 dark:bg-gray-700/40 text-gray-500 dark:text-gray-400">
              <tr>
                <th className="px-3 py-2.5 font-semibold">
                  <input type="checkbox" checked={allSelected}
                    onChange={() => setSelectedIds(allSelected ? [] : devices.map((d) => d.id))}
                    aria-label="تحديد كل الأجهزة المعروضة" className="w-3.5 h-3.5 accent-emerald-600 cursor-pointer" />
                </th>
                <SortableHeader field="name" label="الجهاز" sort={sort} onSort={handleSort} />
                <SortableHeader field="status" label="الحالة" sort={sort} onSort={handleSort} />
                <SortableHeader field="ip" label="IP" sort={sort} onSort={handleSort} />
                <SortableHeader field="mac" label="MAC" sort={sort} onSort={handleSort} />
                <th className="px-3 py-2.5 font-semibold">الشبكة</th>
                <th className="px-3 py-2.5 font-semibold">المصدر</th>
                <SortableHeader field="last_seen" label="آخر ظهور" sort={sort} onSort={handleSort} />
                <SortableHeader field="route" label="المسار" sort={sort} onSort={handleSort} />
                <th className="px-3 py-2.5 font-semibold">الوسوم</th>
                <th className="px-3 py-2.5 font-semibold">الإجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-700/50">
              {devices.map((d) => (
                <tr
                  key={d.id}
                  className="cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-700/30"
                  onClick={() => openDeviceDetails(d)}
                >
                  <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" checked={selectedIds.includes(d.id)} onChange={() => toggleSelected(d.id)}
                      aria-label={`تحديد ${d.name} للتصدير`} className="w-3.5 h-3.5 accent-emerald-600 cursor-pointer" />
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="font-bold text-gray-900 dark:text-white">{d.name}</div>
                    <div className="text-[10px] text-gray-400 dark:text-gray-500">{TYPE_LABELS[d.device_type]}{d.model ? ` · ${d.model}` : ''}</div>
                  </td>
                  <td className="px-3 py-2.5">
                    <StatusBadge size="sm" tone={toneForStatus(d.status)}>{STATUS_LABELS[d.status]}</StatusBadge>
                  </td>
                  <td className="px-3 py-2.5 font-mono tnum" dir="ltr">{d.ip_address || '—'}</td>
                  <td className="px-3 py-2.5 font-mono tnum text-gray-500 dark:text-gray-400" dir="ltr">{d.mac_address || '—'}</td>
                  <td className="px-3 py-2.5">{d.site_name || '—'}</td>
                  <td className="px-3 py-2.5">{DISCOVERY_BADGES[d.discovery_source]?.label || d.discovery_source || '—'}</td>
                  <td className="px-3 py-2.5">{d.last_seen ? new Date(d.last_seen).toLocaleString('ar-EG') : '—'}</td>
                  <td className="px-3 py-2.5">{d.route_name || '—'}</td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap gap-1">
                      {d.approval_status === 'pending' && <PendingBadge by={d.created_by_name} compact />}
                      {d.is_new && <NewBadge until={d.new_until} compact />}
                      {d.offline_since && (
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-red-50 text-red-700 ring-1 ring-red-600/20 dark:bg-red-500/10 dark:text-red-400 dark:ring-red-500/20">طفت اليوم</span>
                      )}
                      {d.maintenance_candidate && (
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-50 text-amber-700 ring-1 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/20">مرشح صيانة</span>
                      )}
                      {d.maintenance_at && (
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-50 text-amber-700 ring-1 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/20">صيانة مؤكدة</span>
                      )}
                      {d.is_home_device && (
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/20">منزلي</span>
                      )}
                      <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${externalCls(d.is_external_device)}`}>
                        {externalLabel(d.is_external_device)}
                      </span>
                      {d.approval_status !== 'pending' && !d.is_new && !d.offline_since && !d.maintenance_candidate && !d.maintenance_at && !d.is_home_device && <span className="text-gray-400">—</span>}
                    </div>
                  </td>
                  <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                    <DeviceActions
                      d={d}
                      isAdmin={isAdmin}
                      canReview={canReview}
                      onEdit={openEditForm}
                      onPing={handlePingDevice}
                      onDelete={requestDelete}
                      onConfirm={handleConfirm}
                      onIgnore={handleIgnore}
                      onSetHome={handleSetHome}
                      onResume={handleResume}
                      onApprove={handleApprove}
                      onReject={handleReject}
                      approvePending={approveMutation.isPending}
                      rejectPending={rejectMutation.isPending}
                      ignorePending={ignoreMutation.isPending}
                      homePending={homeMutation.isPending}
                      resumePending={resumeMutation.isPending}
                      inTable
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}

      {pagination?.total != null && devices.length > 0 && (
        <p className="text-center text-xs text-gray-500 dark:text-gray-400">
          عرض {devices.length} من {pagination.total} جهاز
        </p>
      )}

      {/* Add/Edit modal — portal إلى body حتى لا يتأثر بـ transform الحاوية عند التمرير */}
      {formTarget && createPortal(
        <DeviceFormModal
          device={formTarget === 'new' ? null : formTarget}
          onClose={() => setFormTarget(null)}
          canEdit={isAdmin || user?.role === 'technician'}
          onSaved={(saved) => {
            setFormTarget(null)
            setDetailsDevice(saved)
            toast('تم الحفظ — يمكنك الآن مشاركة بيانات الجهاز كـ PDF من تفاصيل الجهاز.', { icon: '📄' })
          }}
        />,
        document.body
      )}

      {/* FEATURE: نافذة النقل الجماعي */}
      {/* نقل جماعي إلى مسار */}
      {bulkOpen && createPortal(
        <div className="fixed inset-0 z-[1100] flex items-center justify-center p-3 bg-black/60 backdrop-blur-xs" role="dialog" aria-modal="true" aria-label="نقل الأجهزة إلى مسار">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-gray-800 border border-gray-100 dark:border-gray-700 shadow-2xl p-5 animate-fade-in-scale">
            <h3 className="font-bold text-gray-900 dark:text-white mb-1">نقل {selectedIds.length} جهاز إلى مسار</h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">اختر المسار الوجهة. اترك "بدون مسار" لفك الربط. سيتم ضبط الشبكة تلقائياً حسب المسار.</p>
            <select value={bulkRouteId} onChange={(e) => setBulkRouteId(e.target.value)} className="w-full px-3 py-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-primary/40">
              <option value="">بدون مسار / فك الربط</option>
              {allRoutes.map((r) => <option key={r.id} value={String(r.id)}>{r.name}{r.site_name ? ` — ${r.site_name}` : ''}</option>)}
            </select>
            <div className="flex gap-2 mt-5">
              <button type="button" onClick={() => bulkMutation.mutate()} disabled={bulkMutation.isPending}
                className="flex-1 py-2.5 rounded-xl text-sm font-bold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-60 transition-colors">
                {bulkMutation.isPending ? 'جارٍ النقل...' : 'تأكيد النقل'}
              </button>
              <button type="button" onClick={() => setBulkOpen(false)} className="px-4 py-2.5 rounded-xl text-sm font-bold border border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
                إلغاء
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* نقل جماعي إلى شبكة */}
      {bulkSiteOpen && createPortal(
        <div className="fixed inset-0 z-[1100] flex items-center justify-center p-3 bg-black/60 backdrop-blur-xs" role="dialog" aria-modal="true" aria-label="نقل الأجهزة إلى شبكة">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-gray-800 border border-gray-100 dark:border-gray-700 shadow-2xl p-5 animate-fade-in-scale">
            <h3 className="font-bold text-gray-900 dark:text-white mb-1">نقل {selectedIds.length} جهاز إلى شبكة</h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">اختر الشبكة الوجهة. إذا كان مسار الجهاز لا يتبع نفس الشبكة سيتم فك ربط المسار تلقائياً لتجنب التعارض.</p>
            <select value={bulkSiteId} onChange={(e) => setBulkSiteId(e.target.value)} className="w-full px-3 py-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-primary/40">
              <option value="">بدون شبكة / فك الربط</option>
              {sites.map((st) => <option key={st.id} value={String(st.id)}>{st.name}</option>)}
            </select>
            <div className="flex gap-2 mt-5">
              <button type="button" onClick={() => bulkSiteMutation.mutate()} disabled={bulkSiteMutation.isPending}
                className="flex-1 py-2.5 rounded-xl text-sm font-bold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-60 transition-colors">
                {bulkSiteMutation.isPending ? 'جارٍ النقل...' : 'تأكيد النقل'}
              </button>
              <button type="button" onClick={() => setBulkSiteOpen(false)} className="px-4 py-2.5 rounded-xl text-sm font-bold border border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
                إلغاء
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Details drawer — portal إلى body: fixed يبقى مرتبطاً بالشاشة لا بعنصر الصفحة الممرَّر */}
      {detailsDevice && createPortal(
        <DeviceDetails
          device={detailsDevice}
          onClose={() => setDetailsDevice(null)}
          isAdmin={isAdmin}
          canReview={canReview}
          onApprove={() => handleApprove(detailsDevice)}
          onReject={() => handleReject(detailsDevice)}
          approvePending={approveMutation.isPending}
          rejectPending={rejectMutation.isPending}
          onEdit={async () => {
            const base = detailsDevice;
            setDetailsDevice(null);
            try {
              const res = await devicesApi.get(base.id);
              setFormTarget(res?.data || base);
            } catch {
              setFormTarget(base);
            }
          }}
          onPing={handlePingDevice}
          onConfirm={() => handleConfirm(detailsDevice)}
          confirming={confirmMutation.isPending}
          onIgnore={() => handleIgnore(detailsDevice)}
          ignorePending={ignoreMutation.isPending}
          onSetHome={handleSetHome}
          onResume={handleResume}
          homePending={homeMutation.isPending}
          resumePending={resumeMutation.isPending}
          onSetExternal={handleSetExternal}
          externalPending={externalMutation.isPending}
          onDelete={() => requestDelete(detailsDevice)}
          onExportPdf={(dev) => {
            const d = dev;
            const rows = [
              ['الاسم', d.name], ['رقم الجهاز', d.device_number || '-'], ['رقم الشبكة الظاهرة', d.visible_network_number || '-'],
              ['اسم العميل', d.customer_name || '-'], ['تلفون العميل', d.customer_phone || '-'], ['الشبكة', d.site_name || '-'],
              ['المسار', d.route_name || 'بدون مسار / غير مصنف'], ['النوع', TYPE_LABELS[d.device_type] || d.device_type || '-'],
              ['الموديل / نوع المعدة', d.model || '-'], ['مصنع المعدة', d.manufacturer || '-'],
              ['عنوان MAC', d.mac_address || '-'], ['عنوان IP', d.ip_address || '-'], ['اسم الجهاز على الشبكة', d.hostname || '-'],
              ['مصدر الاكتشاف', DISCOVERY_BADGES[d.discovery_source]?.label || d.discovery_source || '-'], ['المنفذ', d.interface_name || '-'],
              ['اكتُشف عبر الجهاز', d.discovered_from || '-'], ['الحالة', STATUS_LABELS[d.status] || d.status || '-'],
              ['الموافقة', d.approval_status === 'pending' ? 'بانتظار الموافقة' : 'موافق عليه'], ['الصيانة', d.maintenance_at ? 'قيد الصيانة' : 'لا'],
              ['تصنيف منزلي', d.is_home_device ? 'منزلي' : 'لا'], ['تصنيف خارجي', d.is_external_device ? 'خارجي' : 'لا'],
              ['خط العرض', d.location_lat ?? '-'], ['خط الطول', d.location_lng ?? '-'], ['مصدر الإحداثيات', SOURCE_BADGES[d.coordinate_source]?.label || d.coordinate_source || '-'],
              ['العنوان', d.location_address || '-'], ['تاريخ التركيب', d.installed_at || '-'], ['أول ظهور', d.first_seen_at ? new Date(d.first_seen_at).toLocaleString('ar-SA') : (d.neighbor_matched_at ? new Date(d.neighbor_matched_at).toLocaleString('ar-SA') : (d.created_at ? new Date(d.created_at).toLocaleString('ar-SA') : '-'))], ['آخر ظهور', d.last_seen ? new Date(d.last_seen).toLocaleString('ar-SA') : '-'],
            ];
            const ok = downloadDevicePDF({ device: d, meta: rows.map(([label, value]) => ({ label, value })) });
            if (!ok) toast.error('تعذر فتح نافذة التصدير (تحقق من مانع النوافذ المنبثقة)');
          }}
        />,
        document.body
      )}
      </>)}

      {/* FEATURE: نافذة تأكيد موحّدة لكل عمليات الحذف والتحويل */}
      <ConfirmDialog
        open={!!confirmDialog}
        title={confirmDialog?.title}
        message={confirmDialog?.message}
        details={confirmDialog?.details || []}
        confirmLabel={confirmDialog?.confirmLabel}
        tone={confirmDialog?.tone}
        busy={deleteMutation.isPending || confirmMutation.isPending || homeMutation.isPending || resumeMutation.isPending}
        onClose={() => setConfirmDialog(null)}
        onConfirm={confirmDialog?.run}
      />
    </div>
  )
}

/** FEATURE: المسارات المرتبطة بالجهاز — العتبة، حالة التأكيد وسجل التنبيهات */
function DeviceRoutePanel({ device }) {
  const [openAlerts, setOpenAlerts] = useState(null)
  const { data } = useQuery({
    queryKey: ['network-routes', { site_id: device.site_id }],
    queryFn: () => networkRoutesApi.getAll(device.site_id ? { site_id: device.site_id } : {}),
    enabled: device.site_id != null,
  })
  const routes = Array.isArray(data?.data) ? data.data : []
  const { data: alertsData } = useQuery({
    queryKey: ['network-route-alerts', openAlerts],
    queryFn: () => networkRoutesApi.getAlerts(openAlerts, 20),
    enabled: openAlerts != null,
  })
  const alerts = Array.isArray(alertsData?.data) ? alertsData.data : []

  if (routes.length === 0) return null
  return (
    <div className="space-y-2">
      <h3 className="text-xs font-bold text-gray-500 dark:text-gray-400 flex items-center gap-1.5">
        <GitBranch size={13} /> مسارات الشبكة المرتبطة
      </h3>
      {routes.map((r) => {
        const conf = r.confirmation || {}
        return (
          <div key={r.id} className="p-2.5 sm:p-3 rounded-xl border border-gray-100 dark:border-gray-700/50 bg-gray-50/60 dark:bg-gray-800/40">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] sm:text-xs font-bold text-gray-800 dark:text-gray-100 break-words">{r.name}</span>
              <span className="text-[9px] sm:text-[10px] px-1.5 py-0.5 rounded-full bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-200 whitespace-nowrap">
                عتبة {r.outage_threshold_pct}%
              </span>
            </div>
            <p className={`text-[10px] sm:text-[11px] mt-1.5 ${conf.confirmed ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
              {conf.confirmed
                ? `الحالة مؤكدة: ${r.status === 'healthy' ? 'صحيح' : r.status === 'partial_outage' ? 'انقطاع جزئي' : 'سقوط كامل'}`
                : `قيد التأكيد — ${conf.hits}/${conf.required_hits} دورات · ${conf.required_seconds} ثانية`}
            </p>
            <button
              onClick={() => setOpenAlerts(openAlerts === r.id ? null : r.id)}
              className="mt-1.5 sm:mt-2 flex items-center gap-1 text-[10px] sm:text-[11px] font-medium text-primary hover:underline"
            >
              <Bell size={11} /> سجل التنبيهات ({r.alert_count || 0})
            </button>
            {openAlerts === r.id && (
              <div className="mt-2 space-y-1.5 border-t border-gray-200 dark:border-gray-700 pt-2">
                {alerts.length === 0 ? (
                  <p className="text-[11px] text-gray-400">لا توجد تنبيهات</p>
                ) : alerts.map((a) => (
                  <p key={a.id} className="text-[11px] text-gray-600 dark:text-gray-300 leading-relaxed">
                    • {a.message}
                  </p>
                ))}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

/** لوحة تفاصيل الجهاز — كل بيانات الجهاز + قراءة الموارد الحية */
function DeviceDetails({ device: d, onClose, isAdmin, canReview, onEdit, onConfirm, confirming, onIgnore, ignorePending, onSetHome, onResume, homePending, resumePending, onSetExternal, externalPending, onApprove, onReject, approvePending, rejectPending, onDelete, onExportPdf, onPing }) {
  const navigate = useNavigate()

  const rows = [
    ['النوع', TYPE_LABELS[d.device_type]],
    ['رقم الجهاز', d.device_number || '—'],
    ['رقم الشبكة الظاهرة', d.visible_network_number || '—'],
    ['اسم العميل الرباعي', d.customer_name || '—'],
    ['تلفون العميل', d.customer_phone || '—'],
    ['الشبكة', d.site_name || '—'],
    ['المسار', d.route_name || 'بدون مسار / غير مصنّف'],
    ['الموديل / نوع القطعة', d.model || '—'],
    ['الشركة المصنّعة', d.manufacturer || '—'],
    ['عنوان MAC', d.mac_address || '—'],
    ['عنوان IP', d.ip_address || '—'],
    // FEATURE: بيانات الاكتشاف من MikroTik
    ['اسم الجهاز على الشبكة', d.hostname || '—'],
    ['مصدر الاكتشاف', DISCOVERY_BADGES[d.discovery_source]?.label || '—'],
    ['الواجهة', d.interface_name || '—'],
    ['مكتشف عبر الراوتر', d.discovered_from || '—'],
    ['الحالة', STATUS_LABELS[d.status]],
    ['الموافقة', d.approval_status === 'pending' ? `بانتظار الموافقة${d.created_by_name ? ` — أضافه ${d.created_by_name}` : ''}` : 'موافق عليه'],
    ['الصيانة', d.maintenance_at ? 'قيد الصيانة' : 'لا'],
    ['تصنيف منزلي', d.is_home_device ? 'نعم (مستثنى من الصيانة الميدانية)' : 'لا'],
    ['تصنيف الجهاز', externalLabel(d.is_external_device)],
    ['تاريخ التركيب', d.installed_at ? new Date(d.installed_at).toLocaleDateString('ar-SA') : '—'],
    ['الفني المركّب', d.installed_by_name || '—'],
    ['مصدر الإحداثية', SOURCE_BADGES[d.coordinate_source]?.label || '—'],
    ['العنوان', d.location_address || '—'],
    ['حالة المطابقة', d.neighbor_matched_at ? 'مُطابق مع MikroTik Neighbors' : (d.is_pre_provisioned ? 'محضّر — بانتظار أول ظهور في Neighbors' : '—')],
    ['دقة الموقع', d.gps_accuracy != null ? `±${Math.round(d.gps_accuracy)} متر` : '—'],
    ['آخر SSID', d.last_ssid || '—'],
    ['أول ظهور', d.first_seen_at ? new Date(d.first_seen_at).toLocaleString('ar-EG') : (d.neighbor_matched_at ? new Date(d.neighbor_matched_at).toLocaleString('ar-EG') : (d.created_at ? new Date(d.created_at).toLocaleString('ar-EG') : '—'))],
        ['آخر ظهور', d.last_seen ? new Date(d.last_seen).toLocaleString('ar-EG') : '—'],
    ['آخر تحديث اكتشاف', d.discovery_updated_at ? new Date(d.discovery_updated_at).toLocaleString('ar-EG') : '—'],
    ['ملاحظات', d.notes || '—'],
  ]

  return (
    <div className="fixed inset-0 z-[1000] flex" role="dialog" aria-modal="true" aria-label={`تفاصيل ${d.name}`}>
      <div className="absolute inset-0 bg-black/50 modal-backdrop" onClick={onClose} />
      <div className="relative mr-auto h-full w-full max-w-md bg-white dark:bg-gray-800 shadow-2xl overflow-y-auto animate-fade-in">
        <div className="sticky top-0 bg-white dark:bg-gray-800 border-b border-gray-100 dark:border-gray-700/50 px-5 py-4 flex items-center justify-between z-10">
          <h2 className="font-bold text-gray-900 dark:text-white truncate">{d.name}</h2>
          <button onClick={onClose} aria-label="إغلاق" className="p-2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors text-lg font-bold">×</button>
        </div>

        <div className="p-5 space-y-5">
          {/* Status chips */}
          <div className="flex flex-wrap gap-2">
            <StatusBadge size="pill" tone={toneForStatus(d.status)}>{STATUS_LABELS[d.status]}</StatusBadge>
            {d.approval_status === 'pending' && <PendingBadge by={d.created_by_name} />}
            {d.is_new && <NewBadge until={d.new_until} />}
            {d.maintenance_at && (
              <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-700 ring-1 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/20">
                قيد الصيانة
              </span>
            )}
            {d.is_home_device && (
              <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/20">
                منزلي — مستثنى من الصيانة الميدانية
              </span>
            )}
            <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${externalCls(d.is_external_device)}`}>
              {externalLabel(d.is_external_device)}
            </span>
            {d.coordinate_source && (
              <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${SOURCE_BADGES[d.coordinate_source]?.cls}`}>
                موقع: {SOURCE_BADGES[d.coordinate_source]?.label}
              </span>
            )}
          </div>

          {/* IP في الأعلى + فتح في المتصفح (زر الفتح للإدارة/الدعم فقط، لا يظهر للفني) */}
          {d.ip_address && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] text-gray-500 dark:text-gray-400">IP:</span>
              <span className="px-2.5 py-1.5 rounded-lg text-xs font-mono bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-100 border border-gray-200 dark:border-gray-600" dir="ltr">{d.ip_address}</span>
              {(isAdmin || canReview) && (
                <button
                  onClick={() => openDeviceInBrowser(d)}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold bg-blue-600 text-white hover:bg-blue-700 transition-colors"
                  title="فتح واجهة الجهاز في المتصفح"
                >
                  <ExternalLink size={13} /> فتح في المتصفح
                </button>
              )}
              {(isAdmin || canReview) && (
                <button
                  onClick={() => onPing && onPing(d)}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold bg-purple-600 text-white hover:bg-purple-700 transition-colors"
                  title="نبض هذا الجهاز من الراوتر (Winbox-like) — Admin/Support"
                >
                  <Activity size={13} /> نبض / Ping
                </button>
              )}
            </div>
          )}

          {/* All fields */}
          <dl className="space-y-0 divide-y divide-gray-100 dark:divide-gray-700/50">
            {rows.map(([k, v]) => (
              <div key={k} className="flex items-start justify-between gap-3 py-2.5">
                <dt className="text-xs text-gray-400 dark:text-gray-500 flex-shrink-0">{k}</dt>
                <dd className="text-xs font-medium text-gray-800 dark:text-gray-100 text-left" dir={/[A-F0-9:.]/.test(String(v)) && k !== 'الحالة' ? 'ltr' : undefined}>{v}</dd>
              </div>
            ))}
          </dl>

          {/* FEATURE: مسارات الشبكة — العتبة، التأكيد وسجل التنبيهات المرتبطة */}
          <DeviceRoutePanel device={d} />

          {/* Location links */}
          {d.location_lat != null && (
            <div className="space-y-2">
              <button
                onClick={() => navigate('/map-points', { state: { focusDeviceId: d.id } })}
                className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl text-sm font-medium text-primary hover:bg-blue-50 dark:hover:bg-blue-500/10 transition-colors border border-gray-200 dark:border-gray-600"
              >
                <Satellite size={15} /> عرض على خريطة النظام
              </button>
              <a
                href={`https://www.openstreetmap.org/?mlat=${d.location_lat}&mlon=${d.location_lng}#map=17/${d.location_lat}/${d.location_lng}`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl text-sm font-medium text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors border border-gray-200 dark:border-gray-600"
              >
                <MapPin size={15} /> فتح في OpenStreetMap الخارجية
              </a>
            </div>
          )}

          {/* FEATURE: عرض الصور المرفقة — صورة الجهاز / هوية العميل بعد الحفظ */}

          {(d.device_photo_data || d.customer_id_photo_data) && (
            <div className="space-y-2">
              {d.device_photo_data && (
                <div>
                  <p className="text-xs font-bold text-gray-500 dark:text-gray-400 mb-1.5">صورة الجهاز</p>
                  <img src={d.device_photo_data} alt="صورة الجهاز" className="w-full h-40 object-cover rounded-xl border border-gray-200 dark:border-gray-700 bg-white" />
                </div>
              )}
              {d.customer_id_photo_data && (
                <div>
                  <p className="text-xs font-bold text-gray-500 dark:text-gray-400 mb-1.5">صورة هوية العميل</p>
                  <img src={d.customer_id_photo_data} alt="صورة هوية العميل" className="w-full h-40 object-cover rounded-xl border border-gray-200 dark:border-gray-700 bg-white" />
                </div>
              )}
            </div>
          )}

          {/* FEATURE: موافقة المدير/الدعم على جهاز أضافه فني */}
          {/* تصدير / مشاركة PDF */}
          {onExportPdf && (
            <button
              onClick={() => onExportPdf(d)}
              className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl text-sm font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors border border-gray-200 dark:border-gray-600"
            >
              <FileText size={15} /> مشاركة / حفظ بيانات الجهاز PDF
            </button>
          )}

          {canReview && d.approval_status === 'pending' && (
            <div className="flex gap-2 flex-wrap pt-2 border-t border-gray-100 dark:border-gray-700/50">
              <button
                onClick={onApprove}
                disabled={approvePending}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium bg-emerald-500 text-white hover:opacity-90 transition-opacity disabled:opacity-60"
              >
                <CheckCircle2 size={14} /> موافقة على الجهاز
              </button>
              <button
                onClick={onReject}
                disabled={rejectPending}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium text-red-500 border border-red-200 dark:border-red-500/30 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors disabled:opacity-60"
              >
                <Ban size={14} /> رفض وحذف
              </button>
            </div>
          )}

          {/* Admin actions */}
          {isAdmin && d.approval_status !== 'pending' && (
            <div className="flex gap-2 flex-wrap pt-2 border-t border-gray-100 dark:border-gray-700/50">
              {/* FEATURE: قسم الصيانة — كل إجراءات المرشح/الإتمام/التصنيف المنزلي في مكان واحد */}
              {(d.maintenance_candidate || d.maintenance_at) && (
                <div className="w-full flex items-center gap-1.5 text-xs font-bold text-amber-600 dark:text-amber-400">
                  <Wrench size={13} /> قسم الصيانة
                </div>
              )}
              {d.maintenance_candidate && (
                <>
                  <button
                    onClick={onConfirm}
                    disabled={confirming}
                    className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium bg-amber-500 text-white hover:opacity-90 transition-opacity disabled:opacity-60"
                  >
                    <Wrench size={14} /> تأكيد الصيانة
                  </button>
                  <button
                    onClick={() => onSetHome(d, true)}
                    disabled={homePending}
                    className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium bg-emerald-500 text-white hover:opacity-90 transition-opacity disabled:opacity-60"
                    title="مستثنى من الصيانة الميدانية — يختفي من قائمة المرشحين"
                  >
                    <Home size={14} /> تعيين منزلي
                  </button>
                  <button
                    onClick={onIgnore}
                    disabled={ignorePending}
                    className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium text-gray-600 border border-gray-200 dark:border-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors disabled:opacity-60"
                    title="تجاهل طلب الصيانة لهذا الانقطاع — تختفي الأزرار ويعودان عند انقطاع جديد، بدون تغيير حالة الاتصال"
                  >
                    <Ban size={14} /> تجاهل
                  </button>
                </>
              )}
              {d.maintenance_at && (
                <button
                  onClick={() => onResume(d)}
                  disabled={resumePending}
                  className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium bg-blue-500 text-white hover:opacity-90 transition-opacity disabled:opacity-60"
                  title="ينهي الصيانة ويجعل الجهاز متصلاً — أي انقطاع لاحق يعيد طلب تأكيد الصيانة أو التعيين المنزلي"
                >
                  <CheckCircle2 size={14} /> تحويل إلى نشط (إتمام الصيانة)
                </button>
              )}
              {d.is_home_device && !d.maintenance_candidate && (
                <button
                  onClick={() => onSetHome(d, false)}
                  disabled={homePending}
                  className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium text-emerald-600 border border-emerald-200 dark:border-emerald-500/30 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 transition-colors disabled:opacity-60"
                >
                  <Home size={14} /> إلغاء المنزلي
                </button>
              )}
              {isAdmin && (
                <button
                  onClick={() => onSetExternal(d, d.is_external_device !== true)}
                  disabled={externalPending}
                  className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium border transition-colors disabled:opacity-60 ${
                    d.is_external_device === true
                      ? 'text-gray-600 border-gray-200 dark:border-gray-500/30 hover:bg-gray-50 dark:hover:bg-gray-500/10'
                      : 'text-orange-600 border-orange-200 dark:border-orange-500/30 hover:bg-orange-50 dark:hover:bg-orange-500/10'
                  }`}
                  title={d.is_external_device === true ? 'إزالة تصنيف الجهاز الخارجي' : 'تعيين الجهاز كخارجي'}
                >
                  <MapPin size={14} /> {d.is_external_device === true ? 'إزالة الخارجي' : 'تعيين خارجي'}
                </button>
              )}
              <button onClick={onEdit} className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium bg-primary text-white hover:opacity-90 transition-opacity">
                <Pencil size={14} /> تعديل
              </button>
              <button onClick={onDelete} className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium text-red-500 border border-red-200 dark:border-red-500/30 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors">
                <Trash2 size={14} /> حذف
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
