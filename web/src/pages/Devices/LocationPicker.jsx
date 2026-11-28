import { useState, useRef, useEffect } from 'react'
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import { Crosshair, Loader2, Map as MapIcon, Satellite } from 'lucide-react'
import L from '../../lib/leaflet-setup'
import toast from 'react-hot-toast'
import { useMapStartupView } from '../../hooks/useMapStartupView'
import { saveMapPosition } from '../../services/mapPosition'
import { MapViewportSaver } from '../../components/MapControls'

// تمر كل البلاطات عبر الخادم فيُحفظ تلقائياً للعمل دون إنترنت
// (المصدر المباشر OpenStreetMap غير متاح من هذه البيئة)
const API_URL = import.meta.env.VITE_API_URL || '/api'
const SERVER_ORIGIN = API_URL.replace(/\/api\/?$/, '')

const GEO_ERROR_MESSAGES = {
  1: 'رفضت إذن الموقع — اسمح بالموقع لهذا الموقع من إعدادات المتصفح (الموقع الدقيق) ثم اضغط زر GPS مرة أخرى',
  2: 'الموقع غير متوفر — تأكد من تشغيل GPS وأنك في مكان مكشوف',
  3: 'انتهت مهلة تحديد الموقع — أعد المحاولة',
}

const pinIcon = L.divIcon({
  html: `<div style="width:20px;height:20px;background:#1976D2;border:3px solid white;border-radius:50%;box-shadow:0 2px 8px rgba(25,118,210,0.5);"></div>`,
  iconSize: [26, 26],
  iconAnchor: [13, 13],
  className: '',
})

function ClickCatcher({ onSelect }) {
  useMapEvents({
    click: (e) => {
      saveMapPosition('manual', e.latlng.lat, e.latlng.lng, 16)
      onSelect({ lat: e.latlng.lat, lng: e.latlng.lng, source: 'manual', accuracy: null })
    },
  })
  return null
}

function Flyer({ target }) {
  const map = useMap()
  useEffect(() => {
    if (target?.lat) map.flyTo([target.lat, target.lng], Math.max(map.getZoom(), 16), { duration: 0.8 })
  }, [target, map])
  return null
}

/**
 * منتقي موقع الجهاز: زر GPS (يلتقط الموقع والدقة تلقائياً) أو النقر على الخريطة (يدوي)
 * onPick({ lat, lng, source: 'gps'|'manual', accuracy })
 */
