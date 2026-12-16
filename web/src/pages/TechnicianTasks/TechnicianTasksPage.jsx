import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { reportsApi } from '../../services/reports.service'
import { sitesApi } from '../../services/sites.service'
import { usersApi } from '../../services/users.service'
import NewTicketModal from '../../components/NewTicketModal'
import { useAuthStore } from '../../hooks/useAuth'
import { STALE } from '../../lib/queryTimes'
import {
  TICKET_STATUS_LABELS,
  TICKET_PRIORITY_LABELS,
  TICKET_PRIORITY_CHIPS,
} from '../../lib/ticketLabels'
import StatusBadge, { toneForStatus } from '../../components/StatusBadge'
import { CardsSkeleton } from '../../components/Skeleton'
import {
  ClipboardList, Wrench, Inbox, UserRound, Plus, Phone, RefreshCw, AlertCircle, Loader2, ExternalLink,
} from 'lucide-react'
import { formatDate, formatDateTime } from '../../utils/formatDate'

// العمر هنا محسوب من آخر تحديث للبلاغ (updated_at) وليس من تاريخ الإنشاء
function formatAge(hours) {
  const h = Number(hours) || 0
  if (h < 1) return 'بلا تحديث منذ أقل من ساعة'
  if (h < 24) return `بلا تحديث منذ ${Math.floor(h)} ساعة`
  const days = Math.floor(h / 24)
  return `بلا تحديث منذ ${days} ${days === 1 ? 'يوم' : 'أيام'}`
}

function TicketRow({ ticket }) {
  const lastUpdate = ticket.updated_at || ticket.created_at
  return (
    <Link
      to={`/tickets?ticket=${ticket.id}`}
      className="block rounded-xl border border-gray-100 dark:border-gray-700/60 px-3 py-2.5 hover:bg-gray-50 dark:hover:bg-gray-700/30 transition-colors"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-gray-900 dark:text-white truncate">{ticket.title || `بلاغ #${ticket.id}`}</span>
        <StatusBadge tone={toneForStatus(ticket.status)} className="flex-shrink-0">
          {TICKET_STATUS_LABELS[ticket.status] || ticket.status}
        </StatusBadge>
      </div>
      <div className="flex items-center gap-2 mt-1.5 flex-wrap text-[11px]">
        <span className={`inline-flex px-2 py-0.5 rounded-md font-bold ring-1 ${TICKET_PRIORITY_CHIPS[ticket.priority] || TICKET_PRIORITY_CHIPS.low}`}>
          {TICKET_PRIORITY_LABELS[ticket.priority] || ticket.priority}
        </span>
        {ticket.customer_name && (
          <span className="inline-flex items-center gap-1 text-gray-600 dark:text-gray-300">
            <UserRound size={11} />
            {ticket.customer_name}
          </span>
        )}
        {ticket.site_name && <span className="text-gray-500 dark:text-gray-400">{ticket.site_name}</span>}
        {ticket.customer_phone && (
          <span className="inline-flex items-center gap-1 text-gray-500 dark:text-gray-400">
            <Phone size={11} />
            <span className="tnum" dir="ltr">{ticket.customer_phone}</span>
          </span>
        )}
        <span
          className={ticket.stale ? 'text-red-500 dark:text-red-400 font-bold' : 'text-gray-400 dark:text-gray-500'}
          title={lastUpdate ? `آخر تحديث: ${formatDateTime(lastUpdate)}` : undefined}
        >
          {formatAge(ticket.age_hours)}{ticket.stale ? ' — عالقة' : ''}
        </span>
      </div>
    </Link>
  )
}

