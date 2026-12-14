import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { reportsApi } from '../../services/reports.service'
import { ticketsApi } from '../../services/tickets.service'
import { sitesApi } from '../../services/sites.service'
import TaskCreateModal from './TaskCreateModal'
import { useAuthStore } from '../../hooks/useAuth'
import StatusBadge, { toneForStatus } from '../../components/StatusBadge'
import { CardsSkeleton } from '../../components/Skeleton'
import { ClipboardList, Wrench, Inbox, UserRound, Plus, Phone } from 'lucide-react'
import toast from 'react-hot-toast'
import { formatDate } from '../../utils/formatDate'

const STATUS_LABELS = {
  pending: 'قيد الانتظار',
  assigned: 'مُسندة',
  in_progress: 'قيد التنفيذ',
  completed: 'مكتمل',
  cancelled: 'ملغي',
}

const PRIORITY_CHIPS = {
  urgent: 'bg-red-50 text-red-700 ring-red-600/20 dark:bg-red-500/10 dark:text-red-400 dark:ring-red-500/20',
  high: 'bg-orange-50 text-orange-700 ring-orange-600/20 dark:bg-orange-500/10 dark:text-orange-400 dark:ring-orange-500/20',
  medium: 'bg-blue-50 text-blue-700 ring-blue-600/20 dark:bg-blue-500/10 dark:text-blue-400 dark:ring-blue-500/20',
  low: 'bg-gray-100 text-gray-600 ring-gray-500/20 dark:bg-gray-700 dark:text-gray-300 dark:ring-gray-600/40',
}

const PRIORITY_LABELS = { urgent: 'عاجل', high: 'عالٍ', medium: 'متوسط', low: 'منخفض' }

function formatAge(hours) {
  const h = Number(hours) || 0
  if (h < 1) return 'الآن'
  if (h < 24) return `منذ ${Math.floor(h)} ساعة`
  return `منذ ${Math.floor(h / 24)} يوم`
}

function TicketRow({ ticket }) {
  return (
    <Link
      to={`/tickets?ticket=${ticket.id}`}
      className="block rounded-xl border border-gray-100 dark:border-gray-700/60 px-3 py-2.5 hover:bg-gray-50 dark:hover:bg-gray-700/30 transition-colors"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-gray-900 dark:text-white truncate">{ticket.title || `بلاغ #${ticket.id}`}</span>
        <StatusBadge tone={toneForStatus(ticket.status)} className="flex-shrink-0">
          {STATUS_LABELS[ticket.status] || ticket.status}
        </StatusBadge>
      </div>
      <div className="flex items-center gap-2 mt-1.5 flex-wrap text-[11px]">
        <span className={`inline-flex px-2 py-0.5 rounded-md font-bold ring-1 ${PRIORITY_CHIPS[ticket.priority] || PRIORITY_CHIPS.low}`}>
          {PRIORITY_LABELS[ticket.priority] || ticket.priority}
        </span>
        {ticket.site_name && <span className="text-gray-500 dark:text-gray-400">{ticket.site_name}</span>}
        {ticket.customer_phone && (
          <span className="inline-flex items-center gap-1 text-gray-500 dark:text-gray-400">
            <Phone size={11} />
            <span className="tnum" dir="ltr">{ticket.customer_phone}</span>
          </span>
        )}
        <span className={ticket.stale ? 'text-red-500 dark:text-red-400 font-bold' : 'text-gray-400 dark:text-gray-500'}>
          {formatAge(ticket.age_hours)}{ticket.stale ? ' — عالقة' : ''}
        </span>
      </div>
    </Link>
  )
}

