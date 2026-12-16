import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { formatDateTime, formatTime } from '../../utils/formatDate'
import { reportsApi } from '../../services/reports.service'
import { sitesApi } from '../../services/sites.service'
import { useSiteStore } from '../../hooks/useSiteStore'
import { useAuthStore } from '../../hooks/useAuth'
import StatCard from '../../components/StatCard'
import {
  Ticket,
  Users,
  Activity,
  CheckCircle,
  Clock,
  MapPin,
  Router,
  ArrowUpRight,
  ArrowDownLeft,
  Wifi,
  WifiOff,
  Wrench,
  Map as MapIcon,
  LayoutDashboard,
  Network,
  GitBranch,
  BarChart3,
  CalendarCheck,
  RefreshCw,
  ClipboardList,
  Warehouse,
  Package,
} from 'lucide-react'

// FEATURE: أزرار انتقال سريع للتبويبات الرئيسية — تظهر أعلى الداشبورد
const QUICK_NAV = [
  { to: '/', label: 'الرئيسية', icon: LayoutDashboard, roles: ['admin', 'support', 'technician'] },
  { to: '/tickets', label: 'البلاغات', icon: Ticket, roles: ['admin', 'support', 'technician'] },
  { to: '/technician-tasks', label: 'مهام الفنيين', icon: ClipboardList, roles: ['admin', 'support', 'technician'] },
  { to: '/tracking', label: 'التتبع', icon: MapPin, roles: ['admin', 'support', 'technician'] },
  { to: '/map-points', label: 'الخريطة', icon: MapIcon, roles: ['admin', 'support', 'technician'] },
  { to: '/devices', label: 'الأجهزة', icon: Router, roles: ['admin', 'support', 'technician'] },
  { to: '/warehouses', label: 'المخازن', icon: Warehouse, roles: ['admin', 'support', 'technician'] },
  { to: '/sites', label: 'الشبكات', icon: Network, roles: ['admin', 'support', 'technician'] },
  { to: '/routes', label: 'المسارات', icon: GitBranch, roles: ['admin', 'support', 'technician'] },
  { to: '/reports', label: 'التقارير', icon: BarChart3, roles: ['admin', 'support'] },
]

