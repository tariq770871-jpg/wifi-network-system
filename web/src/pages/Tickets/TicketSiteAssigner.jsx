import { useState } from 'react'
import { Link2, X } from 'lucide-react'
import { useSiteStore } from '../../hooks/useSiteStore'
import { useAuthStore } from '../../hooks/useAuth'
import { ticketsApi } from '../../services/tickets.service'

// أداة الأدمن: ربط البلاغات القديمة (غير المصنفة بشبكة) بالشبكة المختارة حالياً.
// تظهر فقط عند اختيار شبكة من مبدّل الشبكات، وتجلب البلاغات ذات site_id فارغ.
export default function TicketSiteAssigner() {
  const { sites, selectedSiteId } = useSiteStore()
  const { user } = useAuthStore()
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState(null) // null = جارٍ التحميل
  const [picked, setPicked] = useState({})
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)

  if (user?.role !== 'admin') return null
  if (selectedSiteId == null) return null
  const site = sites.find((s) => String(s.id) === String(selectedSiteId))
  if (!site) return null

  const load = async (keepMsg = false) => {
    if (!keepMsg) setMsg(null)
    setItems(null)
    setPicked({})
    try {
      // site_id = 0 يعني للخادم: البلاغات غير المرتبطة بأي شبكة
      const res = await ticketsApi.getAll({ site_id: 0, page: 1, limit: 100 })
      const payload = res?.data ?? res
      const rows = Array.isArray(payload)
        ? payload
        : (payload?.data ?? payload?.tickets ?? payload?.rows ?? [])
      setItems(Array.isArray(rows) ? rows : [])
    } catch {
      setItems([])
    }
  }

  const openModal = () => {
    setOpen(true)
    load(false)
  }

  const toggle = (id) => setPicked((p) => ({ ...p, [id]: !p[id] }))

  const assignPicked = async () => {
    const ids = Object.keys(picked).filter((k) => picked[k])
    if (!ids.length || busy) return
    setBusy(true)
    let ok = 0
    for (const id of ids) {
      try { await ticketsApi.setSite(id, selectedSiteId); ok++ } catch { /* تجاهل الأخطاء الفردية */ }
    }
    setBusy(false)
    setMsg(ok ? `تم ربط ${ok} بلاغ بالشبكة «${site.name}»` : 'تعذر ربط البلاغات — حاول مجدداً')
    load(true)
  }

  const pickedCount = Object.values(picked).filter(Boolean).length

  return (
    <>
      <button
        onClick={openModal}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700"
      >
        <Link2 size={13} />
        ربط البلاغات القديمة بـ«{site.name}»
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setOpen(false)}>
          <div className="bg-white dark:bg-gray-900 rounded-2xl w-full max-w-md p-5 shadow-xl max-h-[80vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-base font-bold text-gray-900 dark:text-white">بلاغات بدون شبكة → «{site.name}»</h3>
              <button onClick={() => setOpen(false)} className="p-1 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200" aria-label="إغلاق">
                <X size={18} />
              </button>
            </div>

            {msg && (
              <div className="mb-3 px-3 py-2 rounded-lg bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-400 text-xs font-medium">
                {msg}
              </div>
            )}

            <div className="flex-1 overflow-y-auto space-y-1.5 -mx-1 px-1">
              {items === null && <p className="text-xs text-gray-400 py-6 text-center">جارٍ التحميل...</p>}
              {items !== null && items.length === 0 && (
                <p className="text-xs text-gray-400 py-6 text-center">لا توجد بلاغات بدون شبكة — كل البلاغات مصنفة</p>
              )}
              {items !== null && items.map((t) => (
                <label
                  key={t.id}
                  className="flex items-center gap-2.5 px-3 py-2 rounded-lg border border-gray-200 dark:border-gray-700 cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800"
                >
                  <input type="checkbox" checked={!!picked[t.id]} onChange={() => toggle(t.id)} className="w-4 h-4 shrink-0" />
                  <span className="flex-1 min-w-0">
                    <span className="block text-xs font-semibold text-gray-800 dark:text-gray-200 truncate">{t.title}</span>
                    <span className="block text-[11px] text-gray-400 truncate">
                      {t.customer_name || ''}{t.created_at ? ` — ${String(t.created_at).slice(0, 10)}` : ''}
                    </span>
                  </span>
                </label>
              ))}
            </div>

            <div className="pt-3">
              <button
                onClick={assignPicked}
                disabled={busy || !pickedCount}
                className="w-full py-2 rounded-lg bg-primary text-white text-sm font-semibold disabled:opacity-50"
              >
                {busy ? 'جارٍ الربط...' : `ربط المحدد (${pickedCount}) بالشبكة`}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