export default function LocationPicker({ value, onPick, manualFocusToken = 0 }) {
  const startupView = useMapStartupView()
  const [locating, setLocating] = useState(false)
  // FEATURE: رسالة رفض الصلاحية تبقى ظاهرة — لا تختفي مع Toast ولا تُحوّل الصفحة صامتة
  const [geoError, setGeoError] = useState(null)
  // التحديد اليدوي يفتح الخريطة الفضائية مباشرة — أوضح في قراءة الموقع
  const [layer, setLayer] = useState(value?.source === 'manual' ? 'satellite' : 'street')
  const watchRef = useRef(null)
  const bestRef = useRef(null)

  useEffect(() => {
    if (value?.source === 'manual') {
      setLayer('satellite')
      setGeoError(null)
    }
  }, [value?.source])

  // FEATURE: طلب التحديد اليدوي من النموذج يفتح الخريطة الفضائية فوراً — بلا انتظار GPS
  useEffect(() => {
    if (manualFocusToken > 0) {
      setLayer('satellite')
      setGeoError(null)
    }
  }, [manualFocusToken])

  useEffect(() => () => {
    if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current)
  }, [])

  const handleGps = () => {
    if (!navigator.geolocation) {
      setGeoError('متصفحك لا يدعم تحديد الموقع الجغرافي — يمكنك تحديد الموقع بالضغط على الخريطة')
      toast.error('متصفحك لا يدعم تحديد الموقع الجغرافي')
      return
    }
    setLocating(true)
    setGeoError(null)
    bestRef.current = null
    // أول إصلاح سريع ثم تنقية عبر watch حتى أفضل دقة أو مهلة — الدقة تُحفظ مع الإحداثية
    const finish = (pos) => {
      bestRef.current = pos
      saveMapPosition('gps', pos.coords.latitude, pos.coords.longitude, 16)
      onPick({
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        source: 'gps',
        accuracy: Math.round(pos.coords.accuracy),
      })
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        finish(pos)
        if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current)
        watchRef.current = navigator.geolocation.watchPosition(
          (p) => {
            if (!bestRef.current || p.coords.accuracy < bestRef.current.coords.accuracy) finish(p)
            if (p.coords.accuracy <= 20 && watchRef.current !== null) {
              navigator.geolocation.clearWatch(watchRef.current)
              watchRef.current = null
              setLocating(false)
            }
          },
          () => {},
          { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
        )
        setTimeout(() => {
          if (watchRef.current !== null) {
            navigator.geolocation.clearWatch(watchRef.current)
            watchRef.current = null
            setLocating(false)
          }
        }, 15000)
      },
      (err) => {
        setLocating(false)
        const message = GEO_ERROR_MESSAGES[err?.code] || err?.message || 'تعذر تحديد الموقع'
        setGeoError(message)
        toast.error(message, { duration: 7000 })
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    )
  }

  return (
    <div className="relative">
      {/* FEATURE: التحديد اليدوي ظاهر من البداية — لا ينتظر نجاح GPS أو تحميل الخريطة */}
      <div className="mb-2 flex items-center justify-between gap-2 flex-wrap rounded-xl bg-blue-50 dark:bg-blue-500/10 px-3 py-2 text-[11px] leading-relaxed text-blue-800 dark:text-blue-200" role="status">
        <span className="flex-1 min-w-[180px]">يمكنك تحديد الموقع يدوياً بالنقر على الخريطة مباشرة، أو استخدام زر GPS.</span>
        <button
          type="button"
          onClick={() => setLayer('satellite')}
          className="min-h-[44px] px-3 rounded-lg bg-blue-600 text-white font-bold hover:bg-blue-700 transition-colors"
        >
          فتح الخريطة الفضائية
        </button>
      </div>
      {geoError && (
        <div
          role="alert"
          className="mb-2 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 text-xs leading-relaxed text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
        >
          <span className="flex-1">{geoError}</span>
          <button
            type="button"
            onClick={() => setGeoError(null)}
            aria-label="إغلاق رسالة الموقع"
            className="min-w-[44px] min-h-[32px] rounded-lg font-bold underline"
          >
            إغلاق
          </button>
        </div>
      )}
      {!value?.lat && !startupView ? (
        <div style={{ height: 260 }} className="flex items-center justify-center gap-2 text-xs text-gray-500 dark:text-gray-400">
          <Loader2 size={14} className="animate-spin" /> جارٍ تجهيز الخريطة...
        </div>
      ) : (
      <MapContainer
        center={value?.lat ? [value.lat, value.lng] : (startupView?.center || [24.7136, 46.6753])}
        zoom={value?.lat ? 16 : (startupView?.zoom || 6)}
        style={{ height: 260, width: '100%', borderRadius: 12 }}
        className="z-0"
      >
        <MapViewportSaver />
        <TileLayer
          key={layer}
          url={`${SERVER_ORIGIN}/api/map-tiles/${layer}/{z}/{x}/{y}.png`}
          attribution={layer === 'satellite' ? '&copy; Esri — World Imagery' : '&copy; Esri — World Street Map'}
          maxZoom={19}
        />
        <ClickCatcher onSelect={onPick} />
        <Flyer target={locating ? null : value} />
        {value?.lat && <Marker position={[value.lat, value.lng]} icon={pinIcon} />}
      </MapContainer>
      )}

      {/* شريط الأدوات العائم — z فوق طبقات leaflet */}
      <div className="absolute top-2 right-2 z-[500] flex flex-col gap-1.5">
        <button
          type="button"
          onClick={() => setLayer('satellite')}
          title="الخريطة الفضائية — أوضح للتحديد اليدوي"
          aria-label="الخريطة الفضائية"
          className={`flex items-center justify-center w-11 h-11 rounded-lg shadow-lg border transition-colors ${layer === 'satellite' ? 'bg-emerald-500 text-white border-emerald-500' : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-200 border-gray-200 dark:border-gray-700 hover:bg-emerald-50 dark:hover:bg-emerald-500/10'}`}
        >
          <Satellite size={16} />
        </button>
        <button
          type="button"
          onClick={() => setLayer('street')}
          title="خريطة الشوارع"
          aria-label="خريطة الشوارع"
          className={`flex items-center justify-center w-11 h-11 rounded-lg shadow-lg border transition-colors ${layer === 'street' ? 'bg-blue-500 text-white border-blue-500' : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-200 border-gray-200 dark:border-gray-700 hover:bg-blue-50 dark:hover:bg-blue-500/10'}`}
        >
          <MapIcon size={16} />
        </button>
        <button
          type="button"
          onClick={handleGps}
          disabled={locating}
          title="استخدام موقعي الحالي عبر GPS (للهاتف)"
          aria-label="استخدام موقعي الحالي عبر GPS"
          className="flex items-center justify-center w-11 h-11 bg-white dark:bg-gray-800 rounded-lg shadow-lg border border-gray-200 dark:border-gray-700 text-primary hover:bg-blue-50 dark:hover:bg-blue-500/10 transition-colors disabled:opacity-60"
        >
          {locating ? <Loader2 size={16} className="animate-spin" /> : <Crosshair size={16} />}
        </button>
      </div>

      {/* تلميح الاستخدام + شارة المصدر */}
      <div className="absolute bottom-2 left-2 right-2 z-[500] flex items-center justify-between gap-2 pointer-events-none">
        <span className="text-[11px] px-2 py-1 rounded-lg bg-white/95 dark:bg-gray-800/95 backdrop-blur shadow border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300">
          انقر على الخريطة للتحديد اليدوي، أو استخدم زر GPS
        </span>
        {value?.source && (
          <span className={`text-[11px] px-2 py-1 rounded-lg shadow font-medium ${
            value.source === 'gps' ? 'bg-emerald-500 text-white' : 'bg-blue-500 text-white'
          }`}>
            {value.source === 'gps' ? `GPS ±${value.accuracy ?? '?'}م` : 'تحديد يدوي'}
          </span>
        )}
      </div>
    </div>
  )
}