export default function DashboardPage() {
  // FEATURE: الداشبورد معزول حسب الشبكة المختارة (شاشة الاختيار أو المبدّل أعلى الشاشة)
  const { selectedSiteId } = useSiteStore()
  const { user } = useAuthStore()
  const { data: statsData, isLoading, isError, refetch, isFetching, dataUpdatedAt } = useQuery({
    queryKey: ['dashboard', selectedSiteId],
    queryFn: () => reportsApi.getDashboard(selectedSiteId !== 'all' ? { site_id: Number(selectedSiteId) } : {}),
  })
  const [activityTab, setActivityTab] = useState('tickets')
  const { data: sitesRaw } = useQuery({ queryKey: ['sites'], queryFn: () => sitesApi.getAll() })
  const currentSite = (Array.isArray(sitesRaw?.data?.items) ? sitesRaw.data.items : [])
    .find((s) => String(s.id) === String(selectedSiteId))

  if (isError) {
    return (
      <div className="flex flex-col items-center justify-center h-64 animate-fade-in">
        <div className="w-16 h-16 rounded-2xl bg-red-50 dark:bg-red-500/10 flex items-center justify-center mb-4">
          <Wifi size={28} className="text-red-500" />
        </div>
        <p className="text-gray-600 dark:text-gray-400 font-medium">خطأ في تحميل البيانات</p>
        <p className="text-sm text-gray-400 dark:text-gray-500 mt-1">تأكد من اتصال السيرفر وحاول مجدداً</p>
        <button type="button" onClick={() => refetch()} className="btn btn-primary mt-4 min-h-[44px] px-5 rounded-xl text-sm font-bold">
          إعادة المحاولة
        </button>
      </div>
    )
  }

  if (isLoading) {
    return (
      <div className="space-y-6 animate-fade-in" role="status" aria-busy="true" aria-label="جارٍ تحميل لوحة التحكم">
        <div className="h-8 w-48 skeleton" />
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1,2,3,4].map(i => <div key={i} className="h-32 skeleton rounded-2xl" />)}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {[1,2].map(i => <div key={i} className="h-40 skeleton rounded-2xl" />)}
        </div>
      </div>
    )
  }

  const stats = statsData?.data || {}
  const tickets = stats.tickets || []
  const technicians = stats.technicians || {}
  // مزامنة التبويبات: الأجهزة ونقاط الخريطة معروضة مباشرة من الخادم
  const devices = stats.devices || {}
  const mapPoints = Array.isArray(stats.map_points) ? stats.map_points : []
  const pendingPoints = mapPoints.find(m => m.status === 'pending')?.count || 0

  const pendingCount = tickets.find(t => t.status === 'pending')?.count || 0
  const inProgressCount = tickets.find(t => t.status === 'in_progress')?.count || 0
  const completedCount = tickets.find(t => t.status === 'completed')?.count || 0
  const totalCount = tickets.reduce((sum, t) => sum + parseInt(t.count || 0), 0)

  return (
    <div className="space-y-6">
      {/* Welcome Banner */}
      <div className="gradient-primary rounded-2xl p-6 md:p-8 text-white relative overflow-hidden animate-fade-in border border-white/10 shadow-lg shadow-primary/20">
        <div className="absolute -top-24 -left-24 w-64 h-64 bg-white/5 rounded-full blur-2xl" />
        <div className="absolute -bottom-24 -right-16 w-56 h-56 bg-white/5 rounded-full blur-2xl" />
        <div className="relative z-10 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl md:text-3xl font-bold">لوحة التحكم</h1>
            <p className="text-blue-100/90 mt-1 text-sm md:text-base">
              مرحباً بك في نظام إدارة شبكات WiFi{currentSite ? ` — شبكة: ${currentSite.name}` : ' — كل الشبكات'}
            </p>
            <div className="flex items-center gap-3 mt-3 flex-wrap">
              <button
                type="button"
                onClick={() => refetch()}
                disabled={isFetching}
                className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl bg-white/10 ring-1 ring-white/25 text-xs font-bold text-white hover:bg-white/20 transition-colors disabled:opacity-60"
                aria-label="تحديث بيانات لوحة التحكم"
              >
                <RefreshCw size={14} className={isFetching ? 'animate-spin' : ''} /> تحديث
              </button>
              {dataUpdatedAt > 0 && (
                <span className="text-[11px] text-blue-100/80">آخر تحديث: {formatTime(new Date(dataUpdatedAt))}</span>
              )}
            </div>
          </div>
          <div className="hidden md:flex items-center justify-center w-14 h-14 rounded-2xl bg-white/10 ring-1 ring-white/20 shrink-0" aria-hidden="true">
            <Wifi size={26} className="text-white/90" />
          </div>
        </div>
      </div>

      {/* FEATURE: أزرار انتقال سريع للجوال فقط (الشريط الجانبي يغطيها على الشاشات الكبيرة) */}
      <div className="flex lg:hidden gap-2 overflow-x-auto pb-1 -mx-1 px-1 scrollbar-thin" role="navigation" aria-label="الانتقال السريع">
        {QUICK_NAV.filter(item => item.roles.includes(user?.role || 'technician')).map(({ to, label, icon: Icon }) => (
          <Link
            key={to}
            to={to}
            className={`flex items-center gap-1.5 whitespace-nowrap px-3 py-2 rounded-xl text-xs font-semibold transition-colors ${
              to === '/'
                ? 'bg-primary text-white shadow-sm'
                : 'card hover:text-primary hover:shadow-md'
            }`}
          >
            <Icon size={14} /> {label}
          </Link>
        ))}
      </div>

      {totalCount === 0 && (devices.total || 0) === 0 && (
        <div className="card p-4 flex items-center gap-3 flex-wrap animate-fade-in" role="status">
          <div className="p-2.5 rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-400"><Router size={20} /></div>
          <p className="text-sm text-gray-600 dark:text-gray-300 flex-1 min-w-[220px]">
            لا توجد بيانات بعد في الشبكة المختارة — ابدأ بـ
            <Link to="/devices" className="font-bold text-primary hover:underline mx-1">إضافة جهاز</Link>
            ثم تابع البلاغات من
            <Link to="/tickets" className="font-bold text-primary hover:underline mx-1">صفحة البلاغات</Link>
          </p>
        </div>
      )}

      {/* Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 stagger-children">
        <StatCard title="إجمالي البلاغات" value={totalCount} icon={Ticket} color="blue" index={0} to="/tickets" />
        <StatCard title="قيد الانتظار" value={pendingCount} icon={Clock} color="orange" index={1} to="/tickets?status=pending" barPercent={totalCount > 0 ? (pendingCount / totalCount) * 100 : 0} />
        <StatCard title="قيد التنفيذ" value={inProgressCount} icon={Activity} color="purple" index={2} to="/tickets?status=in_progress" barPercent={totalCount > 0 ? (inProgressCount / totalCount) * 100 : 0} />
        <StatCard title="مكتملة" value={completedCount} icon={CheckCircle} color="green" index={3} to="/tickets?status=completed" barPercent={totalCount > 0 ? (completedCount / totalCount) * 100 : 0} />
      </div>

      {/* Devices Cards — مزامنة مباشرة مع تبويب الأجهزة */}
      <div>
        <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-sm font-bold text-gray-500 dark:text-gray-400">حالة الأجهزة</h2>
            {/* FEATURE: مؤشر مختصر من بيانات الداشبورد نفسها — بلا طلب إضافي، ومرتبط بالشبكة المختارة */}
            <Link
              to="/devices?device_filter=installed_this_month"
              className="inline-flex items-center gap-1 rounded-full bg-indigo-50 dark:bg-indigo-500/10 px-2 py-0.5 text-[11px] font-bold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-500/20"
              title="عرض الأجهزة المركّبة هذا الشهر في شبكة المبدّل"
            >
              <CalendarCheck size={12} /> المركبة هذا الشهر: {devices.installed_this_month || 0}
            </Link>
            <Link
              to="/devices?device_filter=duplicates"
              className="inline-flex items-center gap-1 rounded-full bg-amber-50 dark:bg-amber-500/10 px-2 py-0.5 text-[11px] font-bold text-amber-700 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-500/20"
              title="عرض الأجهزة المكررة (نفس MAC/IP/الرقم التسلسلي) لمراجعتها"
            >
              مكررة: {devices.duplicates || 0}
            </Link>
          </div>
          <span className="text-xs font-medium text-primary">صفحة الأجهزة تتحدث لحظيًا مع المزامنة</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 stagger-children">
          <StatCard title="إجمالي الأجهزة" value={devices.total || 0} icon={Router} color="blue" index={0} to="/devices" />
          <StatCard title="أجهزة متصلة" value={devices.online || 0} icon={Wifi} color="green" index={1} to="/devices?status=online" barPercent={devices.total > 0 ? ((devices.online || 0) / devices.total) * 100 : 0} />
          <StatCard title="غير متصلة" value={devices.offline || 0} icon={WifiOff} color="orange" index={2} to="/devices?status=offline" barPercent={devices.total > 0 ? ((devices.offline || 0) / devices.total) * 100 : 0} />
          <StatCard title="قيد الصيانة" value={devices.maintenance || 0} icon={Wrench} color="purple" index={3} to="/devices?device_filter=maintenance_today" />
        </div>
      </div>

      {/* مؤشرا المزامنة والمخزون المنخفض — من حمولة الداشبورد نفسها */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Link to="/devices" className="card card-lift p-4 flex items-center gap-3 animate-fade-in" aria-label="فتح حالة مزامنة الأجهزة">
          <div className="p-2.5 rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-400 flex-shrink-0"><RefreshCw size={20} /></div>
          <div className="min-w-0">
            <p className="text-xs text-gray-500 dark:text-gray-400 font-bold">حالة المزامنة</p>
            {stats.sync ? (
              <p className="text-sm font-bold text-gray-900 dark:text-white truncate">
                {stats.sync.routers_ok}/{stats.sync.routers_total} راوتر • {({ success: 'ناجحة', partial: 'جزئية', failed: 'فاشلة', running: 'جارية' }[stats.sync.status] || stats.sync.status)}
                {stats.sync.finished_at ? ` • ${formatDateTime(stats.sync.finished_at)}` : ''}
              </p>
            ) : (
              <p className="text-sm font-bold text-gray-900 dark:text-white">لا توجد مزامنة بعد</p>
            )}
          </div>
          <ArrowUpRight size={16} className="mr-auto text-gray-300 flex-shrink-0" />
        </Link>
        <Link to="/warehouses" className="card card-lift p-4 flex items-center gap-3 animate-fade-in" aria-label="فتح المخازن لمراجعة المنخفض">
          <div className={`p-2.5 rounded-xl flex-shrink-0 ${(stats.low_stock?.items || 0) > 0 ? 'bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-400' : 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400'}`}>
            <Package size={20} />
          </div>
          <div className="min-w-0">
            <p className="text-xs text-gray-500 dark:text-gray-400 font-bold">مخزون منخفض</p>
            <p className="text-sm font-bold text-gray-900 dark:text-white truncate">
              {(stats.low_stock?.items || 0) > 0
                ? `${stats.low_stock.items} صنف تحت الحد في ${stats.low_stock.warehouses} مخزن`
                : 'كل الأصناف فوق الحد الأدنى'}
            </p>
          </div>
          <ArrowUpRight size={16} className="mr-auto text-gray-300 flex-shrink-0" />
        </Link>
      </div>

      {/* Bottom Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Pending Map Points — مزامنة مع تبويب الخريطة */}
        <Link
          to="/map-points"
          className="card card-lift p-6 animate-fade-in group [animation-delay:160ms]"
          aria-label="مراجعة نقاط الخريطة المعلقة"
        >
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <div className="gradient-orange p-2.5 rounded-xl text-white">
                <MapIcon size={20} />
              </div>
              <h2 className="text-base font-bold text-gray-900 dark:text-white">نقاط بانتظار المراجعة</h2>
            </div>
            <ArrowUpRight size={16} className="text-gray-300 group-hover:text-primary transition-colors" />
          </div>
          <div className="flex items-end gap-3">
            <span className={`text-4xl font-bold tracking-tight ${pendingPoints > 0 ? 'text-amber-500' : 'text-gray-900 dark:text-white'}`}>
              {pendingPoints}
            </span>
            <span className="text-gray-400 dark:text-gray-500 text-sm mb-1.5">
              {pendingPoints > 0 ? 'نقاط تحتاج قرارك على الخريطة' : 'لا نقاط معلقة — كل شيء مراجَع'}
            </span>
          </div>
          <div className="mt-4 h-2 bg-gray-100 dark:bg-gray-700 rounded-full overflow-hidden">
            <div className="h-full gradient-orange rounded-full transition-all duration-700" style={{ width: `${pendingPoints + (mapPoints.find(m => m.status === 'approved')?.count || 0) + (mapPoints.find(m => m.status === 'rejected')?.count || 0) > 0 ? (pendingPoints / (pendingPoints + (mapPoints.find(m => m.status === 'approved')?.count || 0) + (mapPoints.find(m => m.status === 'rejected')?.count || 0))) * 100 : 0}%` }} />
          </div>
        </Link>

        {/* Active Technicians */}
        <Link to="/technician-tasks" className="card card-lift p-6 animate-fade-in [animation-delay:200ms] block" aria-label="فتح مهام الفنيين">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-3">
              <div className="gradient-green p-2.5 rounded-xl text-white">
                <Users size={20} />
              </div>
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">الفنيين النشطين</h2>
            </div>
            <div className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 text-sm font-medium">
              <ArrowUpRight size={16} />
              <span>{technicians.active || 0}</span>
            </div>
          </div>
          <div className="flex items-end gap-3">
            <span className="text-4xl font-bold text-gray-900 dark:text-white tracking-tight">
              {technicians.active || 0}
            </span>
            <span className="text-gray-400 dark:text-gray-500 text-sm mb-1.5">
              من أصل {technicians.total || 0} فني
            </span>
          </div>
          <div className="mt-4 h-2 bg-gray-100 dark:bg-gray-700 rounded-full overflow-hidden">
            <div
              className="h-full gradient-green rounded-full transition-all duration-700"
              style={{ width: `${technicians.total > 0 ? ((technicians.active || 0) / technicians.total * 100) : 0}%` }}
            />
          </div>
        </Link>

        {/* Live Tracking */}
        <Link to="/tracking" className="card card-lift p-6 animate-fade-in [animation-delay:280ms] block" aria-label="فتح التتبع المباشر">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-3">
              <div className="gradient-blue p-2.5 rounded-xl text-white">
                <MapPin size={20} />
              </div>
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">التتبع المباشر</h2>
            </div>
            <div className="flex items-center gap-1.5 text-blue-600 dark:text-blue-400 text-sm font-medium">
              <ArrowDownLeft size={16} />
              <span>{technicians.tracking || 0}</span>
            </div>
          </div>
          <div className="flex items-end gap-3">
            <span className="text-4xl font-bold text-gray-900 dark:text-white tracking-tight">
              {technicians.tracking || 0}
            </span>
            <span className="text-gray-400 dark:text-gray-500 text-sm mb-1.5">
              فني يبث موقعه حالياً
            </span>
          </div>
          <div className="mt-4 h-2 bg-gray-100 dark:bg-gray-700 rounded-full overflow-hidden">
            <div
              className="h-full gradient-blue rounded-full transition-all duration-700"
              style={{ width: `${technicians.active > 0 ? ((technicians.tracking || 0) / technicians.active * 100) : 0}%` }}
            />
          </div>
        </Link>
      </div>

      {/* النشاط والأحداث — تبويبات داخلية من حمولة الداشبورد نفسها (بلا طلبات إضافية) */}
      <section className="card p-4 sm:p-5" aria-label="النشاط والأحداث">
        <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
          <h2 className="font-bold text-gray-900 dark:text-white">النشاط والأحداث</h2>
          <div className="flex items-center gap-1 rounded-xl bg-gray-50 dark:bg-gray-800/70 p-1" role="tablist" aria-label="أقسام النشاط">
            {[
              { id: 'tickets', label: 'أحدث البلاغات' },
              { id: 'alerts', label: 'تنبيهات الأجهزة' },
              { id: 'monthly', label: 'حركة 30 يومًا' },
            ].map((tb) => (
              <button
                key={tb.id}
                type="button"
                role="tab"
                aria-selected={activityTab === tb.id}
                onClick={() => setActivityTab(tb.id)}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-bold transition-colors ${activityTab === tb.id ? 'bg-white dark:bg-gray-900 text-primary shadow-sm' : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200'}`}
              >
                {tb.label}
              </button>
            ))}
          </div>
        </div>

        {activityTab === 'tickets' && (
          (stats.recent_tickets || []).length === 0 ? (
            <p className="text-sm text-gray-400 py-3">لا توجد بلاغات حديثة</p>
          ) : (
            <ul className="space-y-1.5">
              {(stats.recent_tickets || []).map((t) => (
                <li key={t.id}>
                  <Link to="/tickets" className="flex items-center gap-2 flex-wrap rounded-lg bg-gray-50 dark:bg-gray-800/60 px-3 py-2 text-sm hover:bg-gray-100 dark:hover:bg-gray-700/60 transition-colors">
                    <span className="font-bold text-gray-900 dark:text-white">{t.title}</span>
                    <span className="text-xs text-gray-400">{t.customer_name || ''}</span>
                    <span className="text-xs px-2 py-0.5 rounded-full bg-white dark:bg-gray-700 ring-1 ring-gray-200 dark:ring-gray-600 font-bold text-gray-600 dark:text-gray-300">
                      {({ pending: 'قيد الانتظار', assigned: 'معيّن', in_progress: 'قيد التنفيذ', completed: 'مكتمل', cancelled: 'ملغي' })[t.status] || t.status}
                    </span>
                    <span className="mr-auto text-xs text-gray-400">{t.technician_name || 'بلا فني'} — {formatDateTime(t.created_at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )
        )}

        {activityTab === 'alerts' && (
          (stats.device_alerts || []).length === 0 ? (
            <p className="text-sm text-gray-400 py-3">لا توجد تنبيهات أجهزة حاليًا</p>
          ) : (
            <ul className="space-y-1.5">
              {(stats.device_alerts || []).map((d) => (
                <li key={d.id}>
                  <Link to={`/devices?device=${d.id}`} className="flex items-center gap-2 flex-wrap rounded-lg bg-gray-50 dark:bg-gray-800/60 px-3 py-2 text-sm hover:bg-gray-100 dark:hover:bg-gray-700/60 transition-colors">
                    <span className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${d.status === 'online' ? 'bg-emerald-500' : 'bg-red-500'}`} />
                    <span className="font-bold text-gray-900 dark:text-white">{d.name}</span>
                    <span className="text-xs text-gray-400">{d.status === 'online' ? 'متصل — قيد الصيانة' : 'منقطع'}</span>
                    <span className="text-xs text-gray-400">{d.site_name || ''}</span>
                    <span className="mr-auto text-xs text-gray-400">آخر ظهور: {d.last_seen ? formatDateTime(d.last_seen) : '—'}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )
        )}

        {activityTab === 'monthly' && (
          <div>
            {(() => {
              const byDay = new Map((stats.monthly_tickets || []).map((r) => [String(r.date).slice(0, 10), Number(r.count || 0)]))
              const days = Array.from({ length: 14 }, (_, i) => {
                const d = new Date()
                d.setDate(d.getDate() - (13 - i))
                const key = d.toISOString().slice(0, 10)
                return { key, label: key.slice(8, 10), count: byDay.get(key) || 0 }
              })
              const max = Math.max(1, ...days.map((d) => d.count))
              return (
                <div className="flex items-end gap-1.5 h-32" role="img" aria-label="رسم أعمدة لعدد البلاغات آخر 14 يومًا">
                  {days.map((d) => (
                    <div key={d.key} className="flex-1 flex flex-col items-center gap-1 min-w-0" title={`${d.key}: ${d.count} بلاغ`}>
                      <span className="text-[10px] font-bold text-gray-500 dark:text-gray-400">{d.count > 0 ? d.count : ''}</span>
                      <div className="w-full gradient-primary rounded-t-md opacity-80" style={{ height: `${Math.max(3, (d.count / max) * 100)}%` }} />
                      <span className="text-[10px] text-gray-400">{d.label}</span>
                    </div>
                  ))}
                </div>
              )
            })()}
            <p className="text-[11px] text-gray-400 mt-2">عدد البلاغات المنشأة يوميًا — آخر 14 يومًا من آخر 30 يومًا المجلبة</p>
          </div>
        )}
      </section>
    </div>
  )
}