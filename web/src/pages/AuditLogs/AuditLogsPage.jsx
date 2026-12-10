import { Fragment, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { auditApi } from '../../services/audit.service'
import {
  Search, Loader2, Inbox, ScrollText, ChevronLeft, ChevronRight,
  ChevronDown, ChevronUp, RefreshCw, Shield, ShieldCheck, Wrench, UserX
} from 'lucide-react'

const LIMIT = 25

const roleLabels = { admin: 'مدير', support: 'دعم فني', technician: 'فني' }
const roleIcons = { admin: Shield, support: ShieldCheck, technician: Wrench }
const roleColors = {
  admin: 'bg-red-50 text-red-700 ring-1 ring-red-600/20 dark:bg-red-500/10 dark:text-red-400 dark:ring-red-500/20',
  support: 'bg-blue-50 text-blue-700 ring-1 ring-blue-600/20 dark:bg-blue-500/10 dark:text-blue-400 dark:ring-blue-500/20',
  technician: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/20',
}

const entityLabels = {
  auth: 'المصادقة',
  user: 'مستخدم',
  device: 'جهاز',
  ticket: 'بلاغ',
  network: 'شبكة',
  site: 'موقع',
  subscription: 'اشتراك',
  network_route: 'مسار شبكة',
  map_point: 'نقطة خريطة',
  tracking: 'تتبع',
  report: 'تقرير',
  signal: 'إشارة',
  push: 'إشعارات',
  system: 'النظام',
}

const actionLabels = {
  'auth.login': 'تسجيل دخول',
  'auth.login_failed': 'محاولة دخول فاشلة',
  'auth.login_rate_limited': 'تجاوز حد محاولات الدخول',
  'auth.logout': 'تسجيل خروج',
  'auth.register': 'تسجيل مستخدم',
  'auth.change_password': 'تغيير كلمة المرور',
  'auth.update_profile': 'تحديث الملف الشخصي',
  'user.create': 'إنشاء مستخدم',
  'user.update': 'تحديث مستخدم',
  'user.delete': 'حذف مستخدم',
  'user.password': 'إعادة تعيين كلمة المرور',
  'user.update_map_layer': 'تغيير طبقة الخريطة',
  'user.update_map_position': 'تغيير موضع الخريطة',
  'user.tracking': 'ضبط التتبع',
  'user.veto': 'حظر التتبع',
  'device.create': 'إنشاء جهاز',
  'device.update': 'تحديث جهاز',
  'device.delete': 'نقل جهاز للسلة',
  'device.restore': 'استرجاع جهاز',
  'device.permanent_delete': 'حذف جهاز نهائي',
  'device.bulk_route': 'نقل جماعي لمسار',
  'device.bulk_site': 'نقل جماعي لموقع',
  'device.bulk_merge': 'دمج جماعي',
  'device.bulk_delete': 'حذف جماعي',
  'device.ping': 'نبض جهاز',
}

const actionLabel = (action) =>
  actionLabels[action] || String(action || '-').replace('.', ' · ').replace(/_/g, ' ')

const entityLabel = (entityType) => entityLabels[entityType] || entityType || '-'

function statusBadgeClass(status) {
  const code = Number(status) || 0
  if (code >= 500) return 'bg-red-50 text-red-700 ring-1 ring-red-600/20 dark:bg-red-500/10 dark:text-red-400 dark:ring-red-500/20'
  if (code >= 400) return 'bg-amber-50 text-amber-700 ring-1 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/20'
  if (code >= 300) return 'bg-blue-50 text-blue-700 ring-1 ring-blue-600/20 dark:bg-blue-500/10 dark:text-blue-400 dark:ring-blue-500/20'
  if (code >= 200) return 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/20'
  return 'bg-gray-50 text-gray-500 ring-1 ring-gray-500/20 dark:bg-gray-700/50 dark:text-gray-400 dark:ring-gray-600/20'
}

function formatTime(value) {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleString('en-GB', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  })
}

const inputClass = "input-field w-full border border-gray-200 dark:border-gray-600 rounded-xl px-4 py-2.5 bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-primary focus:border-transparent placeholder:text-gray-400 dark:placeholder:text-gray-500"
const thClass = "px-5 py-3.5 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider whitespace-nowrap"
const tdClass = "px-5 py-4"

