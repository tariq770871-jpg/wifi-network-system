import { useQuery } from '@tanstack/react-query'
import { reportsApi } from '../../services/reports.service'
import { sitesApi } from '../../services/sites.service'
import { useSiteStore } from '../../hooks/useSiteStore'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend } from 'recharts'
import { Users, Ticket, TrendingUp, Award, BarChart3, PieChart as PieIcon, Loader2, Inbox } from 'lucide-react'
import StatCard from '../../components/StatCard'
import ReportBuilder from './ReportBuilder'

const COLORS = ['#4CAF50', '#FF9800', '#2196F3', '#9C27B0', '#F44336']

const statusLabelMap = {
  pending: 'ظ‚ظٹط¯ ط§ظ„ط§ظ†طھط¸ط§ط±',
  assigned: 'ظ…ط¹ظٹظ†',
  in_progress: 'ظ‚ظٹط¯ ط§ظ„طھظ†ظپظٹط°',
  completed: 'ظ…ظƒطھظ…ظ„',
  cancelled: 'ظ…ظ„ط؛ظٹ',
}

export default function ReportsPage() {
  // FEATURE: ط§ظ„طھظ‚ط§ط±ظٹط± ظ…ظ„طھط²ظ…ط© ط¨ط§ظ„ط´ط¨ظƒط© ط§ظ„ظ…ط®طھط§ط±ط© â€” ظ†ظپط³ ط³ظ„ظˆظƒ ط§ظ„ط¯ط§ط´ط¨ظˆط±ط¯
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
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">ط§ظ„طھظ‚ط§ط±ظٹط± ظˆط§ظ„ط¥ط­طµط§ط¦ظٹط§طھ</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
          ظ†ط¸ط±ط© ط¹ظ„ظ‰ ط£ط¯ط§ط، ط§ظ„ظپط±ظٹظ‚ ظˆط§ظ„ط¨ظ„ط§ط؛ط§طھ {currentSite ? `â€” ط´ط¨ظƒط©: ${currentSite.name}` : 'â€” ظƒظ„ ط§ظ„ط´ط¨ظƒط§طھ'}
        </p>
      </div>

      <ReportBuilder currentSiteId={selectedSiteId !== 'all' ? selectedSiteId : ''} />

      {/* Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 stagger-children">
        <StatCard title="ط¥ط¬ظ…ط§ظ„ظٹ ط§ظ„ط¨ظ„ط§ط؛ط§طھ" value={totalTickets} icon={Ticket} color="blue" index={0} />
        <StatCard title="ط§ظ„ظپظ†ظٹظٹظ† ط§ظ„ظ†ط´ط·ظٹظ†" value={technicians.active || 0} icon={Users} color="green" index={1} />
        <StatCard title="ظ…ط¹ط¯ظ„ ط§ظ„ط¥ظ†ط¬ط§ط²" value={`${avgPerformance}%`} icon={TrendingUp} color="purple" index={2} />
        <StatCard title="ط£ظپط¶ظ„ ظپظ†ظٹ" value={bestTech?.full_name || '-'} icon={Award} color="orange" index={3} />
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Bar Chart */}
        <div className="card p-6 animate-fade-in" style={{ animationDelay: '0.2s' }}>
          <div className="flex items-center gap-3 mb-6">
            <div className="gradient-blue p-2 rounded-lg text-white">
              <BarChart3 size={18} />
            </div>
            <h2 className="text-base font-bold text-gray-900 dark:text-white">ط§ظ„ط¨ظ„ط§ط؛ط§طھ ط§ظ„ظٹظˆظ…ظٹط©</h2>
            <span className="text-xs text-gray-400 dark:text-gray-500 mr-auto">ط¢ط®ط± 30 ظٹظˆظ…</span>
          </div>
          {dashLoading ? (
            <div className="h-[300px] flex items-center justify-center">
              <Loader2 size={24} className="animate-spin text-primary" />
            </div>
          ) : monthlyTickets.length === 0 ? (
            <div className="h-[300px] flex flex-col items-center justify-center gap-2">
              <Inbox size={32} className="text-gray-300 dark:text-gray-600" />
              <p className="text-sm text-gray-400 dark:text-gray-500">ظ„ط§ طھظˆط¬ط¯ ط¨ظٹط§ظ†ط§طھ</p>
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
                  formatter={(value) => [value, 'ط¹ط¯ط¯ ط§ظ„ط¨ظ„ط§ط؛ط§طھ']}
                  labelFormatter={(label) => label ? new Date(label).toLocaleDateString('ar-SA') : ''}
                  contentStyle={{ borderRadius: 12, border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}
                />
                <Bar dataKey="count" fill="#1976D2" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* Pie Chart */}
        <div className="card p-6 animate-fade-in" style={{ animationDelay: '0.28s' }}>
          <div className="flex items-center gap-3 mb-6">
            <div className="gradient-purple p-2 rounded-lg text-white">
              <PieIcon size={18} />
            </div>
            <h2 className="text-base font-bold text-gray-900 dark:text-white">طھظˆط²ظٹط¹ ط§ظ„ط­ط§ظ„ط§طھ</h2>
          </div>
          {dashLoading ? (
            <div className="h-[300px] flex items-center justify-center">
              <Loader2 size={24} className="animate-spin text-primary" />
            </div>
          ) : pieData.length === 0 ? (
            <div className="h-[300px] flex flex-col items-center justify-center gap-2">
              <Inbox size={32} className="text-gray-300 dark:text-gray-600" />
              <p className="text-sm text-gray-400 dark:text-gray-500">ظ„ط§ طھظˆط¬ط¯ ط¨ظٹط§ظ†ط§طھ</p>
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

      {/* Technicians Performance Table */}
      <div className="card overflow-hidden animate-fade-in" style={{ animationDelay: '0.35s' }}>
        <div className="p-5 border-b border-gray-100 dark:border-gray-700/50">
          <h2 className="text-base font-bold text-gray-900 dark:text-white">ط£ط¯ط§ط، ط§ظ„ظپظ†ظٹظٹظ†</h2>
        </div>
        {techLoading ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3">
            <Loader2 size={28} className="animate-spin text-primary" />
            <p className="text-sm text-gray-500 dark:text-gray-400">ط¬ط§ط±ظٹ ط§ظ„طھط­ظ…ظٹظ„...</p>
          </div>
        ) : techPerformance.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3">
            <Inbox size={32} className="text-gray-300 dark:text-gray-600" />
            <p className="text-sm text-gray-400 dark:text-gray-500">ظ„ط§ طھظˆط¬ط¯ ط¨ظٹط§ظ†ط§طھ</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[700px]">
              <thead>
                <tr className="border-b border-gray-100 dark:border-gray-700/50">
                  <th className="px-5 py-3.5 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">ط§ظ„ظپظ†ظٹ</th>
                  <th className="px-5 py-3.5 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">ط¥ط¬ظ…ط§ظ„ظٹ ط§ظ„ظ…ظ‡ط§ظ…</th>
                  <th className="px-5 py-3.5 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">ظ…ظƒطھظ…ظ„ط©</th>
                  <th className="px-5 py-3.5 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">ظ‚ظٹط¯ ط§ظ„طھظ†ظپظٹط°</th>
                  <th className="px-5 py-3.5 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">ظ…ط¹ظ„ظ‚ط©</th>
                  <th className="px-5 py-3.5 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">ظ†ط³ط¨ط© ط§ظ„ط¥ظ†ط¬ط§ط²</th>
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

      {/* ط±ط¨ط· ط§ظ„طھظ‚ط§ط±ظٹط± ط¨ط§ظ„ط¨ظ„ط§ط؛ط§طھ ظˆط£ط¹ط·ط§ظ„ ط§ظ„ط£ط¬ظ‡ط²ط© */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="card overflow-hidden animate-fade-in" style={{ animationDelay: '0.4s' }}>
          <div className="p-5 border-b border-gray-100 dark:border-gray-700/50 flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-gray-900 dark:text-white">ط¢ط®ط± ط§ظ„ط¨ظ„ط§ط؛ط§طھ</h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">ظ…ط±طھط¨ط·ط© ط¨طھط¨ظˆظٹط¨ ط§ظ„ط¨ظ„ط§ط؛ط§طھ</p>
            </div>
            <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-blue-50 dark:bg-blue-500/10 text-blue-600 dark:text-blue-400">{(dashStats.recent_tickets || []).length}</span>
          </div>
          {dashLoading ? (
            <div className="flex items-center justify-center py-12"><Loader2 size={22} className="animate-spin text-primary" /></div>
          ) : (dashStats.recent_tickets || []).length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 gap-2"><Inbox size={28} className="text-gray-300 dark:text-gray-600" /><p className="text-sm text-gray-400 dark:text-gray-500">ظ„ط§ طھظˆط¬ط¯ ط¨ظ„ط§ط؛ط§طھ</p></div>
          ) : (
            <div className="divide-y divide-gray-50 dark:divide-gray-700/30">
              {(dashStats.recent_tickets || []).map((t) => (
                <div key={t.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{t.title || ('ط¨ظ„ط§ط؛ #' + t.id)}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 truncate">{t.customer_name || '-'} {t.technician_name ? ('â€¢ ' + t.technician_name) : ''}{t.site_name ? (' â€¢ ' + t.site_name) : ''}</p>
                  </div>
                  <span className={`shrink-0 text-[11px] font-bold px-2 py-1 rounded-full ${t.status === 'completed' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400' : t.status === 'in_progress' ? 'bg-purple-50 text-purple-700 dark:bg-purple-500/10 dark:text-purple-400' : t.status === 'cancelled' ? 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300' : 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400'}`}>{statusLabelMap[t.status] || t.status || '-'}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card overflow-hidden animate-fade-in" style={{ animationDelay: '0.45s' }}>
          <div className="p-5 border-b border-gray-100 dark:border-gray-700/50 flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-gray-900 dark:text-white">ط£ط¬ظ‡ط²ط© طھط­طھط§ط¬ ظ…طھط§ط¨ط¹ط©</h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">ظ…ط±طھط¨ط·ط© ط¨ط­ط§ظ„ط© ط§ظ„ط£ط¬ظ‡ط²ط© (طµظٹط§ظ†ط©/ط£ظˆظپظ„ط§ظٹظ†)</p>
            </div>
            <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-red-50 dark:bg-red-500/10 text-red-600 dark:text-red-400">{(dashStats.device_alerts || []).length}</span>
          </div>
          {dashLoading ? (
            <div className="flex items-center justify-center py-12"><Loader2 size={22} className="animate-spin text-primary" /></div>
          ) : (dashStats.device_alerts || []).length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 gap-2"><Inbox size={28} className="text-gray-300 dark:text-gray-600" /><p className="text-sm text-gray-400 dark:text-gray-500">ظ„ط§ طھظˆط¬ط¯ ط£ط¬ظ‡ط²ط© طھط­طھط§ط¬ ظ…طھط§ط¨ط¹ط©</p></div>
          ) : (
            <div className="divide-y divide-gray-50 dark:divide-gray-700/30">
              {(dashStats.device_alerts || []).map((d) => (
                <div key={d.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{d.name || ('ط¬ظ‡ط§ط² #' + d.id)}{d.device_number ? (' â€” ' + d.device_number) : ''}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 truncate">{d.site_name || 'ط¨ط¯ظˆظ† ط´ط¨ظƒط©'} {d.last_seen ? ('â€¢ ط¢ط®ط± ط¸ظ‡ظˆط±: ' + new Date(d.last_seen).toLocaleString('ar-EG')) : ''}</p>
                  </div>
                  <span className={`shrink-0 text-[11px] font-bold px-2 py-1 rounded-full ${d.maintenance_at ? 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400' : 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-400'}`}>{d.maintenance_at ? 'ظ‚ظٹط¯ ط§ظ„طµظٹط§ظ†ط©' : 'ط£ظˆظپظ„ط§ظٹظ†'}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
