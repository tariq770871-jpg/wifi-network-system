import { useState, useRef, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useLocation, useNavigate } from 'react-router-dom'
import { mapPointsApi } from '../../services/mapPoints.service'
import { devicesApi } from '../../services/devices.service'
import { mapTilesApi } from '../../services/mapTiles.service'
import { useAuthStore } from '../../hooks/useAuth'
import { useSiteStore } from '../../hooks/useSiteStore'
import useFocusTrap from '../../hooks/useFocusTrap'
import { useMapStartupView } from '../../hooks/useMapStartupView'
import { MapContainer, Marker, Popup, useMapEvents, useMap } from 'react-leaflet'
import { Check, X, MapPin, Clock, Loader2, Inbox, Map, Plus, Router, Wifi, Download, Crosshair, Pencil, Trash2 } from 'lucide-react'
import toast from 'react-hot-toast'
import L from '../../lib/leaflet-setup'
import { LocateControl, LayerToggle, FullscreenControl, AddDeviceControl, MapViewportSaver } from '../../components/MapControls'
import ConfirmDialog from '../../components/ConfirmDialog'
import MapPointsMap from './MapPointsMap'
import MapPointsList, { POINT_STATUS_LABELS as statusLabels } from './MapPointsList'
import PointModals from './PointModals'
import SignalCaptureModal from './SignalCaptureModal'
import { signalApi } from '../../services/signal.service'
import { TYPE_LABELS } from './mapPointIcons'
import StatusBadge, { toneForStatus } from '../../components/StatusBadge'
import { ListSkeleton } from '../../components/Skeleton'