export default function TechnicianTasksPage() {
  const user = useAuthStore((s) => s.user)
  const queryClient = useQueryClient()
  const [createOpen, setCreateOpen] = useState(false)
  // فلتر شبكة خاص باللوحة يبدأ من «كل الشبكات» — لا ترث فلتر المبدّل العام بصمت
  const [boardSiteId, setBoardSiteId] = useState('')
  const isTechnician = user?.role === 'technician'
  const siteParam = boardSiteId ? { site_id: boardSiteId } : {}

  const { data: sitesRaw } = useQuery({
    queryKey: ['sites', 'technician-tasks'],
    queryFn: () => sitesApi.getAll({ limit: 500 }),
  })
  const siteOptions = sitesRaw?.data?.items || sitesRaw?.data || []

  const createMut = useMutation({
    mutationFn: (payload) => ticketsApi.create(payload),
    onSuccess: () => {
      toast.success('تم إنشاء المهمة')
      setCreateOpen(false)
      queryClient.invalidateQueries({ queryKey: ['technician-workload'] })
      queryClient.invalidateQueries({ queryKey: ['tickets'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    },
    onError: (err) => toast.error(err?.response?.data?.error || 'فشل إنشاء المهمة'),
  })

  const { data, isLoading } = useQuery({
    queryKey: ['technician-workload', boardSiteId],
    queryFn: () => reportsApi.getTechnicianWorkload(siteParam),
  })

  const workload = data?.data || null
  const technicians = workload?.technicians || []
  const unassigned = workload?.unassigned || { open_count: 0, tickets: [] }
  const maintenance = workload?.maintenance || { count: 0, devices: [] }

  const totalOpen = technicians.reduce((a, t) => a + t.open_count, 0) + unassigned.open_count
  const totalStale = technicians.reduce((a, t) => a + t.stale_count, 0)
  const totalInProgress = technicians.reduce((a, t) => a + t.in_progress, 0)

  const summary = [
    { label: 'مهام مفتوحة', value: totalOpen },
    { label: 'قيد التنفيذ', value: totalInProgress },
    { label: 'عالقة (48 ساعة+)', value: totalStale },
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
        </div>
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
          onClick={() => setCreateOpen(true)}
          className="btn btn-success flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium"
        >
          <Plus size={16} />
          إنشاء مهمة
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {summary.map((s) => (
          <div key={s.label} className="card card-lift p-4">
            <div className="text-xs text-gray-500 dark:text-gray-400">{s.label}</div>
            <div className="text-2xl font-bold text-gray-900 dark:text-white tnum mt-1">{s.value}</div>
          </div>
        ))}
      </div>

      {isLoading ? (
        <CardsSkeleton count={3} />
      ) : (
        <>
          {!isTechnician && unassigned.open_count > 0 && (
            <section className="card overflow-hidden">
              <div className="px-5 py-3.5 border-b border-amber-100 dark:border-amber-500/20 bg-amber-50/60 dark:bg-amber-500/5 flex items-center gap-2">
                <Inbox size={16} className="text-amber-600 dark:text-amber-400" />
                <h2 className="font-bold text-sm text-gray-900 dark:text-white">بلاغات بلا إسناد</h2>
                <span className="text-xs tnum text-amber-600 dark:text-amber-400 font-bold">({unassigned.open_count})</span>
                <span className="text-[11px] text-gray-400">— تُسند من صفحة البلاغات</span>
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
                      <div className="font-bold text-sm text-gray-900 dark:text-white truncate">{tech.full_name}</div>
                      <div className="text-[11px] text-gray-400 dark:text-gray-500 truncate" dir="ltr" style={{ textAlign: 'right' }}>@{tech.username}</div>
                    </div>
                    <div className="flex items-center gap-1.5 flex-shrink-0">
                      <StatusBadge tone={tech.stale_count > 0 ? 'danger' : 'success'}>{tech.open_count} مفتوحة</StatusBadge>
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
              <div className="px-5 py-3.5 border-b border-gray-100 dark:border-gray-700/50 flex items-center gap-2">
                <Wrench size={16} className="text-amber-600 dark:text-amber-400" />
                <h2 className="font-bold text-sm text-gray-900 dark:text-white">أجهزة قيد الصيانة</h2>
                <span className="text-xs tnum text-gray-400">({maintenance.count})</span>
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
            </section>
          )}
        </>
      )}

      {createOpen && (
        <TaskCreateModal
          technicians={technicians}
          currentUser={user}
          defaultSiteId={boardSiteId}
          saving={createMut.isPending}
          onClose={() => setCreateOpen(false)}
          onSubmit={(payload) => createMut.mutate(payload)}
        />
      )}
    </div>
  )
}
