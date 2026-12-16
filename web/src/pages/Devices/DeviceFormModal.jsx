import { useState, useEffect } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { devicesApi } from '../../services/devices.service'
import { networkRoutesApi } from '../../services/network-routes.service'
import { sitesApi } from '../../services/sites.service'
import { usersApi } from '../../services/users.service'
import { useAuthStore } from '../../hooks/useAuth'
import { useSiteStore } from '../../hooks/useSiteStore'
import LocationPicker from './LocationPicker'
import toast from 'react-hot-toast'
import { X, Router, Loader2, Camera, ImagePlus, Trash2 } from 'lucide-react'

const inputCls = 'w-full px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900/60 text-sm text-gray-900 dark:text-white placeholder-gray-400 focus:ring-2 focus:ring-primary/40 focus:border-primary outline-none transition-all'

// FEATURE: آخر إحداثية يدوية — تُستخدم لتسريع إضافة أجهزة متقاربة ميدانياً
const LAST_MANUAL_LOCATION_KEY = 'wifi_last_manual_location'

function readLastManualLocation() {
  try {
    const v = JSON.parse(localStorage.getItem(LAST_MANUAL_LOCATION_KEY) || 'null')
    if (!v || !Number.isFinite(Number(v.lat)) || !Number.isFinite(Number(v.lng))) return null
    return { lat: Number(v.lat), lng: Number(v.lng), source: 'manual', accuracy: null }
  } catch {
    return null
  }
}

// FEATURE: تاريخ اليوم بالتوقيت المحلي (لا UTC) حتى لا ينزلق يوم التركيب عند الفرق الزمني
function todayLocal() {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

async function readImageAsDataUrl(file, { maxDim = 1280, quality = 0.78, maxBytes = 2_000_000 } = {}) {
  if (!file) return ''
  if (!String(file.type || '').startsWith('image/')) throw new Error('الملف ليس صورة')
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('فشل قراءة الصورة'))
    reader.readAsDataURL(file)
  })
  const img = await new Promise((resolve, reject) => {
    const el = new Image()
    el.onload = () => resolve(el)
    el.onerror = () => reject(new Error('فشل تحميل الصورة'))
    el.src = dataUrl
  })
  const ratio = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1))
  const w = Math.max(1, Math.round((img.width || 1) * ratio))
  const h = Math.max(1, Math.round((img.height || 1) * ratio))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('تعذر معالجة الصورة')
  ctx.drawImage(img, 0, 0, w, h)
  let out = canvas.toDataURL('image/jpeg', quality)
  let q = quality
  while (out.length > Math.ceil(maxBytes * 1.37) && q > 0.45) { q -= 0.08; out = canvas.toDataURL('image/jpeg', q) }
  const approxBytes = Math.floor((out.length - (out.indexOf(',') + 1)) * 0.75)
  if (approxBytes > maxBytes) throw new Error('الصورة كبيرة جداً بعد الضغط (الحد 2MB تقريباً)')
  return out
}

const EMPTY = {
  name: '',
  device_number: '',
  visible_network_number: '',
  customer_name: '',
  customer_phone: '',
  device_type: 'router',
  model: '',
  notes: '',
  installed_by: '',
  location: null,
  location_address: '',
  ip_address: '',
  status: 'offline',
  site_id: '',
  route_id: '',
  branch_id: '',
  // home | external (إلزامي عند الإضافة)
  device_class: '',
  is_external_device: '',
  installed_at: '',
  manufacturer: '',
  serial_number: '',
  mac_address: '',
  accessories: '',
  cable_length_m: '',
  device_photo_data: '',
  customer_id_photo_data: '',
}