export default function MapPointsPage() {
  const { user } = useAuthStore()
  const canReview = user?.role === 'admin' || user?.role === 'support'
  const canCreateDevice = user?.role === 'admin' // الأجهزة: الكتابة للمدير (مفروضة في الخلفية)
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()
  // أولوية الفتح: GPS الحساب ← آخر إحداثية للحساب ← الافتراضي (يُنتظر قبل إنشاء الخريطة)
  const startupView = useMapStartupView()

  const [filter, setFilter] = useState('')
  const [addMode, setAddMode] = useState(false)
  const [newPoint, setNewPoint] = useState(null)
  const [name, setName] = useState('')
  const [note, setNote] = useState('')
  const [saveKind, setSaveKind] = useState('point')     // نقطة / جهاز / مقترح إحداثية لجهاز
  const [deviceType, setDeviceType] = useState('router')
  const [suggestDeviceId, setSuggestDeviceId] = useState('')
  // FEATURE: شبكة الخريطة واحدة — تُقرأ من المبدّل العام في الهيدر (بلا مخيّر ثانٍ داخل الصفحة)
  const { selectedSiteId: globalSiteId } = useSiteStore()
  const siteFilter = globalSiteId !== 'all' ? Number(globalSiteId) : null
  // طبقات الخريطة — مزامنة تبويب الخريطة مع تبويب الأجهزة
  const [showDevices, setShowDevices] = useState(true)
  const [showApproved, setShowApproved] = useState(true)
  const [showPending, setShowPending] = useState(true)
  const [signalCapture, setSignalCapture] = useState(false)
  const [signalPoint, setSignalPoint] = useState(null)
  const [showHeatmap, setShowHeatmap] = useState(false)
  const [focusedDeviceId, setFocusedDeviceId] = useState(null)
  // محرّر الإحداثية: جهاز رسمي (مدير فقط) أو نقطة/مقترح (الصاحب إن كان معلّقاً)
  const [coordEditor, setCoordEditor] = useState(null)
  const [editorLat, setEditorLat] = useState('')
  const [editorLng, setEditorLng] = useState('')
  const [confirmDialog, setConfirmDialog] = useState(null)
  const newPointDialogRef = useFocusTrap(!!newPoint, { onClose: () => setNewPoint(null) })
  const coordDialogRef = useFocusTrap(!!coordEditor, { onClose: () => setCoordEditor(null) })

  // القدوم من تفاصيل الجهاز ("عرض على خريطة النظام") → تحليق للجهاز وفتح popup
  useEffect(() => {
    const fid = location.state?.focusDeviceId
    if (fid != null) {
      setFocusedDeviceId(fid)
      setShowDevices(true)
      navigate('/map-points', { replace: true, state: {} })
    }
  }, [location.state, navigate])

  // FEATURE: رابط بطاقة الداشبورد (?status=pending) يفتح قائمة الانتظار مبدئيًا
  useEffect(() => {
    const s = new URLSearchParams(location.search).get('status')
    if (['pending', 'approved', 'rejected'].includes(s || '')) {
      setFilter(s)
      setShowPending(true)
    }
  }, [location.search])

  // جسر آمن بين popup الخريطة وتنقل React Router (داخل leaflet popup لا يصل سياق الراوتر بسهولة)
  useEffect(() => {
    window.__openDeviceDetails = (id) => navigate('/devices', { state: { focusDeviceId: id } })
    return () => { delete window.__openDeviceDetails }
  }, [navigate])

  const { data, isLoading } = useQuery({
    // FEATURE: نجلب كل النقاط عبر الصفحات (السقف الخلفي 100/صفحة كان يقصّ الصامت ما بعد المائة)
    queryKey: ['map-points', 'all'],
    queryFn: async () => {
      const first = await mapPointsApi.getAll({ page: 1, limit: 100 })
      const total = first?.data?.pagination?.total || 0
      const pages = Math.ceil(total / 100)
      if (!pages || pages <= 1) return first
      const rest = await Promise.all(
        Array.from({ length: pages - 1 }, (_, i) => mapPointsApi.getAll({ page: i + 2, limit: 100 }))
      )
      return {
        ...first,
        data: {
          items: [...(first.data?.items || []), ...rest.flatMap((r) => r?.data?.items || [])],
          pagination: first.data?.pagination,
        },
      }
    },
  })

  // مزامنة: الأجهزة ذات الموقع تُرسم على الخريطة (نفس بيانات تبويب الأجهزة والشبكة المختارة أعلى الشاشة)
  const { data: devicesData } = useQuery({
    queryKey: ['devices-map', siteFilter],
    queryFn: () => devicesApi.list({
      has_location: true,
      limit: 500,
      ...(siteFilter ? { site_id: siteFilter } : {}),
    }),
  })
  const devices = Array.isArray(devicesData?.data?.items) ? devicesData.data.items : []

  // كل الأجهزة (حتى بلا إحداثية) — قائمة اختيار مقترح الإحداثية، محدودة بالشبكة نفسها
  const { data: allDevicesData } = useQuery({
    queryKey: ['devices-select', siteFilter],
    queryFn: () => devicesApi.list({
      limit: 500,
      ...(siteFilter ? { site_id: siteFilter } : {}),
    }),
  })
  const selectableDevices = Array.isArray(allDevicesData?.data?.items) ? allDevicesData.data.items : []

  const { data: heatmapData } = useQuery({
    queryKey: ['signal-heatmap', showHeatmap],
    queryFn: () => signalApi.getHeatmap({ grid_size: 0.002 }).then((r) => r.data),
    enabled: showHeatmap,
  })
  const heatCells = Array.isArray(heatmapData) ? heatmapData : (heatmapData?.cells || heatmapData?.rows || [])
  const { data: coverageData } = useQuery({
    queryKey: ['signal-coverage', showHeatmap],
    queryFn: () => signalApi.getCoverage().then((r) => r.data),
    enabled: showHeatmap,
  })

  // إبطال موحّد لأي تغيير — كل التبويبات تنعكس فوراً
  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['map-points'] })
    queryClient.invalidateQueries({ queryKey: ['devices'] })
    queryClient.invalidateQueries({ queryKey: ['devices-map'] })
    queryClient.invalidateQueries({ queryKey: ['devices-select'] })
    queryClient.invalidateQueries({ queryKey: ['dashboard'] })
  }

  const reviewMutation = useMutation({
    mutationFn: ({ id, status }) => mapPointsApi.review(id, status),
    onSuccess: (resp) => {
      invalidateAll() // الاعتماد يغير عدّادات الداشبورد أيضاً
      toast.success(resp?.message || 'تمت المراجعة بنجاح')
    },
    onError: (err) => toast.error(err.response?.data?.error || 'حدث خطأ'),
  })

  const cacheAllMutation = useMutation({
    mutationFn: () => mapTilesApi.cacheAll(),
    onSuccess: (resp) => toast.success(resp?.message || 'تم تحديث كاش الخريطة'),
    onError: (err) => toast.error(err.response?.data?.error || 'تعذّر تحديث كاش الخريطة'),
  })

  const recordSignalMutation = useMutation({
    mutationFn: (payload) => signalApi.recordReading(payload),
    onSuccess: () => {
      toast.success('تم تسجيل قراءة الإشارة')
      setSignalPoint(null)
      queryClient.invalidateQueries({ queryKey: ['signal-heatmap'] })
      queryClient.invalidateQueries({ queryKey: ['signal-coverage'] })
    },
    onError: (err) => toast.error(err.response?.data?.error || 'فشل تسجيل القراءة'),
  })

  const createPointMutation = useMutation({
    mutationFn: (payload) => mapPointsApi.create(payload),
    onSuccess: (resp) => {
      invalidateAll()
      toast.success(resp?.message || 'تمت إضافة النقطة — بانتظار موافقة المدير ثم تظهر على الخريطة')
      resetModal()
    },
    onError: (err) => toast.error(err.response?.data?.error || 'حدث خطأ أثناء الإضافة'),
  })

  const createDeviceMutation = useMutation({
    mutationFn: (payload) => devicesApi.create(payload),
    onSuccess: () => {
      invalidateAll()
      toast.success('تمت إضافة الجهاز — يظهر الآن في تبويب الأجهزة وعلى الخريطة والداشبورد', { duration: 5000 })
      resetModal()
    },
    onError: (err) => toast.error(err.response?.data?.error || 'حدث خطأ أثناء إضافة الجهاز'),
  })

  // تعديل إحداثية جهاز رسمي أو نقطة/مقترح معلّق
  const saveCoordsMutation = useMutation({
    mutationFn: ({ kind, id, lat, lng }) => kind === 'device'
      ? devicesApi.update(id, { location_lat: lat, location_lng: lng, coordinate_source: 'manual' })
      : mapPointsApi.update(id, { location_lat: lat, location_lng: lng }),
    onSuccess: (resp, vars) => {
      invalidateAll()
      setCoordEditor(null)
      toast.success(resp?.message || (vars.kind === 'device' ? 'تم تعديل إحداثية الجهاز' : 'تم تعديل الإحداثية'))
    },
    onError: (err) => toast.error(err.response?.data?.error || 'تعذّر تعديل الإحداثية'),
  })

  // حذف الإحداثية: إفراغ حقول الجهاز أو حذف النقطة/المقترح
  const deleteCoordsMutation = useMutation({
    mutationFn: ({ kind, id }) => kind === 'device'
      ? devicesApi.update(id, { location_lat: null, location_lng: null, coordinate_source: null })
      : mapPointsApi.delete(id),
    onSuccess: (resp, vars) => {
      invalidateAll()
      setCoordEditor(null)
      toast.success(resp?.message || (vars.kind === 'device' ? 'تم حذف إحداثية الجهاز' : 'تم الحذف'))
    },
    onError: (err) => toast.error(err.response?.data?.error || 'تعذّر الحذف'),
  })

  const openDeviceEditor = (device) => {
    setCoordEditor({ kind: 'device', id: device.id, label: device.name })
    setEditorLat(String(device.location_lat))
    setEditorLng(String(device.location_lng))
  }

  const openPointEditor = (point) => {
    setCoordEditor({ kind: 'point', id: point.id, label: point.name })
    setEditorLat(String(point.location_lat))
    setEditorLng(String(point.location_lng))
  }

  const deleteDeviceCoords = (device) => setConfirmDialog({
    title: 'حذف إحداثية الجهاز؟',
    message: `ستُحذف إحداثية الجهاز «${device.name}» من الخريطة فقط.`,
    details: ['بيانات الجهاز نفسها تبقى محفوظة ويمكن إضافة إحداثية جديدة لاحقاً.'],
    confirmLabel: 'حذف الإحداثية',
    tone: 'warning',
    run: () => deleteCoordsMutation.mutate({ kind: 'device', id: device.id }),
  })

  const deletePointCoords = (point) => setConfirmDialog({
    title: point.device_id ? 'حذف المقترح؟' : 'حذف النقطة؟',
    message: `سيُحذف ${point.device_id ? 'المقترح' : 'النقطة'} «${point.name}» من الخريطة.`,
    confirmLabel: 'نعم، احذف',
    tone: 'danger',
    run: () => deleteCoordsMutation.mutate({ kind: 'point', id: point.id }),
  })

  const canModifyPoint = (point) => canReview || (
    point.status === 'pending' && Number(point.created_by) === Number(user?.id)
  )

  const submitCoordEdit = () => {
    if (!coordEditor) return
    const lat = Number(editorLat)
    const lng = Number(editorLng)
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      toast.error('أدخل إحداثية صالحة: العرض -90..90 والطول -180..180')
      return
    }
    saveCoordsMutation.mutate({ kind: coordEditor.kind, id: coordEditor.id, lat, lng })
  }

  const resetModal = () => {
    setNewPoint(null)
    setName('')
    setNote('')
    setAddMode(false)
    setSaveKind('point')
    setDeviceType('router')
    setSuggestDeviceId('')
  }

  const submitNewPoint = () => {
    if (saveKind === 'suggestion') {
      if (!suggestDeviceId) {
        toast.error('اختر الجهاز الذي تريد اقتراح إحداثية له')
        return
      }
      // مقترح من أي دور — يبقى معلّقاً حتى تعتمده جهة مخوّلة فتُثبّت الإحداثية على الجهاز
      const picked = selectableDevices.find((d) => String(d.id) === String(suggestDeviceId))
      createPointMutation.mutate({
        device_id: Number(suggestDeviceId),
        site_id: picked?.site_id ? Number(picked.site_id) : siteFilter,
        name: name.trim() || undefined,
        note: note.trim() || undefined,
        location_lat: newPoint.lat,
        location_lng: newPoint.lng,
      })
      return
    }
    if (!name.trim()) {
      toast.error(saveKind === 'device' ? 'اسم الجهاز مطلوب' : 'اسم النقطة مطلوب')
      return
    }
    if (saveKind === 'device') {
      // جهاز حقيقي في جدول devices — يظهر فوراً في تبويب الأجهزة + الخريطة + الداشبورد
      createDeviceMutation.mutate({
        name: name.trim(),
        device_number: name.trim(),
        device_type: deviceType,
        notes: note.trim() || null,
        location_lat: newPoint.lat,
        location_lng: newPoint.lng,
        coordinate_source: 'manual',
        status: 'offline',
        site_id: siteFilter,
      })
      return
    }
    // نقطة خريطة — تمر بمراجعة المدير ثم تظهر على الخريطة
    createPointMutation.mutate({
      name: name.trim(),
      note: note.trim() || undefined,
      site_id: siteFilter,
      location_lat: newPoint.lat,
      location_lng: newPoint.lng,
    })
  }

  // GET /map-points يعيد { items, pagination } — وليس مصفوفة مباشرة
  // FEATURE: النقاط تتبع الشبكة المختارة في المبدّل العام أعلى الشاشة
  const points = Array.isArray(data?.data?.items) ? data.data.items : []
  // الشبكة الفعالة للنقطة: موقعها المباشر وإن غاب فموقع جهازها المرتبط — وبلا شبكة تظهر دائماً (لا اختفاء صامت)
  const effectiveSiteId = (p) => p.site_id ?? p.device_site_id ?? null
  const scopedPoints = siteFilter ? points.filter((p) => { const eff = effectiveSiteId(p); return eff == null || Number(eff) === siteFilter }) : points
  const visiblePoints = filter ? scopedPoints.filter(p => p.status === filter) : scopedPoints
  const approvedPoints = scopedPoints.filter(p => p.status === 'approved')
  const pendingPoints = scopedPoints.filter(p => p.status === 'pending')
  const pendingCount = pendingPoints.length
  const saving = createPointMutation.isPending || createDeviceMutation.isPending

  const statItems = [
    { label: 'بانتظار المراجعة', color: 'text-amber-600 dark:text-amber-400', status: 'pending', gradient: 'gradient-orange' },
    { label: 'معتمدة', color: 'text-emerald-600 dark:text-emerald-400', status: 'approved', gradient: 'gradient-green' },
    { label: 'مرفوضة', color: 'text-red-600 dark:text-red-400', status: 'rejected', gradient: 'gradient-red' },
  ]

  const layerChip = (active, onClick, icon, label) => (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-medium transition-all duration-200 border ${
        active
          ? 'gradient-primary text-white shadow-md shadow-primary/20 border-transparent'
          : 'bg-white dark:bg-gray-800 text-gray-400 dark:text-gray-500 hover:bg-gray-50 dark:hover:bg-gray-700 border-gray-200 dark:border-gray-700 line-through'
      }`}
    >
      {icon}{label}
    </button>
  )

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">نقاط الخريطة والأجهزة</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            الأجهزة والنقاط على خريطة واحدة — متزامنة مباشرة مع تبويب الأجهزة والداشبورد
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => { setAddMode((m) => !m); setNewPoint(null) }}
            aria-label={addMode ? 'إلغاء وضع إضافة نقطة أو جهاز' : 'إضافة نقطة أو جهاز'}
            className={`btn flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 ${
              addMode
                ? 'btn-danger'
                : 'btn-success'
            }`}
          >
            {addMode ? <X size={15} /> : <Plus size={15} />}
            {addMode ? 'إلغاء وضع الإضافة' : 'إضافة نقطة / جهاز / اقتراح'}
          </button>
          {canReview && (
            <button
              type="button"
              onClick={() => cacheAllMutation.mutate()}
              disabled={cacheAllMutation.isPending}
              className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-sm font-medium border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50"
              title="حفظ بلاطات حول كل المواقع المعتمدة للعمل دون إنترنت"
            >
              {cacheAllMutation.isPending ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
              كاش الخريطة
            </button>
          )}
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4 stagger-children">
        {statItems.map(x => (
          <div key={x.status} className="card p-4">
            <div className="flex items-center gap-3">
              <div className={`${x.gradient} p-2 rounded-lg text-white shadow-sm`}>
                <MapPin size={16} />
              </div>
              <div>
                <div className="text-xs text-gray-500 dark:text-gray-400">{x.label}</div>
                <div className={`text-xl font-bold ${x.color}`}>
                  {scopedPoints.filter(p => p.status === x.status).length}
                </div>
              </div>
            </div>
          </div>
        ))}
        {/* بطاقة الأجهزة ذات الموقع — عدّاد مباشر من جدول devices */}
        <div className="card p-4">
          <div className="flex items-center gap-3">
            <div className="gradient-primary p-2 rounded-lg text-white shadow-sm">
              <Router size={16} />
            </div>
            <div>
              <div className="text-xs text-gray-500 dark:text-gray-400">أجهزة على الخريطة</div>
              <div className="text-xl font-bold text-blue-600 dark:text-blue-400">{devices.length}</div>
            </div>
          </div>
        </div>
      </div>

      {/* Filter Chips */}
      <div className="flex flex-wrap gap-2">
        {['all', 'pending', 'approved', 'rejected'].map(s => (
          <button
            key={s}
            onClick={() => setFilter(s === 'all' ? '' : s)}
            className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium transition-all duration-200 ${
              ((s === 'all' && !filter) || filter === s)
                ? 'gradient-primary text-white shadow-md shadow-primary/20'
                : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-700'
            }`}
          >
            <Map size={14} />
            {s === 'all' ? 'الكل' : statusLabels[s]}
          </button>
        ))}
      </div>

      {/* Map Layer Chips — إظهار/إخفاء الأجهزة والنقاط */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-gray-400 dark:text-gray-500">طبقات الخريطة:</span>
        {layerChip(showDevices, () => setShowDevices(v => !v), <Router size={14} />, `الأجهزة (${devices.length})`)}
        {layerChip(showApproved, () => setShowApproved(v => !v), <MapPin size={14} />, `نقاط معتمدة (${approvedPoints.length})`)}
        {layerChip(showPending, () => setShowPending(v => !v), <Clock size={14} />, `بانتظار المراجعة (${pendingCount})`)}
        {layerChip(showHeatmap, () => setShowHeatmap(v => !v), <Map size={14} />, 'خريطة الحرارة')}
        {layerChip(signalCapture, () => { if (!signalCapture) setAddMode(false); setSignalCapture(v => !v) }, <Wifi size={14} />, signalCapture ? 'انقر على الخريطة للقياس…' : 'قياس إشارة هنا')}
      </div>

      {/* Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <MapPointsList isLoading={isLoading} visiblePoints={visiblePoints} canReview={canReview} canModifyPoint={canModifyPoint} reviewMutation={reviewMutation} onEditPoint={openPointEditor} onDeletePointCoords={deletePointCoords} />

        <MapPointsMap startupView={startupView} addMode={addMode} newPoint={newPoint} setNewPoint={setNewPoint} devices={devices} approvedPoints={approvedPoints} pendingPoints={pendingPoints} showDevices={showDevices} showApproved={showApproved} showPending={showPending} focusedDeviceId={focusedDeviceId} canCreateDevice={canCreateDevice} canReview={canReview} canModifyPoint={canModifyPoint} reviewMutation={reviewMutation} onEditDevice={openDeviceEditor} onDeleteDeviceCoords={deleteDeviceCoords} onEditPoint={openPointEditor} onDeletePointCoords={deletePointCoords} signalCaptureActive={signalCapture} onSignalPoint={(c) => { setSignalPoint(c); setSignalCapture(false); }} showHeatmap={showHeatmap} heatCells={heatCells} coverage={coverageData || null} />
      </div>

      {signalPoint && (
        <SignalCaptureModal point={signalPoint} onClose={() => setSignalPoint(null)} onSubmit={(data) => recordSignalMutation.mutate(data)} saving={recordSignalMutation.isPending} />
      )}

        <PointModals newPoint={newPoint} setNewPoint={setNewPoint} newPointDialogRef={newPointDialogRef} saveKind={saveKind} setSaveKind={setSaveKind} name={name} setName={setName} note={note} setNote={setNote} deviceType={deviceType} setDeviceType={setDeviceType} suggestDeviceId={suggestDeviceId} setSuggestDeviceId={setSuggestDeviceId} selectableDevices={selectableDevices} canCreateDevice={canCreateDevice} saving={saving} submitNewPoint={submitNewPoint} globalSiteId={globalSiteId} scopedPoints={scopedPoints} coordEditor={coordEditor} setCoordEditor={setCoordEditor} coordDialogRef={coordDialogRef} editorLat={editorLat} setEditorLat={setEditorLat} editorLng={editorLng} setEditorLng={setEditorLng} submitCoordEdit={submitCoordEdit} saveCoordsMutation={saveCoordsMutation} setConfirmDialog={setConfirmDialog} deleteCoordsMutation={deleteCoordsMutation} />

      <ConfirmDialog
        open={!!confirmDialog}
        title={confirmDialog?.title}
        message={confirmDialog?.message}
        details={confirmDialog?.details || []}
        confirmLabel={confirmDialog?.confirmLabel}
        tone={confirmDialog?.tone}
        busy={deleteCoordsMutation.isPending}
        onClose={() => setConfirmDialog(null)}
        onConfirm={confirmDialog?.run}
      />
    </div>
  )
}
