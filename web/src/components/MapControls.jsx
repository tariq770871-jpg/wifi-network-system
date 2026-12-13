import { useState, useEffect, useRef, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMap } from 'react-leaflet'
import { Crosshair, Satellite, Map as MapIcon, Loader2, MapPin, WifiOff, Download, Menu, X, Maximize2, Minimize2, Plus } from 'lucide-react'
import toast from 'react-hot-toast'
import L from '../lib/leaflet-setup'
import { usersApi } from '../services/users.service'
import { mapTilesApi } from '../services/mapTiles.service'
import { saveMapPosition, getStoredMapPosition } from '../services/mapPosition'

// لون الهوية الأساسي — نفس قيمة --color-primary في التوكنات (Leaflet يحتاج قيمة صريحة)
const PRIMARY_HEX = '#1976D2'

// Custom icon for user location marker
const userLocationIcon = L.divIcon({
  html: `<div style="width:18px;height:18px;background:PRIMARY_HEX;border:3px solid white;border-radius:50%;box-shadow:0 2px 8px rgba(25,118,210,0.5);"></div>
         <div style="position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);width:36px;height:36px;background:rgba(25,118,210,0.15);border-radius:50%;"></div>`,
  iconSize: [36, 36],
  iconAnchor: [18, 18],
  className: '',
})

const ACCURACY_MESSAGES = {
  1: 'رفضت إذن الموقع — اسمح بالموقع لهذا الموقع من إعدادات المتصفح (اختر "الموقع الدقيق") ثم اضغط زر تحديد الموقع مرة أخرى',
  2: 'الموقع غير متوفر — تأكد من تشغيل GPS / خدمات الموقع في جهازك وأنك في مكان مكشوف',
  3: 'انتهت مهلة تحديد الموقع — أعد المحاولة، وأفضل دقة تكون في الهواء الطلق',
}

/** Locate Me button - GPS locate with accuracy refinement, plus manual mode:
 *  desktops have no GPS receiver, so browsers fall back to WiFi/IP estimates
 *  that can point to a faraway country. Manual mode lets the user click the
 *  map to pin their true position exactly. */
