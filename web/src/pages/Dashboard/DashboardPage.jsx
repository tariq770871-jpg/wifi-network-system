import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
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
} from 'lucide-react'

// FEATURE: أزرار انتقال سريع للتبويبات الرئيسية — تظهر أعلى الداشبورد
const QUICK_NAV = [
  { to: '/', label: 'الرئيسية', icon: LayoutDashboard, roles: ['admin', 'support', 'technician'] },
  { to: '/tickets', label: 'البلاغات', icon: Ticket, roles: ['admin', 'support', 'technician'] },
  { to: '/tracking', label: 'التتبع', icon: MapPin, roles: ['admin', 'support', 'technician'] },
  { to: '/map-points', label: 'الخريطة', icon: MapIcon, roles: ['admin', 'support', 'technician'] },
  { to: '/devices', label: 'الأجهزة', icon: Router, roles: ['admin', 'support', 'technician'] },
  { to: '/sites', label: 'الشبكات', icon: Network, roles: ['admin', 'support', 'technician'] },
  { to: '/routes', label: 'المسارات', icon: GitBranch, roles: ['admin', 'support', 'technician'] },
  { to: '/reports', label: 'التقارير', icon: BarChart3, roles: ['admin', 'support'] },
]

export default function DashboardPage() {
  // FEATURE: الداشبورد معزول حسب الشبكة المختارة (شاشة الاختيار أو المبدّل أعلى الشاشة)
  const { selectedSiteId } = useSiteStore()
  const { user } = useAuthStore()
  const { data: statsData, isLoading, isError } = useQuery({
    queryKey: ['dashboard', selectedSiteId],
    queryFn: () => reportsApi.getDashboard(selectedSiteId !== 'all' ? { site_id: Number(selectedSiteId) } : {}),
  })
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
      </div>
    )
  }

  if (isLoading) {
    return (
      <div className="space-y-6 animate-fade-in">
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

      {/* Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 stagger-children">
        <StatCard title="إجمالي البلاغات" value={totalCount} icon={Ticket} color="blue" index={0} to="/tickets" />
        <StatCard title="قيد الانتظار" value={pendingCount} icon={Clock} color="orange" index={1} to="/tickets" />
        <StatCard title="قيد التنفيذ" value={inProgressCount} icon={Activity} color="purple" index={2} to="/tickets" />
        <StatCard title="مكتملة" value={completedCount} icon={CheckCircle} color="green" index={3} to="/tickets" />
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
          <Link to="/devices" className="text-xs font-medium text-primary hover:underline">فتح تبويب الأجهزة ←</Link>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 stagger-children">
          <StatCard title="إجمالي الأجهزة" value={devices.total || 0} icon={Router} color="blue" index={0} to="/devices" />
          <StatCard title="أجهزة متصلة" value={devices.online || 0} icon={Wifi} color="green" index={1} to="/devices" />
          <StatCard title="غير متصلة" value={devices.offline || 0} icon={WifiOff} color="orange" index={2} to="/devices" />
          <StatCard title="قيد الصيانة" value={devices.maintenance || 0} icon={Wrench} color="purple" index={3} to="/devices" />
        </div>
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
            <div className="h-full gradient-orange rounded-full transition-all duration-700" style={{ width: `${Math.min(100, pendingPoints * 20)}%` }} />
          </div>
        </Link>

        {/* Active Technicians */}
        <div className="card card-lift p-6 animate-fade-in [animation-delay:200ms]">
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
        </div>

        {/* Live Tracking */}
        <div className="card card-lift p-6 animate-fade-in [animation-delay:280ms]">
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
              style={{ width: `${technicians.total > 0 ? ((technicians.tracking || 0) / technicians.total * 100) : 0}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  )
}