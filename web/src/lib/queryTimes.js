// أعمار بيانات React Query حسب نوع الصفحة — تُستخدم كافتراضي مركزي في main.jsx
// ---------------------------------------------------------------------------
// STATIC (5 دقائق): الشبكات والمسارات والفروع — نادراً ما تتغير، وأي تعديل
//   عليها من الواجهة يُبطل الكاش فوراً (invalidateQueries على نفس البادئة).
// SHORT (15 ثانية): لوحات تتغير باستمرار (داشبورد/مهام الفنيين) مع إبطال فوري عند الأحداث.
// LIVE (5 ثوانٍ): المواقع الحية وحالة اكتشاف MikroTik — تُعاد عند كل تثبيت تقريباً.
// أي استعلام يصرّح بـ staleTime خاص به يفوز على هذا الافتراضي (كما كان دائماً).
export const STALE = {
  LIVE: 5 * 1000,
  SHORT: 15 * 1000,
  DEFAULT: 30 * 1000,
  STATIC: 5 * 60 * 1000,
}

export function staleTimeForQuery(query) {
  const key = String(query?.queryKey?.[0] || '')
  if (key === 'live-tracking' || key === 'discovery-status') return STALE.LIVE
  if (key === 'dashboard' || key === 'technician-workload') return STALE.SHORT
  if (key.startsWith('sites') || key === 'network-routes' || key.startsWith('branches')) return STALE.STATIC
  return STALE.DEFAULT
}
