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
import { TYPE_LABELS, STATUS_LABELS, externalLabel, externalCls, SOURCE_BADGES, DISCOVERY_BADGES, DEVICE_FILTER_OPTIONS, INTERVAL_FALLBACK, SORT_OPTIONS, NewBadge, PendingBadge } from './DeviceBadges'
import { SortableHeader, DeviceActions } from './DeviceActions'
import DeviceDetails from './DeviceDetails'
import DeviceCards from './DeviceCards'
import DeviceTable from './DeviceTable'
import Toolbar from './Toolbar'
import FiltersBar from './FiltersBar'
import BulkActions from './BulkActions'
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
      <Toolbar disc={disc} isAdmin={isAdmin} settingsMutation={settingsMutation} onlineCount={onlineCount} offlineCount={offlineCount} deviceFilter={deviceFilter} setDeviceFilter={setDeviceFilter} monthlyInstallsCount={monthlyInstallsCount} canReview={canReview} pendingApprovalCount={pendingApprovalCount} syncMutation={syncMutation} devices={devices} selectedIds={selectedIds} pdfMenuOpen={pdfMenuOpen} setPdfMenuOpen={setPdfMenuOpen} setSelectMenuOpen={setSelectMenuOpen} setBulkMenuOpen={setBulkMenuOpen} exportDevicesPdf={exportDevicesPdf} exportAllPdfPending={exportAllPdfPending} user={user} setFormTarget={setFormTarget} />

      <FiltersBar search={search} setSearch={setSearch} deviceFilter={deviceFilter} setDeviceFilter={setDeviceFilter} routeFilter={routeFilter} setRouteFilter={setRouteFilter} branchFilter={branchFilter} setBranchFilter={setBranchFilter} branches={branches} visibleRoutes={visibleRoutes} statusFilter={statusFilter} setStatusFilter={setStatusFilter} typeFilter={typeFilter} setTypeFilter={setTypeFilter} sourceFilter={sourceFilter} setSourceFilter={setSourceFilter} sort={sort} setSort={setSort} toggleSortDir={toggleSortDir} viewMode={viewMode} changeViewMode={changeViewMode} activeFilters={activeFilters} selectedIds={selectedIds} bulkAssignBranchMutation={bulkAssignBranchMutation} unassignedCount={unassignedCount} selectedSiteId={selectedSiteId} isMobile={isMobile} />

      <BulkActions devices={devices} selectedIds={selectedIds} someSelected={someSelected} selectMenuOpen={selectMenuOpen} setSelectMenuOpen={setSelectMenuOpen} bulkMenuOpen={bulkMenuOpen} setBulkMenuOpen={setBulkMenuOpen} setPdfMenuOpen={setPdfMenuOpen} selectAllCurrent={selectAllCurrent} invertSelection={invertSelection} clearSelection={clearSelection} isAdmin={isAdmin} setBulkRouteId={setBulkRouteId} setBulkOpen={setBulkOpen} setBulkSiteId={setBulkSiteId} setBulkSiteOpen={setBulkSiteOpen} bulkSetHomeMutation={bulkSetHomeMutation} bulkSetExternalMutation={bulkSetExternalMutation} bulkMergeMutation={bulkMergeMutation} bulkAssignBranchMutation={bulkAssignBranchMutation} bulkSetReviewMutation={bulkSetReviewMutation} bulkDeleteMutation={bulkDeleteMutation} branchFilter={branchFilter} setConfirmDialog={setConfirmDialog} exportDevicesPdf={exportDevicesPdf} />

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
        <DeviceCards devices={devices} selectedIds={selectedIds} toggleSelected={toggleSelected} openDeviceDetails={openDeviceDetails} isAdmin={isAdmin} canReview={canReview} openEditForm={openEditForm} handlePingDevice={handlePingDevice} requestDelete={requestDelete} handleConfirm={handleConfirm} handleIgnore={handleIgnore} handleSetHome={handleSetHome} handleResume={handleResume} handleApprove={handleApprove} handleReject={handleReject} approveMutation={approveMutation} rejectMutation={rejectMutation} ignoreMutation={ignoreMutation} homeMutation={homeMutation} resumeMutation={resumeMutation} />
      ) : (
        <DeviceTable devices={devices} sort={sort} handleSort={handleSort} allSelected={allSelected} selectedIds={selectedIds} toggleSelected={toggleSelected} openDeviceDetails={openDeviceDetails} isAdmin={isAdmin} canReview={canReview} openEditForm={openEditForm} handlePingDevice={handlePingDevice} requestDelete={requestDelete} handleConfirm={handleConfirm} handleIgnore={handleIgnore} handleSetHome={handleSetHome} handleResume={handleResume} handleApprove={handleApprove} handleReject={handleReject} approveMutation={approveMutation} rejectMutation={rejectMutation} ignoreMutation={ignoreMutation} homeMutation={homeMutation} resumeMutation={resumeMutation} />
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