export function LocateControl() {
  const map = useMap()
  const [locating, setLocating] = useState(false)
  const [located, setLocated] = useState(false)
  const [error, setError] = useState(null)
  const [accuracy, setAccuracy] = useState(null)
  const [manualMode, setManualMode] = useState(false)
  const [isManual, setIsManual] = useState(false)
  const [lowAccuracy, setLowAccuracy] = useState(false)
  const [placeName, setPlaceName] = useState(null)
  const markerRef = useRef(null)
  const circleRef = useRef(null)
  const watchIdRef = useRef(null)
  const stopTimerRef = useRef(null)
  const bestRef = useRef(null)
  const geocodeRef = useRef({ t: 0, lat: null, lng: null })

  const stopWatch = () => {
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current)
      watchIdRef.current = null
    }
    if (stopTimerRef.current) {
      clearTimeout(stopTimerRef.current)
      stopTimerRef.current = null
    }
  }

  const placeMarker = (latlng, tooltip) => {
    if (markerRef.current) {
      markerRef.current.setLatLng(latlng)
    } else {
      markerRef.current = L.marker(latlng, { icon: userLocationIcon }).addTo(map)
    }
    markerRef.current.bindTooltip(tooltip, { permanent: false, direction: 'top' })
  }

  /** جلب اسم المدينة والمحافظة من الإحداثيات (Nominatim / OpenStreetMap — بالعربية) */
  const lookupPlace = async (lat, lng) => {
    const now = Date.now()
    const g = geocodeRef.current
    const movedFar = g.lat === null || Math.abs(lat - g.lat) + Math.abs(lng - g.lng) > 0.05
    if (g.t && now - g.t < 4000 && !movedFar) return
    g.t = now
    g.lat = lat
    g.lng = lng
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lng}&format=json&zoom=10&accept-language=ar`)
      if (!r.ok) return
      const d = await r.json()
      const a = d.address || {}
      const city = a.city || a.town || a.village || a.municipality || a.county || ''
      const gov = a.state || a.region || a.state_district || ''
      const name = [city, gov].filter(Boolean).join(' - ')
        || (d.display_name ? d.display_name.split(',').slice(0, 2).join(' - ') : '')
      if (name) setPlaceName(name)
    } catch { /* الشبكة غير متاحة — يُعاد المحاولة لاحقاً */ }
  }

  const applyFix = (pos) => {
    const { latitude, longitude, accuracy: acc } = pos.coords
    const latlng = [latitude, longitude]
    setIsManual(false)
    setLowAccuracy(acc > 1000)
    lookupPlace(latitude, longitude)
    // تكبير مناسب لمستوى الدقة: دقيق → أقرب، تقريبي → أوسع
    const zoom = acc < 30 ? 18 : acc < 100 ? 16 : acc < 500 ? 14 : 12
    // آخر موقع GPS لهذا الحساب يُحفظ مع مستوى التكبير ليُفتح به مستقبلاً
    saveMapPosition('gps', latitude, longitude, zoom)
    map.flyTo(latlng, zoom, { duration: 1.2 })
    placeMarker(
      latlng,
      acc <= 20 ? 'موقعك الحالي (دقة عالية)' : `دقة التحديد: ±${Math.round(acc)} متر`
    )
    if (circleRef.current) {
      circleRef.current.setLatLng(latlng).setRadius(acc)
    } else {
      circleRef.current = L.circle(latlng, {
        radius: acc,
        color: 'PRIMARY_HEX',
        weight: 1,
        fillColor: 'PRIMARY_HEX',
        fillOpacity: 0.08,
      }).addTo(map)
    }
    setAccuracy(Math.round(acc))
  }

  /** تحديد موقع يدوي: النقر على الخريطة يضع الموقع الحقيقي ويحفظه */
  const setManualPosition = (lat, lng, { fly = true } = {}) => {
    stopWatch()
    setLocating(false)
    setLocated(true)
    setIsManual(true)
    setLowAccuracy(false)
    setAccuracy(null)
    setManualMode(false)
    setError(null)
    const latlng = [lat, lng]
    if (fly) {
      map.flyTo(latlng, Math.max(map.getZoom(), 16), { duration: 1 })
    } else {
      map.setView(latlng, Math.max(map.getZoom(), 14))
    }
    placeMarker(latlng, 'موقعي (محدد يدوياً)')
    if (circleRef.current) {
      circleRef.current.remove()
      circleRef.current = null
    }
    saveMapPosition('manual', lat, lng, Math.max(map.getZoom(), 16))
    setPlaceName(null)
    lookupPlace(lat, lng)
  }

  // استعادة علامة آخر موقع محفوظ لهذا الحساب فقط — دون تحريك الخريطة،
  // لأن مركز الفعل يُحدد عبر أولوية الفتح في useMapStartupView.
  useEffect(() => {
    const stored = getStoredMapPosition()
    const saved = stored?.manual || stored?.gps
    if (saved && Number.isFinite(Number(saved.lat)) && Number.isFinite(Number(saved.lng))) {
      placeMarker([Number(saved.lat), Number(saved.lng)], 'آخر موقع محفوظ لحسابك')
      setLocated(true)
      setIsManual(!!stored.manual)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // وضع التحديد اليدوي: مؤشر تصويب + النقر على الخريطة يضع الموقع
  useEffect(() => {
    if (!manualMode) return
    const container = map.getContainer()
    container.style.cursor = 'crosshair'
    const onClick = (e) => setManualPosition(e.latlng.lat, e.latlng.lng)
    map.on('click', onClick)
    return () => {
      container.style.cursor = ''
      map.off('click', onClick)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manualMode, map])

  // إظهار اسم المدينة/المحافظة في تلميح العلامة عند توفره
  useEffect(() => {
    if (!placeName || !markerRef.current) return
    const base = isManual
      ? 'موقعي (محدد يدوياً)'
      : accuracy !== null && accuracy <= 20 ? 'موقعك الحالي (دقة عالية)'
        : `دقة التحديد: ±${accuracy} متر`
    markerRef.current.bindTooltip(`${base}<br/>${placeName}`, { permanent: false, direction: 'top' })
  }, [placeName, isManual, accuracy])

  const handleLocate = () => {
    if (!navigator.geolocation) {
      setError('متصفحك لا يدعم تحديد الموقع الجغرافي')
      return
    }
    setLocating(true)
    setError(null)
    setManualMode(false)
    setPlaceName(null)
    bestRef.current = null

    // المرحلة 1: إصلاح أولي سريع للانتقال للموقع
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        bestRef.current = pos
        applyFix(pos)
        setLocated(true)
        setLocating(false)

        // المرحلة 2: تنقية تدريجية عبر GPS حتى نصل لدقة جيدة أو تنتهي المهلة
        stopWatch()
        watchIdRef.current = navigator.geolocation.watchPosition(
          (p) => {
            if (!bestRef.current || p.coords.accuracy < bestRef.current.coords.accuracy) {
              bestRef.current = p
              applyFix(p)
            }
            if (p.coords.accuracy <= 20) stopWatch()
          },
          () => {},
          { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
        )
        stopTimerRef.current = setTimeout(stopWatch, 15000)
      },
      (err) => {
        setLocating(false)
        setError(ACCURACY_MESSAGES[err.code] || err.message)
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    )
  }

  // تنظيف عند إلغاء التركيب
  useEffect(() => () => stopWatch(), [])

  return (
    <>
      <div className="leaflet-top leaflet-right map-ctrl-locate">
        <div className="leaflet-control bg-white dark:bg-gray-800 rounded-xl shadow-lg border border-gray-200 dark:border-gray-700 overflow-hidden">
          <button
            onClick={handleLocate}
            disabled={locating}
            className={`flex items-center justify-center w-11 h-11 transition-colors ${
              locating ? 'text-gray-400 cursor-wait' :
              located && !isManual ? 'text-primary hover:bg-blue-50 dark:hover:bg-blue-500/10' :
              'text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
            }`}
            title="تحديد موقعي عبر GPS (للهاتف) أو تقدير الشبكة"
            aria-label="تحديد موقعي الحالي"
          >
            {locating ? <Loader2 size={18} className="animate-spin" /> : <Crosshair size={18} />}
          </button>
          <div className="h-px bg-gray-200 dark:bg-gray-700" />
          <button
            onClick={() => setManualMode((m) => !m)}
            className={`flex items-center justify-center w-11 h-11 transition-colors ${
              manualMode ? 'bg-primary text-white' :
              'text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
            }`}
            title="تحديد يدوي: انقر على الخريطة لوضع موقعك الحقيقي بدقة (الأنسب للكمبيوتر)"
            aria-label="تحديد موقعي يدوياً بالنقر على الخريطة"
          >
            <MapPin size={18} />
          </button>
        </div>
        {/* شارة الحالة */}
        {located && !locating && isManual && (
          <div
            className="leaflet-control mt-2 bg-emerald-50/95 dark:bg-emerald-900/80 backdrop-blur rounded-lg shadow border border-emerald-200 dark:border-emerald-700 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300 whitespace-nowrap max-w-[200px]"
          >
            ✓ موقع يدوي — حسب تحديدك على الخريطة
          </div>
        )}
        {located && !locating && !isManual && accuracy !== null && (
          <div
            className="leaflet-control mt-2 bg-white/95 dark:bg-gray-800/95 backdrop-blur rounded-lg shadow border border-gray-200 dark:border-gray-700 px-2.5 py-1 text-xs font-medium text-gray-700 dark:text-gray-200 whitespace-nowrap max-w-[160px]"
          >
            {accuracy <= 20 ? '✓ موقع دقيق' : accuracy <= 100 ? 'دقة جيدة' : 'دقة تقريبية'}: ±{accuracy}م
          </div>
        )}
        {/* اسم المدينة والمحافظة */}
        {located && placeName && (
          <div
            className="leaflet-control mt-2 bg-white/95 dark:bg-gray-800/95 backdrop-blur rounded-lg shadow border border-gray-200 dark:border-gray-700 px-2.5 py-1 text-xs font-semibold text-gray-800 dark:text-gray-100 whitespace-nowrap max-w-[240px]"
          >
            <MapPin size={11} className="inline mb-0.5" /> {placeName}
          </div>
        )}
        {/* تحذير الدقة المتدنية: تقدير شبكة/IP وليس GPS */}
        {lowAccuracy && !isManual && !locating && (
          <div
            className="leaflet-control mt-2 bg-amber-50/95 dark:bg-amber-900/80 backdrop-blur rounded-lg shadow border border-amber-200 dark:border-amber-700 px-3 py-2 text-xs text-amber-800 dark:text-amber-200 leading-relaxed max-w-[240px]"
          >
            <b>الموقع الظاهر بعيد عنك؟</b> الكمبيوتر لا يحتوي GPS والمتصفح يقدّر الموقع عبر WiFi/IP وقد يضعه في دولة أخرى.
            اضغط أيقونة الدبوس ثم انقر على موقعك الحقيقي على الخريطة، أو استخدم هاتفاً لدقة أفضل.
            <button
              onClick={() => setLowAccuracy(false)}
              className="mr-2 underline font-semibold"
              aria-label="إغلاق التحذير"
            >
              إغلاق
            </button>
          </div>
        )}
        {/* تعليمات وضع التحديد اليدوي */}
        {manualMode && (
          <div
            className="leaflet-control mt-2 bg-blue-50/95 dark:bg-blue-900/80 backdrop-blur rounded-lg shadow border border-blue-200 dark:border-blue-700 px-3 py-2 text-xs text-blue-700 dark:text-blue-200 leading-relaxed max-w-[240px]"
          >
            انقر على الخريطة في موقعك الحقيقي لتحديده كموقعك بدقة
            <button
              onClick={() => setManualMode(false)}
              className="mr-2 underline font-semibold"
              aria-label="إلغاء التحديد اليدوي"
            >
              إلغاء
            </button>
          </div>
        )}
        {/* رسالة الخطأ */}
        {error && (
          <div
            className="leaflet-control mt-2 bg-red-50/95 dark:bg-red-900/80 backdrop-blur rounded-lg shadow border border-red-200 dark:border-red-800 px-3 py-2 text-xs text-red-700 dark:text-red-300 max-w-[220px]"
          >
            {error}
            <button
              onClick={() => setError(null)}
              className="mr-2 underline font-semibold"
              aria-label="إغلاق التنبيه"
            >
              إغلاق
            </button>
          </div>
        )}
      </div>
    </>
  )
}

/** حفظ آخر إحداثية ومستوى تكبير رآها هذا الحساب، بعد توقف التحريك — تُستخدم كأولوية ثانية عند الفتح */
export function MapViewportSaver() {
  const map = useMap()
  useEffect(() => {
    let timer = null
    const onEnd = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        const center = map.getCenter()
        if (center) saveMapPosition('manual', center.lat, center.lng, map.getZoom())
      }, 2500)
    }
    map.on('moveend', onEnd)
    return () => {
      if (timer) clearTimeout(timer)
      map.off('moveend', onEnd)
    }
  }, [map])
  return null
}

/** مبدّل طبقات الخريطة.
 *  كل الطلبات تمر عبر الخادم (/api/map-tiles) فيُخزّن البلاطات تلقائياً،
 *  وطبقة Offline تقرأ الكاش فقط — فتعمل الخريطة دون إنترنت. */
const API_URL = import.meta.env.VITE_API_URL || '/api'
// أصل الخادم: تُزال لاحقة /api إن وجدت — نص فارغ يعني نفس الأصل (dev عبر Vite proxy)
const SERVER_ORIGIN = API_URL.replace(/\/api\/?$/, '')
const LAYER_PREF_KEY = 'wifi_map_layer'

const MAP_LAYERS = [
  { key: 'street', label: 'Street', icon: MapIcon, title: 'خريطة شوارع (Esri World Street Map) — تُحفظ بلاطاتها تلقائياً' },
  { key: 'satellite', label: 'Satellite', icon: Satellite, title: 'صور قمر صناعي (Esri) — تُحفظ بلاطاتها تلقائياً' },
  { key: 'offline', label: 'Offline', icon: WifiOff, title: 'البلاطات المحلية المحفوظة فقط — تعمل دون إنترنت' },
]
const VALID_LAYERS = MAP_LAYERS.map((l) => l.key)

const tileUrl = (key) => `${SERVER_ORIGIN}/api/map-tiles/${key}/{z}/{x}/{y}.png`

/** زر ملء الشاشة — يستخدم Fullscreen API إن وُجد، ويعتمد على توسيط CSS داخل WebView/Tailscale إن لم يُوجد */
export function FullscreenControl() {
  const map = useMap()
  const [full, setFull] = useState(false)
  const cssModeRef = useRef(false)

  const applyCss = useCallback((active) => {
    const el = map.getContainer()
    el.classList.toggle('map-fullscreen', active)
    document.body.classList.toggle('map-fullscreen-active', active)
    cssModeRef.current = active
    setFull(active)
    setTimeout(() => map.invalidateSize(), 180)
  }, [map])

  const toggle = useCallback(() => {
    const el = map.getContainer()
    if (full) {
      if (cssModeRef.current) {
        applyCss(false)
      } else if (document.fullscreenElement || document.webkitFullscreenElement) {
        const exit = document.exitFullscreen || document.webkitExitFullscreen
        Promise.resolve(exit?.call(document)).catch(() => {})
      } else {
        applyCss(false)
      }
      return
    }
    const req = el.requestFullscreen || el.webkitRequestFullscreen
    if (req) {
      Promise.resolve(req.call(el)).catch(() => applyCss(true))
    } else {
      applyCss(true)
    }
  }, [applyCss, full, map])

  useEffect(() => {
    const sync = () => {
      const active = !!(document.fullscreenElement || document.webkitFullscreenElement)
      if (!cssModeRef.current) {
        setFull(active)
        setTimeout(() => map.invalidateSize(), 180)
      }
    }
    const onKey = (e) => {
      // الوضع الاحتياطي (CSS) لا يخبرنا المتصفح بالخروج — نعالج Escape يدوياً
      if (e.key === 'Escape' && cssModeRef.current) applyCss(false)
    }
    document.addEventListener('fullscreenchange', sync)
    document.addEventListener('webkitfullscreenchange', sync)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('fullscreenchange', sync)
      document.removeEventListener('webkitfullscreenchange', sync)
      window.removeEventListener('keydown', onKey)
      map.getContainer()?.classList.remove('map-fullscreen')
      document.body.classList.remove('map-fullscreen-active')
      cssModeRef.current = false
    }
  }, [applyCss, map])

  return (
    <div className="leaflet-top leaflet-right map-ctrl-fullscreen">
      <div className="leaflet-control bg-white dark:bg-gray-800 rounded-xl shadow-lg border border-gray-200 dark:border-gray-700">
        <button
          onClick={toggle}
          className="flex items-center justify-center w-11 h-11 rounded-xl text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
          title={full ? 'الخروج من ملء الشاشة' : 'ملء الشاشة'}
          aria-label={full ? 'الخروج من ملء الشاشة' : 'ملء الشاشة'}
        >
          {full ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
        </button>
      </div>
    </div>
  )
}

/** زر إضافة جهاز سريع — يفتح نموذج إضافة الجهاز في تبويب الأجهزة مع الشبكة المختارة */
export function AddDeviceControl() {
  const navigate = useNavigate()
  return (
    <div className="leaflet-top leaflet-right map-ctrl-layers">
      <div className="leaflet-control bg-white dark:bg-gray-800 rounded-xl shadow-lg border border-gray-200 dark:border-gray-700">
        <button
          onClick={() => navigate('/devices', { state: { openAddDevice: true } })}
          className="flex items-center justify-center w-11 h-11 rounded-xl text-primary bg-blue-50 dark:bg-blue-500/10 hover:bg-blue-100 dark:hover:bg-blue-500/20 transition-colors"
          title="إضافة جهاز"
          aria-label="إضافة جهاز"
        >
          <Plus size={19} />
        </button>
      </div>
    </div>
  )
}

export function LayerToggle({ children } = {}) {
  const map = useMap()
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [layer, setLayer] = useState('street')
  const [offlineMissing, setOfflineMissing] = useState(false)
  const [cachedTiles, setCachedTiles] = useState(null)
  const [caching, setCaching] = useState(false)
  const [autoCaching, setAutoCaching] = useState(false)
  const layersRef = useRef({})
  const autoCacheTimerRef = useRef(null)
  const lastAutoCacheRef = useRef({ key: '', at: 0 })
  const lastAutoCacheAtRef = useRef(0)
  const initialCacheDoneRef = useRef(false)

  // إنشاء الطبقات مرة واحدة — كلها عبر الخادم ليتم كاش البلاطات آلياً
  useEffect(() => {
    let errCount = 0
    const street = L.tileLayer(tileUrl('street'), {
      attribution: '&copy; Esri — World Street Map',
      maxZoom: 19,
    })
    const satellite = L.tileLayer(tileUrl('satellite'), {
      attribution: '&copy; Esri',
      maxZoom: 19,
    })
    const offline = L.tileLayer(tileUrl('offline'), {
      attribution: 'بلاطات محلية',
      maxZoom: 19,
    })
    offline.on('tileerror', () => {
      errCount += 1
      if (errCount >= 6) setOfflineMissing(true)
    })
    offline.on('tileload', () => setOfflineMissing(false))

    layersRef.current = { street, satellite, offline }
    return () => {
      Object.values(layersRef.current).forEach((l) => l?.remove())
      layersRef.current = {}
    }
  }, [map])

  // تطبيق الطبقة المختارة (بما فيها التفضيل المحمّل من قاعدة البيانات)
  useEffect(() => {
    const ls = layersRef.current
    if (!ls.street) return
    ls.street.remove()
    ls.satellite.remove()
    ls.offline.remove()
    if (layer === 'street') ls.street.addTo(map)
    if (layer === 'satellite') ls.satellite.addTo(map)
    if (layer === 'offline') ls.offline.addTo(map)
  }, [layer, map])

  // طبقة Offline بلا بلاطات محفوظة لهذه المنطقة تترك الخريطة فارغة — سقوط تلقائي للشوارع مع تنبيه
  useEffect(() => {
    if (layer === 'offline' && offlineMissing) {
      setLayer('street')
      try { localStorage.setItem(LAYER_PREF_KEY, 'street') } catch { /* تجاهل */ }
      toast('لا توجد بلاطات محفوظة لهذه المنطقة — تم التبديل لطبقة الشوارع', { icon: '⚠️' })
    }
  }, [offlineMissing, layer])

  const loadStatus = () => {
    mapTilesApi.getStatus()
      .then((resp) => setCachedTiles(resp?.data?.cached_tiles ?? null))
      .catch(() => setCachedTiles(null))
  }

  /** حفظ تلقائي لبلاطات المنطقة الحالية (شارع + قمر) دون ضغط زر.
   *  يعمل بعد توقف حركة الخريطة، ويُخفَّض لتكرار نفس المنطقة خلال 90 ثانية. */
  const cacheCurrentArea = useCallback(async ({ silent = true, force = false } = {}) => {
    if (navigator.onLine === false) return
    if (!force && layer === 'offline') return

    const center = map.getCenter()
    const bounds = map.getBounds()
    if (!center || !bounds) return
    const rawRadius = map.distance(center, bounds.getNorthEast()) * 0.8
    const radius = Math.round(Math.max(200, Math.min(5000, rawRadius || 800)))
    const zoom = map.getZoom()
    const key = `${center.lat.toFixed(3)}:${center.lng.toFixed(3)}:${zoom}`
    const now = Date.now()
    const last = lastAutoCacheRef.current
    // حدّ أدنى عام بين طلبات الكاش التلقائي حتى لا نُغرِق مزوّد البلاطات عند التحريك
    if (!force && (now - lastAutoCacheAtRef.current < 180000 || (last.key === key && now - last.at < 90000))) return
    lastAutoCacheRef.current = { key, at: now }
    lastAutoCacheAtRef.current = now

    setAutoCaching(true)
    try {
      const base = {
        lat: center.lat,
        lng: center.lng,
        radius_m: radius,
        zoom_min: Math.max(8, Math.floor(zoom) - 1),
        zoom_max: Math.min(18, Math.ceil(zoom) + 1),
      }
      const results = await Promise.all([
        mapTilesApi.cacheArea({ ...base, layer: 'street' }),
        mapTilesApi.cacheArea({ ...base, layer: 'satellite' }),
      ])
      mapTilesApi.getStatus()
        .then((resp) => setCachedTiles(resp?.data?.cached_tiles ?? null))
        .catch(() => {})
      if (!silent) {
        const saved = results.reduce((sum, r) => sum + (r?.data?.tiles_saved || 0), 0)
        toast.success(saved > 0 ? `تم حفظ ${saved} بلاطة جديدة` : 'هذه المنطقة محفوظة مسبقاً')
      }
    } catch {
      // الكاش تحسين اختياري — فشل المزوّد لا يوقف عرض الخريطة
    } finally {
      setAutoCaching(false)
    }
  }, [map, layer])

  // بعد توقف التحريك/التكبير — لا نطلب كاش مع كل حركة إصبع/عجلة
  useEffect(() => {
    const schedule = () => {
      if (autoCacheTimerRef.current) clearTimeout(autoCacheTimerRef.current)
      autoCacheTimerRef.current = setTimeout(() => cacheCurrentArea(), 1500)
    }
    map.on('moveend zoomend', schedule)
    return () => {
      if (autoCacheTimerRef.current) clearTimeout(autoCacheTimerRef.current)
      map.off('moveend zoomend', schedule)
    }
  }, [map, cacheCurrentArea])

  // أول فتح للخريطة: ملأ كاش المنطقة الحالية مرة واحدة بعد تجهيز الطبقات
  useEffect(() => {
    if (initialCacheDoneRef.current) return
    const timer = setTimeout(() => {
      if (initialCacheDoneRef.current) return
      initialCacheDoneRef.current = true
      cacheCurrentArea({ force: true })
    }, 1200)
    return () => clearTimeout(timer)
  }, [cacheCurrentArea])

  // استعادة تفضيل المستخدم: قاعدة البيانات أولاً، ثم التخزين المحلي كاحتياط
  useEffect(() => {
    let active = true
    let saved = null
    try { saved = localStorage.getItem(LAYER_PREF_KEY) } catch { /* التخزين غير متاح */ }
    if (VALID_LAYERS.includes(saved)) setLayer(saved)

    usersApi.getMapLayer()
      .then((resp) => {
        const fromDb = resp?.data?.map_layer
        if (active && VALID_LAYERS.includes(fromDb)) {
          setLayer(fromDb)
          try { localStorage.setItem(LAYER_PREF_KEY, fromDb) } catch { /* تجاهل */ }
        }
      })
      .catch(() => { /* المستخدم غير مسجل — التفضيل المحلي يبقى صالحاً */ })
    loadStatus()
    return () => { active = false }
  }, [])

  const select = (key) => {
    setLayer(key)
    try { localStorage.setItem(LAYER_PREF_KEY, key) } catch { /* تجاهل */ }
    usersApi.updateMapLayer(key).catch(() => { /* الفشل لا يمنع تغيير الخريطة */ })
  }

  // زر سريع: حفظ بلاطات المنطقة الحالية بالطبقتين العادية والقمر الصناعي
  const cacheCurrentView = async () => {
    setCaching(true)
    try {
      const center = map.getCenter()
      const zoom = map.getZoom()
      const base = {
        lat: center.lat,
        lng: center.lng,
        radius_m: 800,
        zoom_min: Math.max(8, zoom - 2),
        zoom_max: Math.min(18, zoom + 2),
      }
      const results = await Promise.all([
        mapTilesApi.cacheArea({ ...base, layer: 'street' }),
        mapTilesApi.cacheArea({ ...base, layer: 'satellite' }),
      ])
      const saved = results.reduce((sum, r) => sum + (r?.data?.tiles_saved || 0), 0)
      toast.success(saved > 0 ? `تم حفظ ${saved} بلاطة جديدة` : 'هذه المنطقة محفوظة مسبقاً')
      loadStatus()
    } catch (err) {
      toast.error(err?.response?.data?.error || 'تعذّر حفظ بلاطات الخريطة')
    } finally {
      setCaching(false)
    }
  }

  // إغلاق الدرج بلوحة المفاتيح (مناسب للكمبيوتر والأجهزة التي لوحة مفاتيحها خارجية)
  useEffect(() => {
    if (!drawerOpen) return undefined
    const onKey = (e) => { if (e.key === 'Escape') setDrawerOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [drawerOpen])

  return (
    <div className="leaflet-top leaflet-right map-ctrl-drawer">
      {/* زر البرجر — يفتح/يغلق درج الطبقات ودليل العلامات */}
      <div className="leaflet-control bg-white dark:bg-gray-800 rounded-xl shadow-lg border border-gray-200 dark:border-gray-700">
        <button
          onClick={() => setDrawerOpen((v) => !v)}
          className="relative flex items-center justify-center w-11 h-11 rounded-xl text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
          title="الطبقات ودليل الخريطة"
          aria-label={drawerOpen ? 'إغلاق قائمة الخريطة' : 'فتح قائمة الخريطة'}
          aria-expanded={drawerOpen}
        >
          {drawerOpen ? <X size={18} /> : <Menu size={18} />}
          {autoCaching && (
            <span className="absolute top-1 left-1 w-2.5 h-2.5 rounded-full bg-blue-500 ring-2 ring-white dark:ring-gray-800" title="جارٍ الحفظ التلقائي" />
          )}
        </button>
      </div>

      {drawerOpen && (
        <div className="leaflet-control mt-2 w-[min(260px,calc(100vw-2rem))] max-h-[calc(100vh-9rem)] overflow-y-auto bg-white/95 dark:bg-gray-800/95 backdrop-blur rounded-xl shadow-lg border border-gray-200 dark:border-gray-700 text-right" dir="rtl">
          <div className="px-3 pt-3 pb-1 text-xs font-bold text-gray-700 dark:text-gray-200">طبقات الخريطة</div>
          <div className="p-2 space-y-1">
            {MAP_LAYERS.map(({ key, label, icon: Icon, title }) => (
              <button
                key={key}
                onClick={() => select(key)}
                className={`flex items-center gap-2 w-full px-3 min-h-[44px] rounded-lg text-sm font-medium transition-colors ${
                  layer === key
                    ? 'text-primary bg-blue-50 dark:bg-blue-500/10'
                    : 'text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
                }`}
                title={title}
                aria-pressed={layer === key}
              >
                <Icon size={16} />
                <span>{key === 'street' ? 'خريطة شوارع' : key === 'satellite' ? 'قمر صناعي' : 'بدون إنترنت'}</span>
              </button>
            ))}
          </div>

          <div className="h-px bg-gray-200 dark:bg-gray-700" />
          <div className="p-2">
            <button
              onClick={cacheCurrentView}
              disabled={caching}
              className="flex items-center gap-2 w-full px-3 min-h-[44px] rounded-lg text-sm font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50"
              title="حفظ بلاطات المنطقة الحالية يدوياً — الحفظ التلقائي يعمل عند تحريك الخريطة"
            >
              {caching ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
              كاش المنطقة
            </button>
          </div>

          {autoCaching && (
            <div className="mx-2 mb-2 bg-blue-50 dark:bg-blue-900/40 rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-blue-700 dark:text-blue-200">
              <Loader2 size={11} className="inline animate-spin ml-1" /> جارٍ الحفظ التلقائي للخريطة…
            </div>
          )}
          {cachedTiles !== null && (
            <div className="mx-2 mb-2 text-[11px] font-medium text-gray-500 dark:text-gray-400" title="عدد بلاطات الخريطة المحفوظة محلياً">
              محفوظ للعمل دون إنترنت: {cachedTiles} بلاطة
            </div>
          )}
          {layer === 'offline' && offlineMissing && !autoCaching && (
            <div className="mx-2 mb-2 bg-amber-50 dark:bg-amber-900/40 rounded-lg px-2.5 py-2 text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
              لا توجد بلاطات محلية هنا بعد — حرّك الخريطة ليُحفظ تلقائياً، أو اضغط «كاش المنطقة»
            </div>
          )}

          {children && (
            <>
              <div className="h-px bg-gray-200 dark:bg-gray-700" />
              <div className="px-3 pt-3 pb-1 text-xs font-bold text-gray-700 dark:text-gray-200">دليل العلامات</div>
              <div className="px-3 pb-3 space-y-1.5">{children}</div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
