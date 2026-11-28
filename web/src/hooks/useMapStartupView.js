import { useEffect, useState } from 'react'
import { usersApi } from '../services/users.service'
import { useAuthStore } from './useAuth'

// الإحداثية الثابتة هي الخيار الاحتياطي الأخير فقط — لا تُستخدم مع وجود أي موقع محفوظ للحساب
export const DEFAULT_MAP_VIEW = { center: [24.7136, 46.6753], zoom: 13, source: 'default' }

const isValid = (p) => {
  if (!p) return false
  const lat = Number(p.lat)
  const lng = Number(p.lng)
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
}

function resolveView(data) {
  const gps = data?.gps
  const manual = data?.manual
  const chosen = isValid(gps) ? gps : (isValid(manual) ? manual : null)
  if (!chosen) return DEFAULT_MAP_VIEW
  const rawZoom = Number(chosen.zoom)
  const zoom = Number.isFinite(rawZoom) ? Math.min(19, Math.max(3, Math.round(rawZoom))) : 16
  return {
    center: [Number(chosen.lat), Number(chosen.lng)],
    zoom,
    source: isValid(gps) ? 'gps' : 'manual',
  }
}

/**
 * أولوية فتح الخريطة لكل مستخدم على حدة:
 * 1) آخر موقع GPS لهذا الحساب (مع التكبير)  2) آخر إحداثية اختارها الحساب نفسه  3) الافتراضي
 * يُرجع null حتى تنتهي القراءة، ليُنتظر قبل إنشاء الخريطة فلا تظهر قفزة إلى الرياض.
 */
export function useMapStartupView() {
  const [view, setView] = useState(null)

  useEffect(() => {
    let active = true
    let settled = false
    let timer = null
    const finish = (data) => { if (active) setView(resolveView(data)) }

    // fallback محلي خاص بنفس الحساب — فوري عند عدم الاتصال، ولا ينتظر مهلة الشبكة الطويلة
    const localFallback = () => {
      const id = useAuthStore.getState().user?.id || 'guest'
      let saved = null
      try { saved = JSON.parse(localStorage.getItem(`wifi_map_position_${id}`) || 'null') } catch { /* لا شيء */ }
      finish(saved)
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      localFallback()
      return () => { active = false }
    }

    // في الشبكة البطيئة لا تُجمّد الخريطة أكثر من ثانية ونصف
    timer = setTimeout(() => {
      if (settled) return
      settled = true
      localFallback()
    }, 1500)

    usersApi.getMapPosition()
      .then((resp) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        finish(resp?.data)
      })
      .catch(() => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        localFallback()
      })

    return () => { active = false; clearTimeout(timer) }
  }, [])

  return view
}
