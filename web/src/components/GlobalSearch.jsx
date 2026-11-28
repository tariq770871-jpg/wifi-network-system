import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Loader2, Network, Router, Search, Ticket, Users as UsersIcon, X } from 'lucide-react'
import { devicesApi } from '../services/devices.service'
import { usersApi } from '../services/users.service'
import { ticketsApi } from '../services/tickets.service'
import { sitesApi } from '../services/sites.service'
import { useAuthStore } from '../hooks/useAuth'
import { useSiteStore } from '../hooks/useSiteStore'

const MIN_CHARS = 2

/** بحث عام سريع في الهيدر — نتائج محدودة من الخادم، بلا طلبات ضخمة أو متكررة. */
export default function GlobalSearch() {
  const navigate = useNavigate()
  const user = useAuthStore((s) => s.user)
  const setSelectedSiteId = useSiteStore((s) => s.setSelectedSiteId)
  const [text, setText] = useState('')
  const [term, setTerm] = useState('')
  const [focused, setFocused] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const boxRef = useRef(null)

  useEffect(() => {
    const id = setTimeout(() => setTerm(text.trim().slice(0, 60)), 300)
    return () => clearTimeout(id)
  }, [text])

  useEffect(() => {
    const onDown = (e) => {
      if (boxRef.current && !boxRef.current.contains(e.target)) setFocused(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [])

  const ready = term.length >= MIN_CHARS
  const canUsers = user?.role === 'admin' || user?.role === 'support'

  const devicesQ = useQuery({
    queryKey: ['global-search', 'devices', term],
    queryFn: () => devicesApi.list({ search: term, limit: 3 }),
    enabled: ready,
    staleTime: 30000,
  })
  const usersQ = useQuery({
    queryKey: ['global-search', 'users', term],
    queryFn: () => usersApi.getAll({ search: term, limit: 3 }),
    enabled: ready && canUsers,
    staleTime: 30000,
  })
  const ticketsQ = useQuery({
    queryKey: ['global-search', 'tickets', term],
    queryFn: () => ticketsApi.getAll({ limit: 100 }),
    enabled: ready,
    staleTime: 30000,
  })
  const sitesQ = useQuery({
    queryKey: ['sites'],
    queryFn: () => sitesApi.getAll(),
    staleTime: 5 * 60 * 1000,
  })

  // useQuery.data هي استجابة API نفسها: { success, data: { items } }
  const items = (q) => (Array.isArray(q?.data?.items) ? q.data.items : [])
  const devices = items(devicesQ.data).slice(0, 3)
  const users = canUsers ? items(usersQ.data).slice(0, 3) : []
  const sites = items(sitesQ.data).filter((s) => `${s.name} ${s.location || ''}`.toLowerCase().includes(term.toLowerCase())).slice(0, 3)
  const allTickets = items(ticketsQ.data)
  const tickets = allTickets.filter((t) => [t.title, t.customer_name, t.description, t.id]
    .some((v) => String(v ?? '').toLowerCase().includes(term.toLowerCase()))).slice(0, 3)
  const total = devices.length + users.length + sites.length + tickets.length
  const loading = ready && (devicesQ.isFetching || (canUsers && usersQ.isFetching) || ticketsQ.isFetching)
  const showPanel = focused && text.trim().length > 0

  const go = (path) => {
    setFocused(false)
    setMobileOpen(false)
    setText('')
    setTerm('')
    navigate(path)
  }

  const submit = (e) => {
    e.preventDefault()
    if (term.length >= MIN_CHARS) go(`/devices?search=${encodeURIComponent(term)}`)
  }

  const rowCls = 'w-full flex items-center gap-2.5 min-h-[44px] px-3 rounded-xl text-right text-xs text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700/60 transition-colors'
  const badgeCls = 'flex items-center justify-center w-8 h-8 rounded-lg flex-shrink-0 bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300'

  return (
    <div className="relative" ref={boxRef}>
      <button
        type="button"
        onClick={() => setMobileOpen((v) => !v)}
        aria-label="بحث عام سريع"
        aria-expanded={mobileOpen}
        className="md:hidden p-2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
      >
        {mobileOpen ? <X size={19} /> : <Search size={19} />}
      </button>

      <div className={`${mobileOpen ? 'fixed left-4 right-4 top-16 z-40' : 'hidden'} md:static md:block md:z-auto`}>
        <form onSubmit={submit} className="relative">
          <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onFocus={() => setFocused(true)}
            aria-label="بحث عام سريع"
            placeholder="ابحث عن جهاز أو مستخدم أو شبكة…"
            className="w-full md:w-44 lg:w-64 xl:w-80 h-[44px] pr-9 pl-8 rounded-xl border border-gray-200 dark:border-gray-700 bg-white/90 dark:bg-gray-900/70 text-xs text-gray-800 dark:text-white placeholder-gray-400 outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary transition-all"
          />
          {text && (
            <button
              type="button"
              onClick={() => { setText(''); setTerm('') }}
              aria-label="مسح البحث"
              className="absolute left-2 top-1/2 -translate-y-1/2 p-1.5 min-w-[30px] min-h-[30px] text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
            >
              <X size={14} />
            </button>
          )}
        </form>

        {showPanel && (
          <div className="absolute left-0 right-0 top-[48px] z-50 max-h-[min(60vh,420px)] overflow-y-auto rounded-2xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-2xl p-2 text-right" dir="rtl">
            {!ready ? (
              <p className="px-3 py-3 text-xs text-gray-400">اكتب حرفين على الأقل للبحث…</p>
            ) : loading && total === 0 ? (
              <p className="flex items-center gap-2 px-3 py-3 text-xs text-gray-400"><Loader2 size={14} className="animate-spin" /> جارٍ البحث…</p>
            ) : total === 0 ? (
              <p className="px-3 py-3 text-xs text-gray-400">لا توجد نتائج مطابقة — اضغط Enter للبحث في الأجهزة.</p>
            ) : (
              <>
                {devices.length > 0 && <div className="px-3 pt-2 pb-1 text-[10px] font-bold text-gray-400">الأجهزة</div>}
                {devices.map((d) => (
                  <button key={d.id} type="button" className={rowCls} onClick={() => go(`/devices?device=${d.id}`)}>
                    <span className={badgeCls}><Router size={15} /></span>
                    <span className="flex-1 min-w-0 truncate">{d.name || d.device_number}</span>
                    <span className="text-[10px] text-gray-400 flex-shrink-0">{d.ip_address || d.site_name || ''}</span>
                  </button>
                ))}
                {users.length > 0 && <div className="px-3 pt-2 pb-1 text-[10px] font-bold text-gray-400">المستخدمون</div>}
                {users.map((u) => (
                  <button key={u.id} type="button" className={rowCls} onClick={() => go(`/users?search=${encodeURIComponent(term)}`)}>
                    <span className={badgeCls}><UsersIcon size={15} /></span>
                    <span className="flex-1 min-w-0 truncate">{u.full_name || u.username}</span>
                    <span className="text-[10px] text-gray-400 flex-shrink-0" dir="ltr">@{u.username}</span>
                  </button>
                ))}
                {sites.length > 0 && <div className="px-3 pt-2 pb-1 text-[10px] font-bold text-gray-400">الشبكات</div>}
                {sites.map((s) => (
                  <button key={s.id} type="button" className={rowCls} onClick={() => { setSelectedSiteId(String(s.id)); go('/sites') }}>
                    <span className={badgeCls}><Network size={15} /></span>
                    <span className="flex-1 min-w-0 truncate">{s.name}</span>
                  </button>
                ))}
                {tickets.length > 0 && <div className="px-3 pt-2 pb-1 text-[10px] font-bold text-gray-400">البلاغات</div>}
                {tickets.map((t) => (
                  <button key={t.id} type="button" className={rowCls} onClick={() => go('/tickets')}>
                    <span className={badgeCls}><Ticket size={15} /></span>
                    <span className="flex-1 min-w-0 truncate">{t.title || t.customer_name || `بلاغ #${t.id}`}</span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => go(`/devices?search=${encodeURIComponent(term)}`)}
                  className="w-full mt-1 min-h-[44px] rounded-xl bg-blue-50 dark:bg-blue-500/10 text-blue-700 dark:text-blue-300 text-xs font-bold hover:bg-blue-100 dark:hover:bg-blue-500/20 transition-colors"
                >
                  عرض كل نتائج الأجهزة عن «{term}»
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
