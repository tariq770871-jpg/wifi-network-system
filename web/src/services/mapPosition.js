import { usersApi } from './users.service'
import { useAuthStore } from '../hooks/useAuth'

// حفظ آخر موقع لكل حساب على حدة. الإرسال للخادم مؤجّل ومجمَّع حتى لا نُغرِق
// الخادم أثناء تحريك الخريطة، والنسخة المحلية تُكتب فوراً كم fallback لكل مستخدم.
const pending = {}
let flushTimer = null

const storageKey = () => {
  const id = useAuthStore.getState().user?.id || 'guest'
  return `wifi_map_position_${id}`
}

const flush = () => {
  flushTimer = null
  const batch = { ...pending }
  Object.keys(pending).forEach((k) => delete pending[k])
  Object.entries(batch).forEach(([source, point]) => {
    usersApi.updateMapPosition({ source, ...point }).catch(() => { /* الفشل لا يوقف الخريطة */ })
  })
}

/** قراءة مواقع هذا الحساب من التخزين المحلي (fallback عند تعذّر الوصول للخادم) */
export function getStoredMapPosition() {
  try {
    return JSON.parse(localStorage.getItem(storageKey()) || 'null')
  } catch {
    return null
  }
}

/**.source: 'gps' | 'manual' */
export function saveMapPosition(source, lat, lng, zoom) {
  if (source !== 'gps' && source !== 'manual') return
  const la = Number(lat)
  const ln = Number(lng)
  const z = Number(zoom)
  if (!Number.isFinite(la) || !Number.isFinite(ln) || Math.abs(la) > 90 || Math.abs(ln) > 180) return

  const point = {
    lat: la,
    lng: ln,
    zoom: Number.isFinite(z) ? Math.min(19, Math.max(3, Math.round(z))) : 16,
    at: new Date().toISOString(),
  }

  try {
    const current = JSON.parse(localStorage.getItem(storageKey()) || '{}') || {}
    current[source] = point
    localStorage.setItem(storageKey(), JSON.stringify(current))
  } catch { /* التخزين غير متاح */ }

  pending[source] = point
  if (flushTimer) clearTimeout(flushTimer)
  flushTimer = setTimeout(flush, 1500)
}