/** نموذج إضافة/تعديل جهاز مبسّط: بيانات الفني فقط + الموقع، والمطابقة الفنية تتم تلقائياً */
export default function DeviceFormModal({ device, onClose, canEdit, onSaved }) {
  const isEdit = !!device
  const [form, setForm] = useState(EMPTY)
  const [errors, setErrors] = useState({})
  const [touched, setTouched] = useState({})
  const [submitted, setSubmitted] = useState(false)
  const [manualFocusToken, setManualFocusToken] = useState(0)
  const [restoredLocation, setRestoredLocation] = useState(false)
  // إصلاح جذري: لا نرسل الصور إلا عند رفع جديد أو مسح صريح (لتجنب مسح الصور بسبب قائمة خفيفة)
  const [photoClear, setPhotoClear] = useState({ device_photo_data: false, customer_id_photo_data: false })
  const [photoDirty, setPhotoDirty] = useState({ device_photo_data: false, customer_id_photo_data: false })
  // التاريخ الأصلي عند التعديل — يُترَك كما هو في التعديلات العادية
  const [originalInstalledAt, setOriginalInstalledAt] = useState('')
  const queryClient = useQueryClient()
  const currentUser = useAuthStore((s) => s.user)
  const { selectedSiteId } = useSiteStore()

  // FEATURE: اختيار الشبكة صريح في النموذج — قراءته متاحة لجميع الأدوار (الفني أيضاً)
  const { data: sitesRaw } = useQuery({
    queryKey: ['sites', 'device-form'],
    queryFn: () => sitesApi.getAll({ limit: 100 }),
  })
  const sitesPayload = sitesRaw?.data?.items ?? sitesRaw?.data ?? []
  const siteOptions = Array.isArray(sitesPayload) ? sitesPayload : []

  const { data: usersRaw } = useQuery({
    queryKey: ['users', 'installers'],
    queryFn: () => usersApi.getAll({ limit: 100 }),
  })
  const usersPayload = usersRaw?.data?.items ?? usersRaw?.data ?? []
  const users = Array.isArray(usersPayload) ? usersPayload : []
  const installers = users.filter((u) => ['technician', 'admin', 'support'].includes(u.role))

  // FEATURE: اختيار المسار عند الإضافة/التعديل — المسار يحدد شبكة الجهاز تلقائياً في الخادم
  const { data: routesData } = useQuery({
    queryKey: ['network-routes', 'device-form'],
    queryFn: () => networkRoutesApi.getAll(),
  })
  const fetchedRoutes = Array.isArray(routesData?.data) ? routesData.data : []
  const routeOptions = fetchedRoutes.some((r) => String(r.id) === String(device?.route_id))
    ? fetchedRoutes
    : (device?.route_id
      ? [...fetchedRoutes, {
          id: device.route_id,
          name: device.route_name || `مسار ${device.route_id}`,
          site_id: device.site_id,
          site_name: device.site_name || null,
        }]
      : fetchedRoutes)

  // FEATURE: فروع المسار المختار (حقل الفرع في النموذج)
  const { data: branchesData } = useQuery({
    queryKey: ['device-form-branches', form.route_id],
    queryFn: () => networkRoutesApi.listBranches({ route_id: form.route_id }).then((r) => r.data),
    enabled: !!form.route_id,
  })
  const branchOptions = Array.isArray(branchesData?.data) ? branchesData.data : (Array.isArray(branchesData) ? branchesData : [])

  useEffect(() => {
    if (device) {
      const installedAt = device.installed_at ? String(device.installed_at).slice(0, 10) : ''
      setOriginalInstalledAt(installedAt)
      setForm({
        ...EMPTY,
        name: device.name || '',
        device_number: device.device_number || device.name || '',
        visible_network_number: device.visible_network_number || '',
        customer_name: device.customer_name || '',
        customer_phone: device.customer_phone || '',
        device_type: device.device_type || 'router',
        model: device.model || '',
        notes: device.notes || '',
        installed_by: device.installed_by ? String(device.installed_by) : '',
        location_address: device.location_address || '',
        ip_address: device.ip_address || '',
        status: device.status || 'offline',
        site_id: device.site_id ? String(device.site_id) : '',
        route_id: device.route_id ? String(device.route_id) : '',
        branch_id: device.branch_id ? String(device.branch_id) : '',
        device_class: device.is_home_device ? 'home' : (device.is_external_device === true ? 'external' : ''),
        is_external_device: device.is_external_device === true ? 'true' : '',
        installed_at: installedAt,
        manufacturer: device.manufacturer || '',
        serial_number: device.serial_number || '',
        mac_address: device.mac_address || '',
        accessories: device.accessories || '',
        cable_length_m: device.cable_length_m != null ? String(device.cable_length_m) : '',
        device_photo_data: device.device_photo_data || '',
        customer_id_photo_data: device.customer_id_photo_data || '',
        location: device.location_lat != null && device.location_lng != null
          ? {
              lat: device.location_lat,
              lng: device.location_lng,
              source: device.coordinate_source || 'manual',
              accuracy: device.gps_accuracy ?? null,
            }
          : null,
      })
    } else {
      setOriginalInstalledAt('')
      setRestoredLocation(false)
      setForm(() => ({
        ...EMPTY,
        site_id: (selectedSiteId !== 'all' && selectedSiteId ? String(selectedSiteId) : ''),
        installed_by: currentUser?.id ? String(currentUser.id) : '',
        installed_at: todayLocal(),
      }))
      // استعادة آخر إحداثية يدوية في جهاز جديد فقط — التعديل لا يلمس موقع الجهاز الحالي
      const saved = readLastManualLocation()
      if (saved) {
        setForm((f) => ({ ...f, location: saved }))
        setRestoredLocation(true)
      }
    }
  }, [device, currentUser?.id, selectedSiteId])

  const mutation = useMutation({
    mutationFn: (payload) => (isEdit ? devicesApi.update(device.id, payload) : devicesApi.create(payload)),
    onSuccess: (resp) => {
      queryClient.invalidateQueries({ queryKey: ['devices'] })
      queryClient.invalidateQueries({ queryKey: ['devices-map'] })
      queryClient.invalidateQueries({ queryKey: ['map-points'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      queryClient.invalidateQueries({ queryKey: ['technician-workload'] })
      queryClient.invalidateQueries({ queryKey: ['network-routes'] })
      const matched = !!resp?.data?.neighbor_matched_now
      const pending = resp?.data?.approval_status === 'pending'
      toast.success(pending
        ? 'تم إرسال الجهاز للمدير/الدعم — يظهر الآن بشارة «بانتظار الموافقة»'
        : matched
          ? 'تمت إضافة الجهاز ومطابقته مع الأجهزة الظاهرة في MikroTik فوراً'
          : (isEdit
            ? 'تم تحديث الجهاز — تزامنت القائمة والخريطة والداشبورد'
            : 'تم حفظ الجهاز — سيُفعّل تلقائياً عند أول ظهور له في MikroTik'))
      if (resp?.data?.id) {
        onSaved?.(resp.data)
      } else {
        onClose()
      }
    },
    onError: (err) => toast.error(err.response?.data?.error || 'حدث خطأ أثناء الحفظ', { duration: 6000 }),
  })

  function fieldError(key, raw) {
    const value = String(raw ?? '').trim()
    if (key === 'device_number' && !value) return 'رقم الجهاز مطلوب — اكتب الاسم أو الرقم الظاهر للفني'
    if (key === 'device_class' && !value) return 'اختر نوع الجهاز: منزلي أو خارجي (إلزامي)'
    if (key === 'customer_phone' && value && !/^[0-9+\-\s()]{5,30}$/.test(value)) {
      return 'رقم التلفون غير صالح — استخدم أرقاماً ورموز الهاتف فقط'
    }
    if (key === 'accessories' && value.length > 500) {
      return 'توابع الجهاز طويلة جداً (الحد 500 حرف)'
    }
    if (key === 'cable_length_m' && value && (!Number.isFinite(Number(value)) || Number(value) < 0)) {
      return 'طول السلك يجب أن يكون رقمًا موجبًا بالمتر'
    }
    return ''
  }

  const set = (key, val) => {
    setForm((f) => ({ ...f, [key]: val }))
    setTouched((t) => ({ ...t, [key]: true }))
    setErrors((e) => ({ ...e, [key]: fieldError(key, val) }))
  }

  const errorFor = (key) => (submitted || touched[key]) ? errors[key] : null

  // اختيار مسار من شبكة أخرى يحدّث شبكة الجهاز معه — الخادم يرفض أي تعارض بينهما
  const changeRoute = (routeId) => {
    const route = routeOptions.find((r) => String(r.id) === routeId)
    setForm((f) => ({
      ...f,
      route_id: routeId,
      branch_id: '',
      site_id: route?.site_id ? String(route.site_id) : f.site_id,
    }))
  }
  // تغيير الشبكة يدوياً يلغي المسار إن كان تابعاً لشبكة أخرى (الخادم يمنع التعارض بينهما)
  const changeSite = (siteId) => {
    const route = routeOptions.find((r) => String(r.id) === String(form.route_id))
    const routeCleared = !!(route && siteId && String(route.site_id ?? '') !== String(siteId))
    setForm((f) => ({
      ...f,
      site_id: siteId,
      route_id: routeCleared ? '' : f.route_id,
      branch_id: routeCleared ? '' : f.branch_id,
    }))
  }
  const weakGps = form.location?.source === 'gps' && form.location.accuracy != null && form.location.accuracy > 50

  // FEATURE: قالب النموذج يتبدل مع التصنيف — منزلي: عميل وهوية، خارجي: تركيب بلا عميل
  const isExternalClass = form.device_class === 'external'
  const isHomeClass = form.device_class === 'home'
  const changeDeviceClass = (cls) => {
    set('device_class', cls)
    set('is_external_device', cls === 'external' ? 'true' : '')
    setTouched((t) => ({ ...t, device_class: true }))
    // لا نمسح ما كُتب في الذاكرة عند التبديل قبل الحفظ؛ الحفظ نفسه يُصفّر بيانات العميل للخارجي حتماً
  }

  const handlePick = (loc) => {
    setForm((f) => ({ ...f, location: loc }))
    setRestoredLocation(false)
    setErrors((e) => ({ ...e, location: undefined }))
    if (loc?.source === 'manual' && loc.lat != null && loc.lng != null) {
      try {
        localStorage.setItem(LAST_MANUAL_LOCATION_KEY, JSON.stringify({ lat: loc.lat, lng: loc.lng }))
      } catch { /* التخزين غير متاح — النموذج يعمل بالذاكرة فقط */ }
    }
  }

  // زر واضح لمسح الإحداثية المحفوظة قبل إضافة جهاز في موقع بعيد تماماً
  const clearSavedLocation = () => {
    setForm((f) => ({ ...f, location: null }))
    setRestoredLocation(false)
    try { localStorage.removeItem(LAST_MANUAL_LOCATION_KEY) } catch { /* تجاهل */ }
  }

  const validate = () => {
    const e = {
      device_number: fieldError('device_number', form.device_number),
      device_class: fieldError('device_class', form.device_class),
      // الخارجي بلا عميل: لا يُفحص رقم هاتف غير موجود في قالبه
      customer_phone: form.device_class === 'external' ? '' : fieldError('customer_phone', form.customer_phone),
      accessories: fieldError('accessories', form.accessories),
      cable_length_m: fieldError('cable_length_m', form.cable_length_m),
    }
    setSubmitted(true)
    setErrors(e)
    return !e.device_number && !e.device_class && !e.customer_phone && !e.accessories && !e.cable_length_m
  }

  const submit = (ev) => {
    ev.preventDefault()
    if (!validate()) {
      toast.error('أكمل الحقول المطلوبة')
      return
    }
    const isExternal = form.device_class === 'external'
    const payload = {
      name: form.device_number.trim(),
      device_number: form.device_number.trim(),
      visible_network_number: form.visible_network_number.trim() || null,
      // قالب خارجي: لا عميل — تُصفَّر الحقول حتى لو بقيت في الذاكرة من تبديل سابق
      customer_name: isExternal ? null : form.customer_name.trim() || null,
      customer_phone: isExternal ? null : form.customer_phone.trim() || null,
      device_type: form.device_type,
      model: form.model.trim() || null,
      notes: form.notes.trim() || null,
      installed_by: form.installed_by ? Number(form.installed_by) : null,
      location_lat: form.location?.lat ?? null,
      location_lng: form.location?.lng ?? null,
      location_address: form.location_address.trim() || null,
      coordinate_source: form.location ? form.location.source : null,
      gps_accuracy: form.location?.source === 'gps' ? form.location.accuracy : null,
      // FEATURE: التعديل العادي لا يلمس تاريخ التركيب الأصلي؛ الزر/الحقل وحدهما يغيّرانه
      ...(isEdit && form.installed_at === originalInstalledAt ? {} : { installed_at: form.installed_at || null }),
      // قيم مخفية اختيارية تُحفظ كما كانت عند التعديل
      ip_address: form.ip_address.trim() || null,
      status: form.status,
      site_id: form.site_id ? Number(form.site_id) : null,
      route_id: form.route_id ? Number(form.route_id) : null,
      branch_id: form.branch_id ? Number(form.branch_id) : null,
      // تصنيف الجهاز (إلزامي)
      is_external_device: form.device_class === 'external' ? true : null,
      is_home_device: form.device_class === 'home' ? true : false,
      manufacturer: form.manufacturer.trim() || null,
      serial_number: form.serial_number.trim() || null,
      mac_address: form.mac_address.trim() || null,
      accessories: form.accessories.trim() || null,
      cable_length_m: String(form.cable_length_m ?? '').trim() === '' ? null : Number(form.cable_length_m),
    }
    // إصلاح جذري: لا نرسل حقول الصور افتراضياً. نرسلها فقط عند رفع جديد أو مسح صريح.
    if (photoClear.device_photo_data) payload.device_photo_data = null
    else if (photoDirty.device_photo_data && form.device_photo_data && form.device_photo_data.startsWith('data:image/')) payload.device_photo_data = form.device_photo_data
    if (isExternal) payload.customer_id_photo_data = null
    else if (photoClear.customer_id_photo_data) payload.customer_id_photo_data = null
    else if (photoDirty.customer_id_photo_data && form.customer_id_photo_data && form.customer_id_photo_data.startsWith('data:image/')) payload.customer_id_photo_data = form.customer_id_photo_data
    mutation.mutate(payload)
  }

  return (
    <div
      className="fixed inset-0 z-[1000] overflow-y-auto bg-black/60 backdrop-blur-xs flex justify-center items-start sm:items-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isEdit ? 'تعديل جهاز' : 'إضافة جهاز'}
    >
      <div className="fixed inset-0" onClick={onClose} />
      <div className="relative bg-white dark:bg-gray-800 rounded-2xl shadow-2xl w-full max-w-2xl my-auto max-h-[90vh] flex flex-col overflow-hidden animate-fade-in-scale z-10 border border-gray-100 dark:border-gray-700">
        <div className="flex-shrink-0 bg-white dark:bg-gray-800 border-b border-gray-100 dark:border-gray-700/50 px-5 py-3.5 flex items-center justify-between z-10">
          <div className="flex items-center gap-2.5">
            <div className="gradient-primary p-2 rounded-lg text-white"><Router size={18} /></div>
            <h2 className="font-bold text-gray-900 dark:text-white">{isEdit ? `تعديل الجهاز: ${device?.name}` : 'إضافة جهاز جديد'}</h2>
          </div>
          <button onClick={onClose} aria-label="إغلاق" className="p-2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors">
            <X size={18} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          <form id="device-modal-form" onSubmit={submit} className="space-y-4">
            {/* البيانات الأساسية */}
            <section className="rounded-2xl border border-emerald-200 dark:border-emerald-700/50 bg-emerald-50/50 dark:bg-emerald-500/5 p-3 sm:p-4">
              <div className="flex items-center gap-2 mb-3">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                <h3 className="text-xs font-bold text-emerald-800 dark:text-emerald-300">البيانات الأساسية</h3>
                <span className="text-[10px] text-emerald-700/70 dark:text-emerald-400/70">{isExternalClass ? 'قالب خارجي — بيانات تركيب بلا عميل' : isHomeClass ? 'قالب منزلي — بيانات عميل' : 'اختر النوع (إلزامي) ثم أكمل البيانات'}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                <div>
                  <label htmlFor="device-number" className="block text-xs font-bold text-gray-700 dark:text-gray-200 mb-1.5">رقم الجهاز *</label>
                  <input
                    id="device-number"
                    className={`${inputCls} ${errorFor('device_number') ? 'border-red-400 focus:ring-red-400/30' : ''}`}
                    value={form.device_number}
                    onChange={(e) => set('device_number', e.target.value)}
                    onBlur={() => setTouched((t) => ({ ...t, device_number: true }))}
                    placeholder="مثال: DEV-105"
                    aria-invalid={!!errorFor('device_number')}
                  />
                  {errorFor('device_number') && <p className="text-[11px] text-red-500 mt-1">{errorFor('device_number')}</p>}
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 dark:text-gray-200 mb-1.5">تصنيف الجهاز * (منزلي / خارجي)</label>
                  <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="تصنيف الجهاز">
                    <button type="button" role="radio" aria-checked={form.device_class === 'home'}
                      onClick={() => changeDeviceClass('home')}
                      className={`min-h-[44px] px-3 rounded-xl border text-sm font-bold transition-all ${form.device_class === 'home' ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300 ring-2 ring-emerald-500/20' : 'border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900/40 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'}`}>
                      منزلي
                    </button>
                    <button type="button" role="radio" aria-checked={form.device_class === 'external'}
                      onClick={() => changeDeviceClass('external')}
                      className={`min-h-[44px] px-3 rounded-xl border text-sm font-bold transition-all ${form.device_class === 'external' ? 'border-orange-500 bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300 ring-2 ring-orange-500/20' : 'border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900/40 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'}`}>
                      خارجي
                    </button>
                  </div>
                  {errorFor('device_class') && <p className="text-[11px] text-red-500 mt-1">{errorFor('device_class')}</p>}
                  <p className="text-[10px] text-gray-400 mt-1">إلزامي: يظهر مباشرة عند إضافة الجهاز.</p>
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="device-model" className="block text-xs font-bold text-gray-700 dark:text-gray-200 mb-1.5">نوع الجهاز / الموديل</label>
                  <input id="device-model" className={inputCls} value={form.model} onChange={(e) => set('model', e.target.value)} placeholder="مثال: MikroTik hAP ac" />
                </div>
              </div>
            </section>

            {/* FEATURE: قالب البيانات حسب التصنيف — منزلي: عميل وهوية، خارجي: تركيب بلا عميل */}
            <section className={`rounded-2xl border p-3 sm:p-4 ${isExternalClass
              ? 'border-orange-300 dark:border-orange-700/60 bg-orange-50/60 dark:bg-orange-500/5'
              : isHomeClass
                ? 'border-emerald-200 dark:border-emerald-700/50 bg-emerald-50/50 dark:bg-emerald-500/5'
                : 'border-gray-300 dark:border-gray-600 border-dashed bg-gray-50/60 dark:bg-gray-900/30'}`}>
              <div className="flex items-center gap-2 mb-3 flex-wrap">
                <span className={`w-2 h-2 rounded-full ${isExternalClass ? 'bg-orange-500' : isHomeClass ? 'bg-emerald-500' : 'bg-gray-400'}`} />
                <h3 className={`text-xs font-bold ${isExternalClass ? 'text-orange-800 dark:text-orange-300' : isHomeClass ? 'text-emerald-800 dark:text-emerald-300' : 'text-gray-600 dark:text-gray-300'}`}>
                  {isExternalClass ? 'قالب جهاز خارجي — بيانات التركيب' : isHomeClass ? 'قالب جهاز منزلي — بيانات العميل' : 'بيانات العميل / التركيب'}
                </h3>
                <span className="text-[10px] text-gray-500 dark:text-gray-400">
                  {isExternalClass
                    ? 'مركّب في موقع شبكة (برج/عمود/سطح) — لا اسم عميل ولا هاتف ولا صورة بطاقة'
                    : isHomeClass
                      ? 'الجهاز مركّب عند عميل — الاسم والهاتف وصورة الهوية أدناه'
                      : 'اختر «منزلي» أو «خارجي» أعلاه لتظهر حقول القالب المناسب'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                {isHomeClass && (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1.5">اسم العميل (اختياري)</label>
                      <input className={inputCls} value={form.customer_name} onChange={(e) => set('customer_name', e.target.value)} placeholder="الاسم الكامل للعميل" />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1.5">رقم هاتف العميل</label>
                      <input className={`${inputCls} ${errorFor('customer_phone') ? 'border-red-400 focus:ring-red-400/30' : ''}`} value={form.customer_phone} onChange={(e) => set('customer_phone', e.target.value)} onBlur={() => setTouched((t) => ({ ...t, customer_phone: true }))} placeholder="05xxxxxxxx" dir="ltr" aria-invalid={!!errorFor('customer_phone')} />
                      {errorFor('customer_phone') && <p className="text-[11px] text-red-500 mt-1">{errorFor('customer_phone')}</p>}
                    </div>
                  </>
                )}
                <div>
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1.5">الفني المركّب</label>
                  <select className={inputCls} value={form.installed_by} onChange={(e) => set('installed_by', e.target.value)}>
                    <option value="">بدون تحديد</option>
                    {installers.map((u) => <option key={u.id} value={String(u.id)}>{u.full_name || u.username}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="device-site" className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1.5">الشبكة</label>
                  <select id="device-site" className={inputCls} value={form.site_id} onChange={(e) => changeSite(e.target.value)}>
                    <option value="">بدون شبكة</option>
                    {siteOptions.map((s) => <option key={s.id} value={String(s.id)}>{s.name || `شبكة ${s.id}`}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="device-route" className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1.5">المسار (اختياري)</label>
                  <select id="device-route" className={inputCls} value={form.route_id} onChange={(e) => changeRoute(e.target.value)}>
                    <option value="">بدون مسار</option>
                    {routeOptions.map((r) => (<option key={r.id} value={String(r.id)}>{r.name}{r.site_name ? ` — ${r.site_name}` : ''}</option>))}
                  </select>
                </div>
                <div>
                  <label htmlFor="device-branch" className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1.5">الفرع (اختياري)</label>
                  <select id="device-branch" className={inputCls} value={form.branch_id} onChange={(e) => set('branch_id', e.target.value)} disabled={!form.route_id}>
                    <option value="">بدون فرع</option>
                    {branchOptions.map((b) => (<option key={b.id} value={String(b.id)}>{b.name}</option>))}
                  </select>
                  {!form.route_id && <p className="text-[10px] text-gray-400 mt-1">اختر المسار أولاً لعرض فروعه</p>}
                </div>
                <div className="sm:col-span-2 flex items-end gap-2 flex-wrap">
                  <div className="flex-1 min-w-[160px]">
                    <label htmlFor="installed-at" className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1.5">تاريخ التركيب</label>
                    <input id="installed-at" type="date" dir="ltr" className={inputCls} value={form.installed_at} onChange={(e) => set('installed_at', e.target.value)} />
                  </div>
                  {isEdit && (
                    <button type="button" onClick={() => set('installed_at', todayLocal())} className="min-h-[44px] px-3 rounded-xl text-xs font-bold border border-emerald-200 dark:border-emerald-600/40 bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-500/20 transition-colors whitespace-nowrap">اعتبر مركّباً اليوم</button>
                  )}
                </div>
                {isExternalClass && (
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1.5">رقم الشبكة الظاهرة</label>
                    <input className={inputCls} value={form.visible_network_number} onChange={(e) => set('visible_network_number', e.target.value)} placeholder="رقم الشبكة كما يظهر على الجهاز" dir="ltr" />
                  </div>
                )}
                <div className={isExternalClass ? '' : 'sm:col-span-2'}>
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1.5">
                    {isExternalClass ? 'موقع التركيب' : isHomeClass ? 'عنوان العميل / موقع التركيب' : 'العنوان / موقع الجهاز'}
                  </label>
                  <input className={inputCls} value={form.location_address} onChange={(e) => set('location_address', e.target.value)} placeholder={isExternalClass ? 'الحي / الشارع / البرج أو العمود' : 'الحي / الشارع / أقرب معلم'} />
                </div>
                <div>
                  <label htmlFor="device-accessories" className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1.5">توابع الجهاز</label>
                  <input id="device-accessories" className={`${inputCls} ${errorFor('accessories') ? 'border-red-400 focus:ring-red-400/30' : ''}`} value={form.accessories} onChange={(e) => set('accessories', e.target.value)} onBlur={() => setTouched((t) => ({ ...t, accessories: true }))} placeholder="مثال: شاحن، قواعد، براغي، كيبل إضافي…" aria-invalid={!!errorFor('accessories')} />
                  {errorFor('accessories') && <p className="text-[11px] text-red-500 mt-1">{errorFor('accessories')}</p>}
                </div>
                <div>
                  <label htmlFor="device-cable-length" className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1.5">طول السلك (متر)</label>
                  <input id="device-cable-length" type="number" min="0" step="any" inputMode="decimal" dir="ltr" className={`${inputCls} ${errorFor('cable_length_m') ? 'border-red-400 focus:ring-red-400/30' : ''}`} value={form.cable_length_m} onChange={(e) => set('cable_length_m', e.target.value)} onBlur={() => setTouched((t) => ({ ...t, cable_length_m: true }))} placeholder="مثال: 25" aria-invalid={!!errorFor('cable_length_m')} />
                  {errorFor('cable_length_m') && <p className="text-[11px] text-red-500 mt-1">{errorFor('cable_length_m')}</p>}
                </div>
              </div>
            </section>

            {/* صور اختيارية */}
            <section className="rounded-2xl border border-gray-200 dark:border-gray-700 p-3 sm:p-4">
              <div className="flex items-center gap-2 mb-3">
                <ImagePlus size={15} className="text-gray-500" />
                <h3 className="text-xs font-bold text-gray-700 dark:text-gray-200">صور (اختياري)</h3>
                <span className="text-[10px] text-gray-400">{isExternalClass ? 'صورة الجهاز / موقع التركيب فقط — لا هوية لجهاز خارجي' : 'صورة الجهاز / هوية العميل — رفع أو تصوير بالكاميرا'}</span>
              </div>
              <div className={isExternalClass ? 'grid grid-cols-1 max-w-md gap-3' : 'grid grid-cols-1 sm:grid-cols-2 gap-3'}>
                {[
                  { key: 'device_photo_data', label: isExternalClass ? 'صورة الجهاز / موقع التركيب' : 'صورة الجهاز' },
                  ...(isExternalClass ? [] : [{ key: 'customer_id_photo_data', label: 'صورة هوية العميل' }]),
                ].map(({ key, label }) => (
                  <div key={key} className="rounded-xl border border-gray-200 dark:border-gray-700 p-3 bg-gray-50/50 dark:bg-gray-900/20">
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <p className="text-xs font-semibold text-gray-700 dark:text-gray-200">{label}</p>
                      {form[key] && (
                        <button type="button" onClick={() => set(key, '')} className="inline-flex items-center gap-1 text-[11px] text-red-500 hover:underline"><Trash2 size={12} /> حذف</button>
                      )}
                    </div>
                    {form[key] ? (
                      <img src={form[key]} alt={label} className="w-full h-36 object-cover rounded-lg border border-gray-200 dark:border-gray-700 bg-white" />
                    ) : (
                      <div className="w-full h-36 rounded-lg border border-dashed border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900/30 flex items-center justify-center text-[11px] text-gray-400">لا توجد صورة</div>
                    )}
                    <div className="flex flex-wrap gap-2 mt-2">
                      <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 cursor-pointer">
                        <ImagePlus size={13} /> رفع صورة
                        <input type="file" accept="image/*" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; try { const data = await readImageAsDataUrl(f); set(key, data); toast.success('تم إرفاق الصورة'); } catch (err) { toast.error(err?.message || 'فشل إرفاق الصورة'); } }} />
                      </label>
                      <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 cursor-pointer">
                        <Camera size={13} /> تصوير
                        <input type="file" accept="image/*" capture="environment" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; try { const data = await readImageAsDataUrl(f); set(key, data); toast.success('تم التقاط الصورة'); } catch (err) { toast.error(err?.message || 'فشل التقاط الصورة'); } }} />
                      </label>
                    </div>
                  </div>
                ))}
              </div>
              <p className="text-[10px] text-gray-400 mt-2">تُضغط الصورة تلقائياً قبل الحفظ. بعد الحفظ يمكنك فتح تفاصيل الجهاز ومشاركته كـ PDF.</p>
            </section>

            {/* الموقع — GPS مع بيان الدقة، والتحديد اليدوي متاح من البداية */}
            <section className="rounded-2xl border border-gray-200 dark:border-gray-700 p-3 sm:p-4">
              <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
                <label className="text-xs font-bold text-gray-700 dark:text-gray-200">الموقع (اختياري)</label>
                {form.location?.source === 'gps' && (
                  <span className={`text-[11px] font-bold rounded-lg px-2 py-1 ${weakGps ? 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300' : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'}`}>
                    {weakGps ? 'GPS بدقة منخفضة' : 'GPS'} {form.location.accuracy != null ? `±${form.location.accuracy}م` : ''}
                  </span>
                )}
                {form.location?.source === 'manual' && (
                  <span className="text-[11px] font-bold rounded-lg px-2 py-1 bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">تحديد يدوي</span>
                )}
              </div>

              {weakGps && (
                <div className="mb-2 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-800 dark:border-amber-800/50 dark:bg-amber-500/10 dark:text-amber-200" role="status">
                  <span className="flex-1">دقة GPS ضعيفة (±{form.location.accuracy}م). حدّد الموقع يدوياً على الخريطة للحصول على إحداثية أدق.</span>
                  <button
                    type="button"
                    onClick={() => setManualFocusToken((v) => v + 1)}
                    className="min-h-[44px] px-3 rounded-lg bg-amber-500 text-white font-bold hover:bg-amber-600 transition-colors flex-shrink-0"
                  >
                    تحديد يدوي الآن
                  </button>
                </div>
              )}

              {restoredLocation && form.location && (
                <div className="mb-2 flex items-start gap-2 flex-wrap rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-[11px] leading-relaxed text-blue-800 dark:border-blue-800/50 dark:bg-blue-500/10 dark:text-blue-200" role="status">
                  <span className="flex-1 min-w-[180px]">
                    استخدمنا آخر إحداثية يدوية محفوظة لتسريع الإضافة. إن كان الجهاز في موقع بعيد تماماً، امسحها وحدّد موقعه من الخريطة.
                  </span>
                  <button
                    type="button"
                    onClick={clearSavedLocation}
                    className="min-h-[44px] px-3 rounded-lg bg-blue-600 text-white font-bold hover:bg-blue-700 transition-colors"
                  >
                    مسح المحفوظة
                  </button>
                </div>
              )}

              <LocationPicker
                value={form.location}
                onPick={handlePick}
                manualFocusToken={manualFocusToken}
              />
              {form.location && (
                <div className="flex items-center justify-between gap-2 mt-2 flex-wrap">
                  <span className="text-xs text-gray-500 dark:text-gray-400 font-mono" dir="ltr">
                    {form.location.lat.toFixed(6)}, {form.location.lng.toFixed(6)}
                  </span>
                  <button type="button" onClick={clearSavedLocation} className="min-h-[44px] px-3 text-xs text-red-500 hover:underline" title="تُحذف أيضاً الإحداثية المحفوظة حتى لا تظهر مجدداً">
                    إزالة الموقع والمحفوظ
                  </button>
                </div>
              )}
            </section>

            {/* باقي الحقول اختيارية بالكامل — مطوية حتى يبقى النموذج سريعاً */}
            <details className="rounded-2xl border border-gray-200 dark:border-gray-700 bg-gray-50/60 dark:bg-gray-900/30 p-3">
              <summary className="cursor-pointer min-h-[44px] flex items-center text-xs font-bold text-gray-600 dark:text-gray-300">
                بيانات إضافية (اختيارية) — ملاحظة{isExternalClass ? '' : '، رقم الشبكة الظاهرة'}
              </summary>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2">
                {!isExternalClass && (
                  <div>
                    <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1.5">رقم الشبكة الظاهرة</label>
                    <input className={inputCls} value={form.visible_network_number} onChange={(e) => set('visible_network_number', e.target.value)} placeholder="رقم الشبكة كما يظهر للفني" dir="ltr" />
                  </div>
                )}
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1.5">{isExternalClass ? 'ملاحظة التركيب' : 'ملاحظة'}</label>
                  <textarea className={inputCls} rows={2} value={form.notes} onChange={(e) => set('notes', e.target.value)} placeholder={isExternalClass ? 'مثال: برج الحي، عمود الإنارة، ارتفاع التركيب…' : 'أي تفاصيل إضافية عن الجهاز أو التركيب…'} />
                </div>
              </div>
            </details>

            <p className="text-[11px] leading-relaxed text-gray-500 dark:text-gray-400 bg-blue-50/70 dark:bg-blue-500/10 rounded-lg px-3 py-2">
              سيُطابق الجهاز مع MikroTik Neighbors بالاسم أو الهوية أو IP أو MAC، وإن لم يظهر بعد فسيُفعَّل تلقائياً عند أول ظهور له.
            </p>
          </form>
        </div>

        <div className="flex-shrink-0 bg-gray-50 dark:bg-gray-900/70 border-t border-gray-100 dark:border-gray-700/50 px-5 py-3.5 flex items-center justify-end gap-2 z-10">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl text-sm font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
          >
            إلغاء
          </button>
          <button
            type="submit"
            form="device-modal-form"
            disabled={mutation.isPending || (canEdit === false)}
            className="btn btn-success flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium transition-all disabled:opacity-60 cursor-pointer"
          >
            {mutation.isPending && <Loader2 size={14} className="animate-spin" />}
            {isEdit ? 'حفظ التعديلات' : 'إضافة الجهاز'}
          </button>
        </div>
      </div>
    </div>
  )
}