export default function TechnicianTasksPage() {
  const user = useAuthStore((s) => s.user)
  const [createOpen, setCreateOpen] = useState(false)
  // فلتر شبكة خاص باللوحة يبدأ من «كل الشبكات» — لا ترث فلتر المبدّل العام بصمت
  const [boardSiteId, setBoardSiteId] = useState('')
  const isTechnician = user?.role === 'technician'
  const canManage = user?.role === 'admin' || user?.role === 'support'
  const siteParam = boardSiteId ? { site_id: boardSiteId } : {}

  const { data: sitesRaw } = useQuery({
    queryKey: ['sites', 'technician-tasks'],
    queryFn: () => sitesApi.getAll({ limit: 500 }),
  })
  const siteOptions = sitesRaw?.data?.items || sitesRaw?.data || []

  // الفنيون النشطون فقط لخيارات الإسناد في نموذج الإنشاء (للمدير/الدعم)
  const { data: usersRaw } = useQuery({
    queryKey: ['users'],
    queryFn: () => usersApi.getAll({ limit: 100 }),
    enabled: canManage,
    staleTime: STALE.STATIC,
  })
  const allUsers = Array.isArray(usersRaw?.data?.items) ? usersRaw.data.items : []
  const assignableTechnicians = allUsers.filter((u) => u.role === 'technician' && u.is_active !== false)

  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['technician-workload', boardSiteId],
    queryFn: () => reportsApi.getTechnicianWorkload(siteParam),
  })

  const workload = data?.data || null
  const technicians = workload?.technicians || []
  const unassigned = workload?.unassigned || { open_count: 0, tickets: [] }
  const maintenance = workload?.maintenance || { count: 0, shown: 0, has_more: false, devices: [] }
  // مهلة «عالقة» تُقرأ من الخادم ولا تُثبَّت في الواجهة
  const staleHours = Number(workload?.stale_hours) || 48

  const totalOpen = technicians.reduce((a, t) => a + t.open_count, 0) + unassigned.open_count
  const totalStale = technicians.reduce((a, t) => a + t.stale_count, 0)
  const totalInProgress = technicians.reduce((a, t) => a + t.in_progress, 0)

  const summary = [
    { label: 'مهام مفتوحة', value: totalOpen },
    { label: 'قيد التنفيذ', value: totalInProgress },
    { label: `عالقة (بلا تحديث ${staleHours} ساعة+)`, value: totalStale },
    { label: 'أجهزة بصيانة', value: maintenance.count },
  ]

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <ClipboardList size={24} className="text-primary" />
            {isTechnician ? 'مهامي' : 'جدول مهام الفنيين'}
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            {isTechnician
              ? 'بلاغاتك المسندة مرتبة حسب الأولوية والأقدمية — اضغط أي مهمة لفتحها'
              : 'بلاغات مفتوحة مجمّعة لكل فني (بالأولوية والأقدمية) + حوض بلا إسناد وأجهزة صيانة — اضغط أي مهمة لفتحها'}
          </p>
          <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-1">
            آخر تحديث للبيانات: {workload?.generated_at ? formatDateTime(workload.generated_at) : '—'}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={boardSiteId}
            onChange={(e) => setBoardSiteId(e.target.value)}
            aria-label="تصفية اللوحة بالشبكة"
            className="px-3 py-2.5 rounded-xl text-sm border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:ring-2 focus:ring-primary focus:border-transparent"
          >
            <option value="">كل الشبكات</option>
            {siteOptions.map((s) => <option key={s.id} value={String(s.id)}>{s.name || `شبكة ${s.id}`}</option>)}
          </select>
          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching}
            aria-label="تحديث اللوحة"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors disabled:opacity-50"
          >
            {isFetching ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
            تحديث
          </button>
          {canManage && (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="btn btn-success flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium"
            >
              <Plus size={16} />
              إنشاء مهمة
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {summary.map((s) => (
          <div key={s.label} className="card card-lift p-4">
            <div className="text-xs text-gray-500 dark:text-gray-400">{s.label}</div>
            <div className="text-2xl font-bold text-gray-900 dark:text-white tnum mt-1">{s.value}</div>
          </div>
        ))}
      </div>

      {isError ? (
        <div className="card p-8 text-center space-y-3" role="alert">
          <AlertCircle className="mx-auto text-red-500 dark:text-red-400" size={28} />
          <p className="text-sm font-semibold text-gray-900 dark:text-white">تعذّر جلب جدول المهام</p>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {error?.response?.data?.error || 'حدث خطأ أثناء الاتصال بالخادم'}
          </p>
          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold bg-primary text-white hover:opacity-90 transition-opacity disabled:opacity-50"
          >
            {isFetching ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
            إعادة المحاولة
          </button>
        </div>
      ) : isLoading ? (
        <CardsSkeleton count={3} />
      ) : (
        <>
          {!isTechnician && unassigned.open_count > 0 && (
            <section className="card overflow-hidden">
              <div className="px-5 py-3.5 border-b border-amber-100 dark:border-amber-500/20 bg-amber-50/60 dark:bg-amber-500/5 flex items-center gap-2 flex-wrap">
                <Inbox size={16} className="text-amber-600 dark:text-amber-400" />
                <h2 className="font-bold text-sm text-gray-900 dark:text-white">بلاغات بلا إسناد</h2>
                <span className="text-xs tnum text-amber-600 dark:text-amber-400 font-bold">({unassigned.open_count})</span>
                <Link
                  to="/tickets?status=pending"
                  className="text-[11px] font-semibold text-primary hover:underline ms-auto inline-flex items-center gap-1"
                >
                  تُسند من صفحة البلاغات
                  <ExternalLink size={11} />
                </Link>
              </div>
              <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-2">
                {unassigned.tickets.map((t) => <TicketRow key={t.id} ticket={t} />)}
              </div>
            </section>
          )}

          {technicians.length === 0 ? (
            <div className="card p-10 text-center text-gray-400 dark:text-gray-500 text-sm">
              لا يوجد فنيون حالياً
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4 items-start">
              {technicians.map((tech) => (
                <section key={tech.id} className="card overflow-hidden">
                  <div className="px-4 py-3.5 border-b border-gray-100 dark:border-gray-700/50 flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl gradient-primary text-white flex items-center justify-center text-sm font-bold shadow-sm shrink-0">
                      {tech.full_name?.[0] || <UserRound size={16} />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-bold text-sm text-gray-900 dark:text-white truncate">{tech.full_name}</span>
                        {tech.is_active === false && (
                          <StatusBadge tone="warning" size="sm">غير مفعّل</StatusBadge>
                        )}
                      </div>
                      <div className="text-[11px] text-gray-400 dark:text-gray-500 truncate" dir="ltr" style={{ textAlign: 'right' }}>@{tech.username}</div>
                      {tech.oldest_open_at && (
                        <div className="text-[10px] text-gray-400 dark:text-gray-500 mt-0.5" title="أقدم آخر تحديث بين المهام المفتوحة لهذا الفني">
                          أقدم تحديث للمهام: {formatDate(tech.oldest_open_at)}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 flex-shrink-0 flex-wrap justify-end">
                      <StatusBadge tone={tech.stale_count > 0 ? 'danger' : 'success'}>{tech.open_count} مفتوحة</StatusBadge>
                      {tech.in_progress > 0 && <StatusBadge tone="info">{tech.in_progress} قيد التنفيذ</StatusBadge>}
                      {tech.stale_count > 0 && <StatusBadge tone="warning">{tech.stale_count} عالقة</StatusBadge>}
                    </div>
                  </div>
                  <div className="p-3 space-y-2">
                    {tech.tickets.length === 0 ? (
                      <p className="text-xs text-gray-400 dark:text-gray-500 text-center py-4">لا مهام مفتوحة</p>
                    ) : (
                      tech.tickets.map((t) => <TicketRow key={t.id} ticket={t} />)
                    )}
                  </div>
                </section>
              ))}
            </div>
          )}

          {maintenance.count > 0 && (
            <section className="card overflow-hidden">
              <div className="px-5 py-3.5 border-b border-gray-100 dark:border-gray-700/50 flex items-center gap-2 flex-wrap">
                <Wrench size={16} className="text-amber-600 dark:text-amber-400" />
                <h2 className="font-bold text-sm text-gray-900 dark:text-white">أجهزة قيد الصيانة</h2>
                <span className="text-xs tnum text-gray-400">
                  ({maintenance.count})
                  {maintenance.has_more ? ` — يظهر ${maintenance.shown} فقط` : ''}
                </span>
                <Link
                  to="/devices?device_filter=maintenance_today"
                  className="text-xs font-semibold text-primary hover:underline ms-auto inline-flex items-center gap-1"
                >
                  كل أجهزة الصيانة
                  <ExternalLink size={12} />
                </Link>
              </div>
              <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-2">
                {maintenance.devices.map((d) => (
                  <Link
                    key={d.id}
                    to={`/devices?device=${d.id}`}
                    className="block rounded-xl border border-gray-100 dark:border-gray-700/60 px-3 py-2.5 hover:bg-gray-50 dark:hover:bg-gray-700/30 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-gray-900 dark:text-white truncate">{d.name}</span>
                      <span className="text-[11px] text-gray-400 tnum">{d.maintenance_at ? formatDate(d.maintenance_at) : ''}</span>
                    </div>
                    <div className="flex items-center gap-2 mt-1 text-[11px] text-gray-500 dark:text-gray-400 flex-wrap">
                      {d.site_name && <span>{d.site_name}</span>}
                      {d.route_name && <span>· {d.route_name}</span>}
                      {d.ip_address && <span className="font-mono tnum" dir="ltr">{d.ip_address}</span>}
                    </div>
                  </Link>
                ))}
              </div>
              {maintenance.has_more && (
                <div className="px-5 pb-4 text-[11px] text-gray-500 dark:text-gray-400">
                  يُعرض أقدم {maintenance.shown} جهاز من أصل {maintenance.count} — عرض الكل من صفحة الأجهزة.
                </div>
              )}
            </section>
          )}
        </>
      )}

      {createOpen && (
        <NewTicketModal
          technicians={assignableTechnicians}
          defaultSiteId={boardSiteId}
          onClose={() => setCreateOpen(false)}
        />
      )}
    </div>
  )
}