export default function AuditLogsPage() {
  const [search, setSearch] = useState('')
  const [entityType, setEntityType] = useState('')
  const [statusClass, setStatusClass] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [page, setPage] = useState(1)
  const [expandedId, setExpandedId] = useState(null)

  const params = useMemo(() => {
    const p = { page, limit: LIMIT }
    if (search.trim()) p.search = search.trim()
    if (entityType) p.entity_type = entityType
    if (statusClass) p.status_class = statusClass
    if (from) p.from = from
    if (to) p.to = `${to}T23:59:59`
    return p
  }, [page, search, entityType, statusClass, from, to])

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['audit-logs', params],
    queryFn: () => auditApi.getAll(params),
  })

  const logs = data?.data?.items || []
  const total = data?.data?.total || 0
  const totalPages = data?.data?.total_pages || 1
  const failuresInPage = logs.filter((l) => Number(l.status_code) >= 400).length

  const applyFilter = (setter) => (e) => {
    setter(e.target.value)
    setPage(1)
  }

  const resetFilters = () => {
    setSearch('')
    setEntityType('')
    setStatusClass('')
    setFrom('')
    setTo('')
    setPage(1)
  }

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <ScrollText size={24} className="text-primary" />
            سجل التدقيق
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            من فعل ماذا ومتى ومن أي جهاز — العمليات المعدِّلة ومحاولات الدخول (إجمالي {total} سجل)
          </p>
        </div>
        <button
          onClick={() => refetch()}
          className="btn-primary flex items-center gap-2 text-white px-5 py-2.5 rounded-xl text-sm font-medium"
        >
          <RefreshCw size={16} className={isFetching ? 'animate-spin' : ''} />
          تحديث
        </button>
      </div>

      {/* Filters */}
      <div className="card p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="relative lg:col-span-2">
            <Search className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" size={17} />
            <input
              type="text"
              placeholder="بحث (مستخدم / إجراء / مسار / IP)..."
              value={search}
              onChange={applyFilter(setSearch)}
              className={inputClass + " pr-10"}
            />
          </div>
          <select value={entityType} onChange={applyFilter(setEntityType)} className={inputClass}>
            <option value="">كل الكيانات</option>
            {Object.entries(entityLabels).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
          <select value={statusClass} onChange={applyFilter(setStatusClass)} className={inputClass}>
            <option value="">كل الحالات</option>
            <option value="2xx">ناجحة (2xx)</option>
            <option value="4xx">أخطاء عميل (4xx)</option>
            <option value="5xx">أخطاء خادم (5xx)</option>
          </select>
          <div className="flex items-center gap-2">
            <input type="date" value={from} onChange={applyFilter(setFrom)} className={inputClass} title="من تاريخ" />
            <input type="date" value={to} onChange={applyFilter(setTo)} className={inputClass} title="إلى تاريخ" />
          </div>
        </div>
        <div className="mt-3 flex items-center justify-between text-xs text-gray-500 dark:text-gray-400">
          <span>فشل في هذه الصفحة: <strong className="text-amber-600 dark:text-amber-400">{failuresInPage}</strong></span>
          <button onClick={resetFilters} className="text-primary hover:underline font-medium">إعادة تعيين الفلاتر</button>
        </div>
      </div>

      {/* Table */}
      <div className="card overflow-hidden">
        {isLoading ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3">
            <Loader2 size={28} className="animate-spin text-primary" />
            <p className="text-sm text-gray-500 dark:text-gray-400">جاري التحميل...</p>
          </div>
        ) : logs.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3">
            <div className="w-16 h-16 rounded-2xl bg-gray-100 dark:bg-gray-700/50 flex items-center justify-center">
              <Inbox size={28} className="text-gray-400 dark:text-gray-500" />
            </div>
            <p className="text-gray-600 dark:text-gray-400 font-medium">لا توجد سجلات مطابقة</p>
            <p className="text-sm text-gray-400 dark:text-gray-500">جرّب توسيع الفلاتر أو تغييرها</p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px]">
                <thead>
                  <tr className="border-b border-gray-100 dark:border-gray-700/50">
                    <th className={thClass}>الوقت</th>
                    <th className={thClass}>المستخدم</th>
                    <th className={thClass}>الإجراء</th>
                    <th className={thClass}>الكيان</th>
                    <th className={thClass}>IP</th>
                    <th className={thClass}>الحالة</th>
                    <th className={thClass}>تفاصيل</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50 dark:divide-gray-700/30">
                  {logs.map((log, idx) => {
                    const RoleIcon = roleIcons[log.role] || Wrench
                    const expanded = expandedId === log.id
                    return (
                      <Fragment key={log.id}>
                        <tr className="table-row-hover hover:bg-gray-50/80 dark:hover:bg-gray-700/20 animate-fade-in" style={{ animationDelay: `${idx * 0.02}s` }}>
                          <td className={tdClass + " whitespace-nowrap"}>
                            <span className="text-xs text-gray-600 dark:text-gray-400" dir="ltr">{formatTime(log.created_at)}</span>
                          </td>
                          <td className={tdClass}>
                            <div className="flex items-center gap-3">
                              <div className="w-9 h-9 rounded-xl gradient-primary text-white flex items-center justify-center text-sm font-bold shadow-sm shrink-0">
                                {log.username ? log.username[0].toUpperCase() : <UserX size={15} />}
                              </div>
                              <div>
                                <div className="font-medium text-sm text-gray-900 dark:text-white" dir="ltr" style={{ textAlign: 'right' }}>
                                  {log.username || '—'}
                                </div>
                                {log.role && (
                                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium ${roleColors[log.role] || ''}`}>
                                    <RoleIcon size={11} />
                                    {roleLabels[log.role] || log.role}
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className={tdClass}>
                            <div className="text-sm font-medium text-gray-900 dark:text-white">{actionLabel(log.action)}</div>
                            <div className="text-[11px] text-gray-400 dark:text-gray-500" dir="ltr" style={{ textAlign: 'right' }}>{log.action}</div>
                          </td>
                          <td className={tdClass + " text-sm text-gray-600 dark:text-gray-400 whitespace-nowrap"}>
                            {entityLabel(log.entity_type)}{log.entity_id ? ` #${log.entity_id}` : ''}
                          </td>
                          <td className={tdClass}>
                            <span className="text-xs text-gray-600 dark:text-gray-400" dir="ltr">{log.ip || '-'}</span>
                          </td>
                          <td className={tdClass}>
                            <span className={`inline-flex px-2.5 py-1 rounded-lg text-xs font-medium ${statusBadgeClass(log.status_code)}`} dir="ltr">
                              {log.status_code}
                            </span>
                          </td>
                          <td className={tdClass}>
                            <button
                              onClick={() => setExpandedId(expanded ? null : log.id)}
                              className="p-2 hover:bg-blue-50 dark:hover:bg-blue-500/10 rounded-xl transition-colors"
                              title={expanded ? 'إخفاء التفاصيل' : 'عرض التفاصيل'}
                            >
                              {expanded
                                ? <ChevronUp size={16} className="text-blue-600 dark:text-blue-400" />
                                : <ChevronDown size={16} className="text-gray-400" />}
                            </button>
                          </td>
                        </tr>
                        {expanded && (
                          <tr className="bg-gray-50/70 dark:bg-gray-700/20">
                            <td colSpan={7} className="px-5 py-3">
                              <div className="text-xs space-y-1.5 text-gray-600 dark:text-gray-400">
                                <div dir="ltr" style={{ textAlign: 'left' }}>
                                  <span className="font-semibold">{log.method}</span> {log.path}
                                </div>
                                {log.user_agent && <div dir="ltr" style={{ textAlign: 'left' }} className="break-all">{log.user_agent}</div>}
                                {log.details && Object.keys(log.details).length > 0 && (
                                  <pre className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 rounded-lg p-3 overflow-x-auto text-[11px]" dir="ltr" style={{ textAlign: 'left' }}>
                                    {JSON.stringify(log.details, null, 2)}
                                  </pre>
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            <div className="flex items-center justify-between px-5 py-3 border-t border-gray-100 dark:border-gray-700/50">
              <span className="text-xs text-gray-500 dark:text-gray-400">
                صفحة {page} من {totalPages} • إجمالي {total} سجل
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page <= 1 || isFetching}
                  className="flex items-center gap-1 px-3 py-2 rounded-xl text-sm border border-gray-200 dark:border-gray-600 text-gray-700 dark:text-gray-300 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-gray-50 dark:hover:bg-gray-700/50"
                >
                  <ChevronRight size={15} />
                  السابق
                </button>
                <button
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page >= totalPages || isFetching}
                  className="flex items-center gap-1 px-3 py-2 rounded-xl text-sm border border-gray-200 dark:border-gray-600 text-gray-700 dark:text-gray-300 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-gray-50 dark:hover:bg-gray-700/50"
                >
                  التالي
                  <ChevronLeft size={15} />
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
