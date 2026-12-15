import { lazy, Suspense } from 'react'
import { Routes, Route, useNavigate } from 'react-router-dom'
import { ShieldAlert } from 'lucide-react'
import { Toaster } from 'react-hot-toast'
import ErrorBoundary from './components/ErrorBoundary'
import { Skeleton, CardsSkeleton, TableSkeleton } from './components/Skeleton'
import LangProvider from './components/LangProvider'
import Layout from './components/Layout'
import ProtectedRoute from './components/ProtectedRoute'
import { useAuthStore } from './hooks/useAuth'

// PERFORMANCE: code splitting — كل صفحة bundle مستقل يُحمّل عند الطلب
const LoginPage = lazy(() => import('./pages/LoginPage'))
const DashboardPage = lazy(() => import('./pages/Dashboard/DashboardPage'))
const TicketsPage = lazy(() => import('./pages/Tickets/TicketsPage'))
const TechnicianTasksPage = lazy(() => import('./pages/TechnicianTasks/TechnicianTasksPage'))
const TrackingPage = lazy(() => import('./pages/Tracking/TrackingPage'))
const MapPointsPage = lazy(() => import('./pages/MapPoints/MapPointsPage'))
const DevicesPage = lazy(() => import('./pages/Devices/DevicesPage'))
const PingPage = lazy(() => import('./pages/Devices/PingPage'))
const ReportsPage = lazy(() => import('./pages/Reports/ReportsPage'))
const SettingsPage = lazy(() => import('./pages/Settings/SettingsPage'))
const UsersPage = lazy(() => import('./pages/Users/UsersPage'))
const AuditLogsPage = lazy(() => import('./pages/AuditLogs/AuditLogsPage'))
const PerformancePage = lazy(() => import('./pages/Performance/PerformancePage'))
// FEATURE: الشبكات/المواقع — صفحة إدارة الشبكات (مبدّل التنقل بين الشبكات في الهيدر)
const SitesPage = lazy(() => import('./pages/Sites/SitesPage'))
// FEATURE: المخازن والجرد — تبويب المخازن (أصناف وكميات بحركات دخول/صرف)
const WarehousesPage = lazy(() => import('./pages/Warehouses/WarehousesPage'))
// FEATURE: مسارات الشبكة — عتبة السقوط والتأكيد والتنبيهات الفورية
const NetworkRoutesPage = lazy(() => import('./pages/NetworkRoutes/NetworkRoutesPage'))

// UX: حالة تحميل موحدة للـ lazy chunks
function PageLoader() {
  return (
    <div className="p-6 space-y-6 w-full" role="status" aria-live="polite">
      <Skeleton className="h-8 w-56" />
      <CardsSkeleton count={4} />
      <TableSkeleton rows={3} />
      <span className="sr-only">جارٍ تحميل الصفحة</span>
    </div>
  )
}

function RoleRoute({ roles, children }) {
  const { user, isAuthenticated } = useAuthStore()
  const navigate = useNavigate()
  if (!isAuthenticated || !user) return null
  if (!roles.includes(user.role)) {
    // FEATURE: رفض الصلاحية رسالة واضحة — لا إعادة توجيه صامتة تُربك المستخدم
    return (
      <div className="flex items-center justify-center p-4" role="alert">
        <div className="card max-w-lg w-full p-6 sm:p-8 text-center">
          <div className="w-14 h-14 rounded-2xl bg-red-50 dark:bg-red-500/10 text-red-600 dark:text-red-300 flex items-center justify-center mx-auto mb-4">
            <ShieldAlert size={28} />
          </div>
          <h2 className="text-lg sm:text-xl font-bold text-gray-900 dark:text-white">لا تملك صلاحية فتح هذه الصفحة</h2>
          <p className="text-sm text-gray-600 dark:text-gray-300 mt-2 leading-relaxed">
            حسابك الحالي لا يملك الصلاحية اللازمة لهذا القسم. لم يتم فقدان أي بيانات، ويمكنك العودة إلى الصفحة الرئيسية.
          </p>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="mt-5 min-h-[44px] px-5 rounded-xl bg-primary text-white text-sm font-bold hover:bg-primary-dark transition-colors"
          >
            العودة إلى الرئيسية
          </button>
        </div>
      </div>
    )
  }
  return children
}

function NotFoundPage() {
  return (
    <div className="flex flex-col items-center justify-center h-full min-h-[400px]">
      <div className="text-8xl font-bold text-gray-200 mb-4">404</div>
      <p className="text-xl text-gray-500 mb-6">الصفحة غير موجودة</p>
      <a href="/" className="text-primary hover:underline">العودة للرئيسية</a>
    </div>
  )
}

function App() {
  return (
    <ErrorBoundary>
      <LangProvider>
        <Toaster position="top-left" containerStyle={{ top: 76 }} toastOptions={{ duration: 3000 }} />
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route element={<ProtectedRoute />}>
              <Route element={<Layout />}>
                <Route path="/" element={<DashboardPage />} />
                <Route path="/tickets" element={<TicketsPage />} />
                <Route path="/technician-tasks" element={<TechnicianTasksPage />} />
                {/* الفني يحتاج هذه الصفحة لزر بدء/إيقاف بث GPS — القائمة الحية للفنيين للمدير/الدعم فقط */}
                <Route
                  path="/tracking"
                  element={<RoleRoute roles={['admin', 'support', 'technician']}><TrackingPage /></RoleRoute>}
                />
                <Route path="/map-points" element={<MapPointsPage />} />
                {/* الأجهزة: القراءة لكل الأدوار، الكتابة للمدير فقط (مفروضة في الخلفية) */}
                <Route
                  path="/devices"
                  element={<RoleRoute roles={['admin', 'support', 'technician']}><DevicesPage /></RoleRoute>}
                />
                {/* تبويب النبض/Ping — تنفيذ نبض من الراوتر (Admin/Support فقط) */}
                <Route
                  path="/devices/ping"
                  element={<RoleRoute roles={['admin', 'support']}><PingPage /></RoleRoute>}
                />
                {/* الاشتراكات والشبكات: أُزيل تبويباهما من الواجهة بطلب المستخدم — الخلفية تبقى سليمة */}
                <Route
                  path="/reports"
                  element={<RoleRoute roles={['admin', 'support']}><ReportsPage /></RoleRoute>}
                />
                <Route
                  path="/users"
                  element={<RoleRoute roles={['admin']}><UsersPage /></RoleRoute>}
                />
                {/* FEATURE: سجل التدقيق — للمدير فقط */}
                <Route
                  path="/audit-logs"
                  element={<RoleRoute roles={['admin']}><AuditLogsPage /></RoleRoute>}
                />
                {/* FEATURE: أداء الواجهة — قياسات Web Vitals الحقيقية من متصفحات المستخدمين (مدير فقط) */}
                <Route
                  path="/performance"
                  element={<RoleRoute roles={['admin']}><PerformancePage /></RoleRoute>}
                />
                {/* FEATURE: الشبكات/المواقع — القراءة للجميع، الإضافة/التعديل/الحذف للمدير (مفروضة في الخلفية) */}
                <Route path="/sites" element={<SitesPage />} />
                {/* FEATURE: المخازن والجرد — القراءة للجميع، الكتابة للمدير فقط (مفروضة في الخلفية) */}
                <Route path="/warehouses" element={<WarehousesPage />} />
                <Route path="/routes" element={<NetworkRoutesPage />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Route>
            </Route>
          </Routes>
        </Suspense>
      </LangProvider>
    </ErrorBoundary>
  )
}
export default App
