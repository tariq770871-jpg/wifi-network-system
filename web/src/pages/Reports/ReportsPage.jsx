import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { reportsApi } from '../../services/reports.service'
import { sitesApi } from '../../services/sites.service'
import { useSiteStore } from '../../hooks/useSiteStore'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend } from 'recharts'
import { Users, Ticket, TrendingUp, Award, BarChart3, PieChart as PieIcon, Inbox, Sparkles, CalendarClock, Unplug } from 'lucide-react'
import StatCard from '../../components/StatCard'
import ReportBuilder from './ReportBuilder'
import ScheduledReports from './ScheduledReports'
import { Skeleton, TableSkeleton } from '../../components/Skeleton'

const COLORS = ['#4CAF50', '#FF9800', '#2196F3', '#9C27B0', '#F44336']

const statusLabelMap = {
  pending: 'قيد الانتظار',
  assigned: 'معين',
  in_progress: 'قيد التنفيذ',
  completed: 'مكتمل',
  cancelled: 'ملغي',
}

export default function ReportsPage() {
  // FEATURE: التقارير ملتزمة بالشبكة المختارة — نفس سلوك الداشبورد
  const { selectedSiteId } = useSiteStore()
  const siteParams = selectedSiteId !== 'all' ? { site_id: Number(selectedSiteId) } : {}
  const { data: sitesRaw } = useQuery({ queryKey: ['sites'], queryFn: () => sitesApi.getAll() })
  const currentSite = (Array.isArray(sitesRaw?.data?.items) ? sitesRaw.data.items : [])
    .find((s) => String(s.id) === String(selectedSiteId))

  const { data: dashRaw, isLoading: dashLoading } = useQuery({
    queryKey: ['dashboard', selectedSiteId],
    queryFn: () => reportsApi.getDashboard(siteParams),
  })
  const { data: techRaw, isLoading: techLoading } = useQuery({
    queryKey: ['reports-techs', selectedSiteId],
    queryFn: () => reportsApi.getTechnicians(siteParams),
  })

  const dashStats = dashRaw?.data || {}
  const tickets = dashStats.tickets || []
  const technicians = dashStats.technicians || {}
  const monthlyTickets = dashStats.monthly_tickets || []
  const techPerformance = Array.isArray(techRaw?.data) ? techRaw.data : []

  // تبويبات الصفحة: منشئ / مجدولة / إحصائيات (بلا تكرار تكديس النماذج فوق الرسوم)
  const [activeTab, setActiveTab] = useState('builder')
  const REPORT_TABS = [
    { key: 'builder', label: 'منشئ التقارير', icon: Sparkles },
    { key: 'scheduled', label: 'التقارير المجدولة', icon: CalendarClock },
    { key: 'stats', label: 'الإحصائيات والرسوم', icon: BarChart3 },
  ]

  const [timelineDays, setTimelineDays] = useState(30)
  const { data: timelineRaw } = useQuery({
    queryKey: ['disconnect-timeline', timelineDays],
    queryFn: () => reportsApi.getDisconnectTimeline({ days: timelineDays }),
    enabled: activeTab === 'stats',
  })
  const timeline = timelineRaw?.data?.series || []
  const timelineHasData = timeline.some((d) => (d.offline_events || 0) > 0 || (d.online_events || 0) > 0)

  const totalTickets = tickets.reduce((sum, t) => sum + parseInt(t.count || 0), 0)
  const pieData = tickets.map(t => ({
    name: t.status,
    value: parseInt(t.count || 0),
    label: statusLabelMap[t.status] || t.status,
  })).filter(d => d.value > 0)

  const avgPerformance = techPerformance.length > 0
    ? Math.round(techPerformance.reduce((sum, t) => sum + (t.total_tasks > 0 ? (t.completed / t.total_tasks * 100) : 0), 0) / techPerformance.length)
    : 0

  const bestTech = techPerformance.length > 0
    ? techPerformance.reduce((max, t) => (t.completed || 0) > (max.completed || 0) ? t : max, techPerformance[0])
    : null

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">التقارير والإحصائيات</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
          نظرة على أداء الفريق والبلاغات {currentSite ? `— شبكة: ${currentSite.name}` : '— كل الشبكات'}
        </p>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-gray-200 dark:border-gray-700 pb-3" role="tablist" aria-label="أقسام التقارير">
        {REPORT_TABS.map((t) => {
          const TabIcon = t.icon
          const active = activeTab === t.key
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(t.key)}
              className={active
                ? 'inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-bold bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
                : 'inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-bold border border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'}
            >
              <TabIcon size={15} aria-hidden="true" />
              {t.label}
            </button>
          )
        })}
      </div>

      <div className={activeTab === 'builder' ? '' : 'hidden'}>
        <ReportBuilder currentSiteId={selectedSiteId !== 'all' ? selectedSiteId : ''} />
      </div>

      <div className={activeTab === 'scheduled' ? '' : 'hidden'}>
        <ScheduledReports />
      </div>

      {activeTab === 'stats' && (<>
      {/* Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 stagger-children">
        <StatCard title="إجمالي البلاغات" value={totalTickets} icon={Ticket} color="blue" index={0} />
        <StatCard title="الفنيين النشطين" value={technicians.active || 0} icon={Users} color="green" index={1} />
        <StatCard title="معدل الإنجاز" value={`${avgPerformance}%`} icon={TrendingUp} color="purple" index={2} />
        <StatCard title="أفضل فني" value={bestTech?.full_name || '-'} icon={Award} color="orange" index={3} />
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Bar Chart */}
        <div className="card p-6 animate-fade-in [animation-delay:200ms]">
          <div className="flex items-center gap-3 mb-6">
            <div className="gradient-blue p-2 rounded-lg text-white">
              <BarChart3 size={18} />
            </div>
            <h2 className="text-base font-bold text-gray-900 dark:text-white">البلاغات اليومية</h2>
            <span className="text-xs text-gray-400 dark:text-gray-500 mr-auto">آخر 30 يوم</span>
          </div>
          {dashLoading ? (
            <Skeleton className="h-[300px] w-full" />
          ) : monthlyTickets.length === 0 ? (
            <div className="h-[300px] flex flex-col items-center justify-center gap-2">
              <Inbox size={32} className="text-gray-300 dark:text-gray-600" />
              <p className="text-sm text-gray-400 dark:text-gray-500">لا توجد بيانات</p>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={300}>
              <BarChart data={monthlyTickets}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="date"
                  tickFormatter={(date) => date ? new Date(date).toLocaleDateString('ar-SA', { day: 'numeric', month: 'short' }) : ''}
                  axisLine={false}
                  tickLine={false}
                  fontSize={12}
                />
                <YAxis axisLine={false} tickLine={false} fontSize={12} />
                <Tooltip
                  formatter={(value) => [value, 'عدد البلاغات']}
                  labelFormatter={(label) => label ? new Date(label).toLocaleDateString('ar-SA') : ''}
                  contentStyle={{ borderRadius: 12, border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}
                />
                <Bar dataKey="count" fill="#1976D2" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Pie Chart */}
        <div className="card p-6 animate-fade-in [animation-delay:280ms]">
          <div className="flex items-center gap-3 mb-6">
            <div className="gradient-purple p-2 rounded-lg text-white">
              <PieIcon size={18} />
            </div>
            <h2 className="text-base font-bold text-gray-900 dark:text-white">توزيع الحالات</h2>
          </div>
          {dashLoading ? (
            <Skeleton className="h-[300px] w-full" />
          ) : pieData.length === 0 ? (
            <div className="h-[300px] flex flex-col items-center justify-center gap-2">
              <Inbox size={32} className="text-gray-300 dark:text-gray-600" />
              <p className="text-sm text-gray-400 dark:text-gray-500">لا توجد بيانات</p>
            </div>
          ) : (
            <>
              <ResponsiveContainer width="100%" height={240}>
                <PieChart>
                  <Pie
                    data={pieData}
                    cx="50%"
                    cy="50%"
                    innerRadius={60}
                    outerRadius={95}
                    paddingAngle={4}
                    dataKey="value"
                    strokeWidth={0}
                  >
                    {pieData.map((_, index) => (
                      <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(value, name) => [value, pieData.find(d => d.name === name)?.label || name]}
                    contentStyle={{ borderRadius: 12, border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}
                  />
                </PieChart>
              </ResponsiveContainer>
              <div className="flex flex-wrap justify-center gap-x-5 gap-y-2 mt-2">
                {pieData.map((entry, index) => (
                  <div key={entry.name} className="flex items-center gap-2">
                    <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: COLORS[index % COLORS.length] }} />
                    <span className="text-xs text-gray-600 dark:text-gray-400">
                      {entry.label}
                      <span className="text-gray-400 dark:text-gray-500 mr-1">({entry.value})</span>
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Disconnect Timeline */}
      <div className="card p-6 animate-fade-in [animation-delay:250ms]">
        <div className="flex items-center gap-3 mb-6 flex-wrap">
          <div className="gradient-red p-2 rounded-lg text-white">
            <Unplug size={18} />
          </div>
          <h2 className="text-base font-bold text-gray-900 dark:text-white">الرسم الزمني للانقطاعات</h2>
          <div className="flex gap-1.5 mr-auto">
            {[{ v: 7, l: 'آخر 7 أيام' }, { v: 30, l: 'آخر 30 يوم' }, { v: 90, l: 'آخر 90 يوم' }].map((o) => (
              <button
                key={o.v}
                type="button"
                onClick={() => setTimelineDays(o.v)}
                aria-pressed={timelineDays === o.v}
                className={timelineDays === o.v
                  ? 'px-3 py-1.5 rounded-lg text-xs font-bold bg-red-600 text-white'
                  : 'px-3 py-1.5 rounded-lg text-xs font-bold border border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'}
              >
                {o.l}
              </button>
            ))}
          </div>
        </div>
        {!timelineHasData ? (
          <div className="h-[260px] flex flex-col items-center justify-center gap-2">
            <Inbox size={32} className="text-gray-300 dark:text-gray-600" />
            <p className="text-sm text-gray-400 dark:text-gray-500">لا أحداث انقطاع مسجلة في هذه الفترة بعد</p>
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={timeline}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="date"
                tickFormatter={(v) => v ? new Date(v).toLocaleDateString('ar-SA', { day: 'numeric', month: 'short' }) : ''}
                axisLine={false}
                tickLine={false}
                fontSize={12}
              />
              <YAxis allowDecimals={false} axisLine={false} tickLine={false} fontSize={12} />
              <Tooltip
                formatter={(value, name) => [value, name]}
                labelFormatter={(label) => label ? new Date(label).toLocaleDateString('ar-SA') : ''}
                contentStyle={{ borderRadius: 12, border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}
              />
              <Legend />
              <Bar dataKey="offline_events" name="انقطاعات" fill="#DC2626" radius={[4, 4, 0, 0]} />
              <Bar dataKey="online_events" name="عودات" fill="#059669" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Technicians Performance Table */}
      <div className="card overflow-hidden animate-fade-in [animation-delay:350ms]">
        <div className="p-5 border-b border-gray-100 dark:border-gray-700/50">
          <h2 className="text-base font-bold text-gray-900 dark:text-white">أداء الفنيين</h2>
        </div>
        {techLoading ? (
          <TableSkeleton rows={5} />
        ) : techPerformance.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3">
            <Inbox size={32} className="text-gray-300 dark:text-gray-600" />
            <p className="text-sm text-gray-400 dark:text-gray-500">لا توجد بيانات</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px]">
              <thead>
                <tr className="border-b border-gray-100 dark:border-gray-700/50">
                  <th className="px-5 py-3.5 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">الفني</th>
                  <th className="px-5 py-3.5 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">إجمالي المهام</th>
                  <th className="px-5 py-3.5 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">مكتملة</th>
                  <th className="px-5 py-3.5 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">قيد التنفيذ</th>
                  <th className="px-5 py-3.5 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">مُسندة</th>
                  <th className="px-5 py-3.5 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">معلقة</th>
                  <th className="px-5 py-3.5 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">نسبة الإنجاز</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50 dark:divide-gray-700/30">
                {techPerformance.map((tech, idx) => {
                  const pct = (tech.total_tasks || 0) > 0 ? Math.round((tech.completed || 0) / tech.total_tasks * 100) : 0
                  return (
                    <tr key={tech.id} className="table-row-hover hover:bg-gray-50/80 dark:hover:bg-gray-700/20 animate-fade-in" style={{ animationDelay: `${idx * 0.04}s` }}>
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-lg gradient-primary text-white flex items-center justify-center text-xs font-bold">
                            {tech.full_name?.[0] || 'U'}
                          </div>
                          <span className="font-medium text-sm text-gray-900 dark:text-white">{tech.full_name}</span>
                        </div>
                      </td>
                      <td className="px-5 py-4 text-sm font-medium text-gray-900 dark:text-white">{tech.total_tasks || 0}</td>
                      <td className="px-5 py-4 text-sm font-medium text-emerald-600 dark:text-emerald-400">{tech.completed || 0}</td>
                      <td className="px-5 py-4 text-sm font-medium text-purple-600 dark:text-purple-400">{tech.in_progress || 0}</td>
                      <td className="px-5 py-4 text-sm font-medium text-blue-600 dark:text-blue-400">{tech.assigned || 0}</td>
                      <td className="px-5 py-4 text-sm font-medium text-amber-600 dark:text-amber-400">{tech.pending || 0}</td>
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <div className="flex-1 bg-gray-100 dark:bg-gray-700 rounded-full h-2 overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-700 ${pct >= 80 ? 'gradient-green' : pct >= 50 ? 'gradient-orange' : 'gradient-red'}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="text-sm font-bold text-gray-900 dark:text-white min-w-[36px] text-left">{pct}%</span>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ربط التقارير بالبلاغات وأعطال الأجهزة */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="card overflow-hidden animate-fade-in [animation-delay:400ms]">
          <div className="p-5 border-b border-gray-100 dark:border-gray-700/50 flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-gray-900 dark:text-white">آخر البلاغات</h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">مرتبطة بتبويب البلاغات</p>
            </div>
            <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-blue-50 dark:bg-blue-500/10 text-blue-600 dark:text-blue-400">{(dashStats.recent_tickets || []).length}</span>
          </div>
          {dashLoading ? (
            <div className="px-5 py-4 space-y-2"><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div>
          ) : (dashStats.recent_tickets || []).length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 gap-2"><Inbox size={28} className="text-gray-300 dark:text-gray-600" /><p className="text-sm text-gray-400 dark:text-gray-500">لا توجد بلاغات</p></div>
          ) : (
            <div className="divide-y divide-gray-50 dark:divide-gray-700/30">
              {(dashStats.recent_tickets || []).map((t) => (
                <div key={t.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{t.title || ('بلاغ #' + t.id)}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 truncate">{t.customer_name || '-'} {t.technician_name ? ('• ' + t.technician_name) : ''}{t.site_name ? (' • ' + t.site_name) : ''}</p>
                  </div>
                  <span className={`shrink-0 text-[11px] font-bold px-2 py-1 rounded-full ${t.status === 'completed' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400' : t.status === 'in_progress' ? 'bg-purple-50 text-purple-700 dark:bg-purple-500/10 dark:text-purple-400' : t.status === 'cancelled' ? 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300' : 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400'}`}>{statusLabelMap[t.status] || t.status || '-'}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card overflow-hidden animate-fade-in [animation-delay:450ms]">
          <div className="p-5 border-b border-gray-100 dark:border-gray-700/50 flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-gray-900 dark:text-white">أجهزة تحتاج متابعة</h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">مرتبطة بحالة الأجهزة (صيانة/أوفلاين)</p>
            </div>
            <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-red-50 dark:bg-red-500/10 text-red-600 dark:text-red-400">{(dashStats.device_alerts || []).length}</span>
          </div>
          {dashLoading ? (
            <div className="px-5 py-4 space-y-2"><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div>
          ) : (dashStats.device_alerts || []).length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 gap-2"><Inbox size={28} className="text-gray-300 dark:text-gray-600" /><p className="text-sm text-gray-400 dark:text-gray-500">لا توجد أجهزة تحتاج متابعة</p></div>
          ) : (
            <div className="divide-y divide-gray-50 dark:divide-gray-700/30">
              {(dashStats.device_alerts || []).map((d) => (
                <div key={d.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{d.name || ('جهاز #' + d.id)}{d.device_number ? (' — ' + d.device_number) : ''}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 truncate">{d.site_name || 'بدون شبكة'} {d.last_seen ? ('• آخر ظهور: ' + new Date(d.last_seen).toLocaleString('ar-EG')) : ''}</p>
                  </div>
                  <span className={`shrink-0 text-[11px] font-bold px-2 py-1 rounded-full ${d.maintenance_at ? 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400' : 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-400'}`}>{d.maintenance_at ? 'قيد الصيانة' : 'أوفلاين'}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      </>
      )}
    </div>
  )
}