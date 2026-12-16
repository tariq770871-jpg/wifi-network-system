import { Outlet, Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuthStore } from '../hooks/useAuth'
import { useSiteStore } from '../hooks/useSiteStore'
import { ticketsApi } from '../services/tickets.service'
import { usersApi } from '../services/users.service'
import { LayoutDashboard, Ticket, MapPin, Map, Router, BarChart3, LogOut, Menu, Settings, Users as UsersIcon, X, Sun, Moon, Bell, ChevronLeft, ChevronDown, Search, Network, Shield, GitBranch, Activity, ScrollText, ClipboardList, Gauge, Warehouse } from 'lucide-react'
import { useState, useEffect, useMemo, useCallback, useContext, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import toast from 'react-hot-toast'
import { socket, initSocket, disconnectSocket, REALTIME_ENABLED } from '../services/socketClient'
import { LangContext } from '../i18n'
// FEATURE: مبدّل الشبكات — قائمة منسدلة أعلى الشاشة للتنقل بين الشبكات
import SiteSwitcher from './SiteSwitcher'
// FEATURE: أزرار تمرير سريع (أعلى/أسفل الصفحة) بتمرير ناعم
import ScrollTopButton from './ScrollTopButton'
// FEATURE: زر تفعيل إشعارات Web Push
import PushEnableButton from './PushEnableButton'
// FEATURE: مؤشر حالة الاتصال ورسائل الانقطاع/البطء
import { ConnectionBadge, ConnectionBanner } from './ConnectionStatus'
// FEATURE: بحث عام سريع في الهيدر
import GlobalSearch from './GlobalSearch'
// FEATURE: مؤشر مزامنة مدمج (التفاصيل عند التحويم فقط)
import SyncIndicator from './SyncIndicator'
import { formatTime } from '../utils/formatDate'

const THEME_KEY = 'theme'
const NOTIF_KEY = 'wifi_notifications'
const REMINDER_KEY = 'wifi_daily_safety_notice'
const REMINDER_INTERVAL_MS = 24 * 60 * 60 * 1000
const TOAST_MS = 8000

function getStoredNotifications() {
  try {
    const parsed = JSON.parse(localStorage.getItem(NOTIF_KEY) || '[]')
    // التذكير اليومي رسالة منفصلة (Toast) — لا يُخزّن في سجل أعطال/تنبيهات العمل
    return Array.isArray(parsed)
      ? parsed.filter(n => !String(n?.text || '').startsWith('تذكير يومي:')).slice(0, 50)
      : []
  } catch {
    return []
  }
}

/** رسالة عائمة بعد الدخول — مرة كل 24 ساعة لكل مستخدم (تُحفظ في الجهاز). */
function showDailySafetyNotice(user) {
  if (!user?.id) return

  const key = `${REMINDER_KEY}_${user.id}`
  let lastShown = 0
  try { lastShown = Number(localStorage.getItem(key) || 0) } catch { /* التخزين غير متاح */ }
  if (Date.now() - lastShown < REMINDER_INTERVAL_MS) return
  try { localStorage.setItem(key, String(Date.now())) } catch { /* تجاهل */ }

  toast.custom((t) => (
    <div dir="rtl" className="w-[min(420px,calc(100vw-2rem))] bg-white dark:bg-gray-800 border border-blue-200 dark:border-blue-700 rounded-2xl shadow-xl p-4 animate-fade-in-scale">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl gradient-primary text-white flex items-center justify-center flex-shrink-0">
          <Shield size={20} />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-bold text-gray-900 dark:text-white leading-relaxed">
            بسم الله الرحمن الرحيم، توكلت على الله رب العالمين
          </p>
          <p className="text-xs text-gray-600 dark:text-gray-300 mt-2 leading-relaxed">
            الإخلاص صمام الأمان في ميادين العمل
          </p>
          <p className="text-xs text-amber-700 dark:text-amber-300 font-semibold mt-1 leading-relaxed">
            وهام لسلامتك: ارتدي أدوات السلامة
          </p>
        </div>
        <button
          onClick={() => toast.dismiss(t.id)}
          className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 p-1 rounded-lg flex-shrink-0"
          aria-label="إغلاق التنبيه"
        >
          <X size={16} />
        </button>
      </div>
    </div>
  ), { duration: TOAST_MS, position: 'top-left' })
}

/** لوحة إشعارات واحدة — تُستخدم في الهيدر والشريط المطوي بسلوك متطابق تماماً. */
function NotificationPanel({ notifications, unreadCount, onReadAll, onReadOne, onClose, placement = 'header' }) {
  const navigate = useNavigate()
  const { t } = useContext(LangContext)
  const position = placement === 'sidebar'
    ? 'absolute bottom-full left-0 mb-2 w-[min(320px,calc(100vw-2rem))]'
    : 'absolute top-full left-0 mt-2 w-[min(340px,calc(100vw-1.5rem))]'

  return (
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} />
      <div
        className={`${position} card p-0 z-50 animate-fade-in-scale overflow-hidden shadow-xl`}
        role="dialog"
        aria-label={t('app.notifications')}
      >
        <div className="flex items-center justify-between p-3.5 border-b border-gray-100 dark:border-gray-700/50">
          <div className="flex items-center gap-2">
            <Bell size={16} className="text-primary" />
            <h3 className="text-sm font-bold text-gray-900 dark:text-white">{t('app.notifications')}</h3>
            {unreadCount > 0 && (
              <span className="text-[10px] font-bold bg-red-500 text-white rounded-full px-1.5 py-0.5 min-w-[20px] text-center">
                {unreadCount}
              </span>
            )}
          </div>
          {unreadCount > 0 && (
            <button
              onClick={onReadAll}
              className="text-xs text-primary hover:underline font-medium"
            >
              {t('app.readAll')}
            </button>
          )}
        </div>
        <div className="max-h-[min(70vh,360px)] overflow-y-auto">
          {notifications.length === 0 ? (
            <div className="p-8 text-center">
              <Bell size={28} className="text-gray-300 dark:text-gray-600 mx-auto mb-3" />
              <p className="text-sm text-gray-400 dark:text-gray-500">{t('app.noNotifications')}</p>
            </div>
          ) : (
            notifications.slice(0, 20).map(n => (
              <div
                key={n.id}
                className={`px-3.5 py-3 text-xs border-b border-gray-50 dark:border-gray-700/30 last:border-0 transition-colors hover:bg-gray-50 dark:hover:bg-gray-700/30 cursor-pointer ${!n.read ? 'bg-blue-50/50 dark:bg-blue-500/5' : ''}`}
                onClick={() => {
                  onReadOne(n.id)
                  onClose()
                  if (n.link) navigate(n.link)
                }}
              >
                <div className="flex items-start gap-2">
                  {!n.read && <div className="w-1.5 h-1.5 rounded-full bg-primary mt-1.5 flex-shrink-0" />}
                  <div className="flex-1 min-w-0">
                    <div className="text-gray-700 dark:text-gray-300 leading-relaxed break-words">{n.text}</div>
                    <div className="text-gray-400 dark:text-gray-500 mt-1">{n.time}</div>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </>
  )
}

// FEATURE: مجموعات القائمة الجانبية القابلة للطي — نفس التبويبات والصلاحيات، تنظيم بصري فقط
const NAV_GROUPS = [
  {
    id: 'daily', label: 'العمل اليومي', items: [
      { path: '/', labelKey: 'nav.home', icon: LayoutDashboard, roles: ['admin','support','technician'] },
      { path: '/tickets', labelKey: 'nav.tickets', icon: Ticket, roles: ['admin','support','technician'] },
      { path: '/technician-tasks', labelKey: 'nav.technicianTasks', icon: ClipboardList, roles: ['admin','support','technician'] },
    ],
  },
  {
    id: 'network', label: 'الأجهزة والشبكة', items: [
      { path: '/devices', labelKey: 'nav.devices', icon: Router, roles: ['admin','support','technician'] },
      // FEATURE: تبويب النبض/Ping — تنفيذ نبض من الراوتر (Admin/Support)
      { path: '/devices/ping', labelKey: 'nav.ping', icon: Activity, roles: ['admin','support'] },
      // FEATURE: الشبكات/المواقع — القراءة لكل الأدوار (الكتابة للمدير فقط في الخلفية)
      { path: '/sites', labelKey: 'nav.sites', icon: Network, roles: ['admin','support','technician'] },
      // FEATURE: مسارات الشبكة — القراءة للجميع، ضبط العتبة والتأكيد للمدير/الدعم
      { path: '/routes', labelKey: 'nav.routes', icon: GitBranch, roles: ['admin','support','technician'] },
    ],
  },
  {
    id: 'maps', label: 'الخرائط', items: [
      { path: '/map-points', labelKey: 'nav.mapPoints', icon: Map, roles: ['admin','support','technician'] },
      { path: '/tracking', labelKey: 'nav.tracking', icon: MapPin, roles: ['admin','support','technician'] },
    ],
  },
  {
    id: 'warehouses', label: 'المخازن', items: [
      // FEATURE: المخازن والجرد — القراءة لكل الأدوار (الكتابة للمدير فقط في الخلفية)
      { path: '/warehouses', labelKey: 'nav.warehouses', icon: Warehouse, roles: ['admin','support','technician'] },
    ],
  },
  {
    id: 'admin', label: 'الإدارة', items: [
      { path: '/reports', labelKey: 'nav.reports', icon: BarChart3, roles: ['admin','support'] },
      { path: '/users', labelKey: 'nav.users', icon: UsersIcon, roles: ['admin'] },
      { path: '/audit-logs', labelKey: 'nav.auditLogs', icon: ScrollText, roles: ['admin'] },
      { path: '/performance', labelKey: 'nav.performance', icon: Gauge, roles: ['admin'] },
      { path: '/settings', labelKey: 'nav.settings', icon: Settings, roles: ['admin','support','technician'] },
    ],
  },
]
const allNavItems = NAV_GROUPS.flatMap((g) => g.items)

function getInitialThemeMode() {
  if (typeof window === 'undefined') return 'light'
  const saved = localStorage.getItem(THEME_KEY)
  if (saved === 'light' || saved === 'dark' || saved === 'auto') return saved
  return 'light'
}

export default function Layout() {
  const { user, logout } = useAuthStore()
  const { t, lang, setLang } = useContext(LangContext)
  const location = useLocation()
  const [isDesktop, setIsDesktop] = useState(
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : false
  )
  const [sidebarOpen, setSidebarOpen] = useState(true)
  // FEATURE: حالة طي مجموعات القائمة الجانبية محفوظة في المتصفح (الافتراضي: اليومي والشبكة مفتوحتان)
  const [openGroups, setOpenGroups] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('wifi_sidebar_groups') || '{}')
      return { daily: true, network: true, ...saved }
    } catch { return { daily: true, network: true } }
  })
  const toggleGroup = (id) => {
    setOpenGroups((prev) => {
      const next = { ...prev, [id]: !prev[id] }
      try { localStorage.setItem('wifi_sidebar_groups', JSON.stringify(next)) } catch { /* التخزين غير متاح */ }
      return next
    })
  }
  // BUGFIX: كانت «mobileOpen» ناقصة الحرف m — ReferenceError ينهار كلياً على الجوال (سطح المكتب
  // ينجو فقط لأن التقييم القصير لا يلمس mobileOpen) — اكتشفتها اختبارات iPhone
  const [mobileOpen, setMobileOpen] = useState(false)
  const [themeMode, setThemeMode] = useState(getInitialThemeMode)
  const [notifications, setNotifications] = useState(getStoredNotifications)
  const [showNotifPanel, setShowNotifPanel] = useState(false)
  // مصدر اللوحة: هيدر أو شريط مطوي — تمنع فتح نسختين في آن واحد
  const [notifSource, setNotifSource] = useState('header')
  const queryClient = useQueryClient()
  const userRole = user?.role || 'technician'
  const visibleGroups = NAV_GROUPS
    .map((g) => ({ ...g, items: g.items.filter((item) => item.roles.includes(userRole)) }))
    .filter((g) => g.items.length > 0)
  const navItems = visibleGroups.flatMap((g) => g.items)

  // PERFORMANCE: تحميل مسبق لصفحة البلاغات عند مرور المؤشر عليها (أو التركيز بلوحة المفاتيح)
  // بنفس مفتاح/دوال استعلام TicketsPage الافتراضية (حالة '' + الشبكة المختارة حالياً)
  // حتى تفتح الصفحة فوراً عند النقر. الفني لا يجلب قائمة المستخدمين (مفعّلة للمدير/الدعم فقط هناك).
  const prefetchTickets = () => {
    try {
      const sid = useSiteStore.getState().selectedSiteId
      const siteParams = sid !== 'all' ? { site_id: Number(sid) } : {}
      queryClient.prefetchQuery({
        queryKey: ['tickets', '', sid],
        queryFn: () => ticketsApi.getAll({ ...siteParams }),
      })
      if (userRole === 'admin' || userRole === 'support') {
        queryClient.prefetchQuery({ queryKey: ['users'], queryFn: usersApi.getAll })
      }
    } catch { /* التحميل المسبق أفضل جهد — لا يؤثر على التصفح أبداً */ }
  }

  const resolvedTheme = useMemo(() => {
    if (themeMode === 'auto') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
    }
    return themeMode
  }, [themeMode])

  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle('dark', resolvedTheme === 'dark')
    localStorage.setItem(THEME_KEY, themeMode)
  }, [resolvedTheme, themeMode])

  useEffect(() => {
    if (themeMode !== 'auto') return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const handler = () => setThemeMode(prev => prev)
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [themeMode])

  useEffect(() => {
    const handler = () => {
      const saved = localStorage.getItem(THEME_KEY)
      if (saved && saved !== themeMode) setThemeMode(saved)
    }
    window.addEventListener('theme-change', handler)
    return () => window.removeEventListener('theme-change', handler)
  }, [themeMode])

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)')
    const onChange = (e) => {
      setIsDesktop(e.matches)
      if (!e.matches) setMobileOpen(false)
    }
    setIsDesktop(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  const toggleTheme = () => {
    setThemeMode(resolvedTheme === 'dark' ? 'light' : 'dark')
  }

  const addNotification = useCallback((message, link = null) => {
    setNotifications(prev => [{ id: Date.now() + Math.random(), text: message, read: false, link, time: formatTime(new Date()) }, ...prev].slice(0, 50))
  }, [])

  // صندوق الإشعارات يبقى بعد تحديث الصفحة — نفس فكرة اختيار الشبكة المحفوظ
  useEffect(() => {
    try { localStorage.setItem(NOTIF_KEY, JSON.stringify(notifications)) } catch { /* التخزين غير متاح */ }
  }, [notifications])

  // Realtime updates: Socket.IO عند توفره، وإلا تحديث دوري آمن للـ Serverless
  useEffect(() => {
    if (!user) {
      disconnectSocket()
      return
    }

    // بديل Serverless (Vercel): لا WebSocket — نحدّث البيانات دورياً بدلاً من الاتصال الفاشل
    // المزامنة تشمل كل التبويبات: البلاغات، الداشبورد، الأجهزة، الخريطة
    if (!REALTIME_ENABLED) {
      const interval = setInterval(() => {
        queryClient.invalidateQueries({ queryKey: ['tickets'] })
        queryClient.invalidateQueries({ queryKey: ['dashboard'] })
        queryClient.invalidateQueries({ queryKey: ['technician-workload'] })
        queryClient.invalidateQueries({ queryKey: ['devices'] })
        queryClient.invalidateQueries({ queryKey: ['devices-map'] })
        queryClient.invalidateQueries({ queryKey: ['map-points'] })
        queryClient.invalidateQueries({ queryKey: ['network-routes'] })
      }, 60000)
      return () => clearInterval(interval)
    }

    initSocket(user.role)

    // FEATURE: تجميع تحديثات الأجهزة في دفعة واحدة — بدل إعادة جلب قائمة الأجهزة
    // مع كل حدث socket (حتى 15 حدثاً في الدورة الواحدة) مع الحفاظ على التنبيه الفوري.
    let deviceRefreshTimer = null
    const scheduleDeviceRefresh = () => {
      if (deviceRefreshTimer) return
      deviceRefreshTimer = setTimeout(() => {
        deviceRefreshTimer = null
        queryClient.invalidateQueries({ queryKey: ['devices'] })
        queryClient.invalidateQueries({ queryKey: ['devices-map'] })
        queryClient.invalidateQueries({ queryKey: ['dashboard'] })
        // تغيّر حالة الأجهزة (صيانة/طفي) ينعكس على قائمة أجهزة الصيانة في لوحة المهام
        queryClient.invalidateQueries({ queryKey: ['technician-workload'] })
        queryClient.invalidateQueries({ queryKey: ['network-routes'] })
      }, 3000)
    }

    const invalidateTicketViews = (event) => {
      queryClient.invalidateQueries({ queryKey: ['tickets'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      queryClient.invalidateQueries({ queryKey: ['technician-workload'] })
      if (event?.id != null) {
        queryClient.invalidateQueries({ queryKey: ['ticket', event.id] })
      }
    }

    const onTicketCreated = (event) => {
      toast.success(event.message, { position: 'top-left', duration: TOAST_MS })
      addNotification(event.message, event?.id != null ? `/tickets?ticket=${event.id}` : '/tickets')
      invalidateTicketViews(event)
    }

    const onTicketUpdated = (event) => {
      toast.success(event.message, { position: 'top-left', duration: TOAST_MS })
      addNotification(event.message, event?.id != null ? `/tickets?ticket=${event.id}` : '/tickets')
      invalidateTicketViews(event)
    }

    // حذف بلاغ (مدير) — يختفي فوراً من جدول المهام والبلاغات المفتوحة
    const onTicketDeleted = (event) => {
      const message = event?.message || 'تم حذف البلاغ'
      toast.success(message, { position: 'top-left', duration: TOAST_MS })
      addNotification(message, '/tickets')
      invalidateTicketViews(event)
      if (event?.id != null) {
        queryClient.removeQueries({ queryKey: ['ticket', event.id] })
      }
    }

    // FEATURE: إشعارات الأجهزة — إضافة جهاز / جهاز طفي (من اكتشاف MikroTik)
    const onDeviceEvent = (event) => {
      const parts = [];
      if (event?.name) parts.push(event.name);
      if (event?.site_name) parts.push(`الشبكة: ${event.site_name}`);
      if (event?.route_name) parts.push(`المسار: ${event.route_name}`);
      const suffix = parts.length ? ' — ' + parts.join(' — ') : '';
      const base = event?.message || 'تحديث حالة جهاز';
      const message = (String(base).includes('الشبكة:') || String(base).includes('المسار:')) ? base : (base + suffix);
      toast.success(message, { position: 'top-left', duration: TOAST_MS })
      addNotification(message, event?.id != null ? `/devices?device=${event.id}` : '/devices')
      scheduleDeviceRefresh()
    }

    // FEATURE: جهاز أضافه فني — يصل المدير/الدعم فوراً مع رابط فلتر «بانتظار الموافقة»
    const onApprovalRequested = (event) => {
      const message = event?.message || 'جهاز جديد بانتظار الموافقة'
      toast.success(message, { position: 'top-left', duration: TOAST_MS })
      addNotification(message, event?.id != null ? `/devices?device=${event.id}` : '/devices?device_filter=pending_approval')
      scheduleDeviceRefresh()
    }

    // FEATURE: نتيجة المراجعة تصل للفني (وللمدير/الدعم) دون إعادة تحميل الصفحة
    const onApprovalReviewed = (event) => {
      const message = event?.message || 'تم تحديث حالة الموافقة على جهاز'
      toast.success(message, { position: 'top-left', duration: TOAST_MS })
      addNotification(message, '/devices')
      scheduleDeviceRefresh()
    }

    // FEATURE: تنبيهات المسارات — سقوط كامل / انقطاع جزئي / عودة المسار
    const onRouteAlert = (event) => {
      const message = event?.message || 'تنبيه على أحد المسارات'
      const notify = event?.event_type === 'recovered' ? toast.success : toast.error
      notify(message, { position: 'top-left', duration: TOAST_MS })
      const firstDevice = Array.isArray(event?.offline_devices) ? event.offline_devices[0] : null
      addNotification(message, firstDevice?.id != null
        ? `/devices?device=${firstDevice.id}`
        : (event?.route_id != null ? `/network-routes?route=${event.route_id}` : '/network-routes'))
      queryClient.invalidateQueries({ queryKey: ['network-routes'] })
      queryClient.invalidateQueries({ queryKey: ['network-route-alerts', event?.route_id] })
      scheduleDeviceRefresh()
    }

    socket.on('ticket:created', onTicketCreated)
    socket.on('ticket:updated', onTicketUpdated)
    socket.on('ticket:deleted', onTicketDeleted)
    socket.on('device:created', onDeviceEvent)
    socket.on('device:offline', onDeviceEvent)
    socket.on('device:online', onDeviceEvent)
    socket.on('device:approval-requested', onApprovalRequested)
    socket.on('device:approval-reviewed', onApprovalReviewed)
    socket.on('route:alert', onRouteAlert)

    return () => {
      socket.off('ticket:created', onTicketCreated)
      socket.off('ticket:updated', onTicketUpdated)
      socket.off('ticket:deleted', onTicketDeleted)
      socket.off('device:created', onDeviceEvent)
      socket.off('device:offline', onDeviceEvent)
      socket.off('device:online', onDeviceEvent)
      socket.off('device:approval-requested', onApprovalRequested)
      socket.off('device:approval-reviewed', onApprovalReviewed)
      socket.off('route:alert', onRouteAlert)
      if (deviceRefreshTimer) clearTimeout(deviceRefreshTimer)
      socket.disconnect()
    }
  }, [user, queryClient, addNotification])

  const unreadCount = notifications.filter(n => !n.read).length

  const openNotifications = (source) => {
    if (showNotifPanel && notifSource === source) {
      setShowNotifPanel(false)
      return
    }
    setNotifSource(source)
    setShowNotifPanel(true)
  }
  const closeNotifications = () => setShowNotifPanel(false)
  const markAllRead = () => setNotifications(prev => prev.map(n => ({ ...n, read: true })))
  const markRead = (id) => setNotifications(prev => prev.map(n => n.id === id ? { ...n, read: true } : n))

  // إغلاق صندوق الإشعارات عند الضغط في أي مكان خارجه (أو Escape) — للهاتف والكمبيوتر
  useEffect(() => {
    if (!showNotifPanel) return undefined
    const onPointerDown = (e) => {
      if (!e.target?.closest?.('[data-notification-area]')) setShowNotifPanel(false)
    }
    const onKey = (e) => { if (e.key === 'Escape') setShowNotifPanel(false) }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [showNotifPanel])

  // التنبيه اليومي رسالة منفصلة تماماً عن سجل الأعطال: Toast مرة كل 24 ساعة فقط
  const noticeShownForRef = useRef(null)
  useEffect(() => {
    if (!user?.id || noticeShownForRef.current === user.id) return
    noticeShownForRef.current = user.id
    showDailySafetyNotice(user)
  }, [user])

  const currentPage = allNavItems.find(i => i.path === location.pathname)
  const roleLabel = userRole === 'admin' ? t('app.role.admin') : userRole === 'support' ? t('app.role.support') : t('app.role.technician')
  const roleShort = userRole === 'admin' ? t('app.role.adminShort') : userRole === 'support' ? t('app.role.support') : t('app.role.technician')

  const renderNavLink = (item) => {
    const Icon = item.icon
    const isActive = location.pathname === item.path
    const label = t(item.labelKey)
    return (
      <Link
        key={item.path}
        to={item.path}
        onClick={() => !isDesktop && setMobileOpen(false)}
        onMouseEnter={item.path === '/tickets' ? prefetchTickets : undefined}
        onFocus={item.path === '/tickets' ? prefetchTickets : undefined}
        className={`flex items-center gap-3 px-3 py-2.5 min-h-[44px] rounded-xl text-sm font-medium transition-all duration-200 group ${
          isActive
            ? 'bg-primary text-white shadow-md shadow-primary/20'
            : 'text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700/50 hover:text-gray-900 dark:hover:text-white'
        }`}
      >
        <Icon size={19} className={isActive ? '' : 'group-hover:scale-110 transition-transform'} />
        {(sidebarOpen || !isDesktop) && <span>{label}</span>}
        {isActive && !sidebarOpen && isDesktop && (
          <div className="absolute right-0 w-1 h-6 bg-primary rounded-l-full" />
        )}
      </Link>
    )
  }

  return (
    <div className="flex h-screen bg-surface dark:bg-surface-dark">
      {/* Mobile backdrop */}
      {!isDesktop && mobileOpen && (
        <div
          className="fixed inset-0 bg-black/40 z-40 modal-backdrop transition-opacity"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* ===== SIDEBAR ===== */}
      <aside aria-label="القائمة الجانبية" className={`${
        isDesktop
          ? `${sidebarOpen ? 'w-64' : 'w-[72px]'} relative flex-shrink-0`
          : `fixed top-0 right-0 h-full w-72 z-50 ${mobileOpen ? 'translate-x-0 visible pointer-events-auto' : 'translate-x-full invisible pointer-events-none'}`
      } bg-white dark:bg-gray-800 border-l border-gray-200/80 dark:border-gray-700/50 transition-all duration-300 flex flex-col`}>
        {/* Logo area */}
        <div className="h-16 flex items-center justify-between px-4 border-b border-gray-100 dark:border-gray-700/50 flex-shrink-0">
          {sidebarOpen || !isDesktop ? (
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg gradient-primary flex items-center justify-center shadow-sm">
                <svg viewBox="0 0 24 24" fill="none" className="w-5 h-5 text-white" stroke="currentColor" strokeWidth={2}>
                  <path d="M5 12.55a11 11 0 0 1 14.08 0M1.42 9a16 16 0 0 1 21.16 0M8.53 16.11a6 6 0 0 1 6.95 0M12 20h.01" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </div>
              <span className="font-bold text-gray-900 dark:text-white text-base">WiFi Manager</span>
            </div>
          ) : (
            <div className="mx-auto w-9 h-9 rounded-lg gradient-primary flex items-center justify-center shadow-sm">
              <svg viewBox="0 0 24 24" fill="none" className="w-5 h-5 text-white" stroke="currentColor" strokeWidth={2}>
                <path d="M5 12.55a11 11 0 0 1 14.08 0M1.42 9a16 16 0 0 1 21.16 0M8.53 16.11a6 6 0 0 1 6.95 0M12 20h.01" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </div>
          )}
          <button
            onClick={() => isDesktop ? setSidebarOpen(!sidebarOpen) : setMobileOpen(false)}
            className="p-2 min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
          >
            {isDesktop ? <ChevronLeft size={18} className={`transition-transform duration-300 ${!sidebarOpen ? 'rotate-180' : ''}`} /> : <X size={18} />}
          </button>
        </div>

        {/* Navigation */}
        <nav aria-label={t('nav.sidebar')} className="flex-1 py-3 px-3 space-y-1 overflow-y-auto">
          {isDesktop && !sidebarOpen ? (
            navItems.map(renderNavLink)
          ) : (
            visibleGroups.map((group) => {
              const groupHasActive = group.items.some((i) => i.path === location.pathname)
              const groupOpen = groupHasActive || !!openGroups[group.id]
              return (
                <div key={group.id}>
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.id)}
                    aria-expanded={groupOpen}
                    className="w-full flex items-center justify-between px-3 pt-3 pb-1 min-h-[36px] text-[11px] font-bold text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300 transition-colors"
                  >
                    <span>{group.label}</span>
                    <ChevronDown size={14} className={`transition-transform duration-200 ${groupOpen ? '' : '-rotate-90'}`} />
                  </button>
                  {groupOpen && group.items.map(renderNavLink)}
                </div>
              )
            })
          )}
        </nav>

        {/* Sidebar Footer */}
        <div className="border-t border-gray-100 dark:border-gray-700/50 p-3 flex-shrink-0 space-y-1">
          {/* Notification bell (collapsed sidebar) */}
          {isDesktop && !sidebarOpen && (
            <div className="relative" data-notification-area>
              <button
                onClick={() => openNotifications('sidebar')}
                aria-label={t('app.notifications')}
                aria-expanded={showNotifPanel && notifSource === 'sidebar'}
                className="flex items-center justify-center w-full px-3 py-2.5 min-h-[44px] rounded-xl text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors relative"
              >
                <div className="relative">
                  <Bell size={19} />
                  {unreadCount > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 bg-red-500 text-white text-[10px] font-bold rounded-full flex items-center justify-center min-w-[18px] h-[18px] px-1">
                      {unreadCount > 9 ? '9+' : unreadCount}
                    </span>
                  )}
                </div>
              </button>
              {showNotifPanel && notifSource === 'sidebar' && (
                <NotificationPanel
                  notifications={notifications}
                  unreadCount={unreadCount}
                  onReadAll={markAllRead}
                  onReadOne={markRead}
                  onClose={closeNotifications}
                  placement="sidebar"
                />
              )}
            </div>
          )}

          {/* Language toggle */}
          <button
            onClick={() => setLang(lang === 'ar' ? 'en' : 'ar')}
            className={`flex items-center gap-3 px-3 py-2.5 min-h-[44px] rounded-xl text-sm font-medium transition-all duration-200 w-full text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700/50 hover:text-gray-900 dark:hover:text-white`}
          >
            <span className="w-[19px] text-center text-xs font-bold" aria-hidden="true">{lang === 'ar' ? 'EN' : 'ع'}</span>
            {(sidebarOpen || !isDesktop) && <span>{lang === 'ar' ? 'English' : 'العربية'}</span>}
          </button>

          {/* Theme toggle */}
          <button
            onClick={toggleTheme}
            className={`flex items-center gap-3 px-3 py-2.5 min-h-[44px] rounded-xl text-sm font-medium transition-all duration-200 w-full text-gray-600 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700/50 hover:text-gray-900 dark:hover:text-white`}
          >
            {resolvedTheme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
            {(sidebarOpen || !isDesktop) && <span>{resolvedTheme === 'dark' ? t('app.theme.light') : t('app.theme.dark')}</span>}
          </button>

          {/* User info */}
          {sidebarOpen || !isDesktop ? (
            <div className="flex items-center gap-3 px-3 py-3 rounded-xl bg-gray-50 dark:bg-gray-700/30">
              <div className="w-9 h-9 rounded-lg gradient-primary text-white flex items-center justify-center text-sm font-bold flex-shrink-0 shadow-sm">
                {user?.full_name?.[0] || 'U'}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold truncate text-gray-900 dark:text-white">{user?.full_name}</p>
                <p className="text-xs text-gray-500 dark:text-gray-400">{roleLabel}</p>
              </div>
              <button
                onClick={logout}
                className="p-2 min-w-[44px] min-h-[44px] flex items-center justify-center text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-lg transition-colors"
                title={t('app.logout')}
                aria-label={t('app.logout')}
              >
                <LogOut size={16} />
              </button>
            </div>
          ) : (
            <button
              onClick={logout}
              className="flex items-center justify-center w-full px-3 py-2.5 rounded-xl text-gray-500 dark:text-gray-400 hover:bg-red-50 dark:hover:bg-red-500/10 hover:text-red-500 transition-colors"
              title="تسجيل الخروج"
            >
              <LogOut size={19} />
            </button>
          )}
        </div>
      </aside>

      {/* ===== MAIN CONTENT ===== */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header Bar */}
        <header aria-label="شريط الأدوات" className="h-14 bg-white/80 dark:bg-gray-800/80 backdrop-blur-lg border-b border-gray-200/80 dark:border-gray-700/50 flex items-center justify-between px-4 md:px-6 flex-shrink-0 z-30">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            {/* Mobile hamburger - inside header */}
            {!isDesktop && (
              <button
                onClick={() => setMobileOpen(true)}
                className="p-2 -mr-2 min-w-[44px] min-h-[44px] flex items-center justify-center text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-xl transition-colors"
                aria-label="فتح القائمة الجانبية"
                aria-expanded={mobileOpen}
              >
                <Menu size={20} />
              </button>
            )}
            <span aria-hidden="true" className="hidden sm:block text-sm sm:text-base font-bold text-gray-900 dark:text-white truncate min-w-0">
              {currentPage ? t(currentPage.labelKey) : t('nav.home')}
            </span>
            {/* FEATURE: مبدّل الشبكات — يفلتر البلاغات والأجهزة في كل الصفحات */}
            <div className="shrink-0"><SiteSwitcher /></div>
          </div>

          <div className="flex items-center gap-1 sm:gap-2">
            {/* FEATURE: بحث عام سريع — جهاز/مستخدم/شبكة/بلاغ من مكان واحد */}
            <GlobalSearch />
            {/* FEATURE: حالة الاتصال — متصل / بطيء / غير متصل */}
            <ConnectionBadge />
            {/* FEATURE: آخر مزامنة — مخفي على الشاشات الصغيرة كي يبقى الهيدر خفيفاً */}
            <SyncIndicator />
            {/* FEATURE: تفعيل إشعارات المتصفح/الهاتف (Web Push) */}
            <PushEnableButton />
            {/* Notification bell (header) */}
            <div className="relative" data-notification-area>
              <button
                onClick={() => openNotifications('header')}
                className="relative p-2.5 min-w-[44px] min-h-[44px] text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-xl transition-colors"
                aria-label={t('app.notifications')}
                aria-expanded={showNotifPanel && notifSource === 'header'}
              >
                <Bell size={19} />
                {unreadCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 w-2.5 h-2.5 bg-red-500 rounded-full border-2 border-white dark:border-gray-800" />
                )}
              </button>
              {showNotifPanel && notifSource === 'header' && (
                <NotificationPanel
                  notifications={notifications}
                  unreadCount={unreadCount}
                  onReadAll={markAllRead}
                  onReadOne={markRead}
                  onClose={closeNotifications}
                  placement="header"
                />
              )}
            </div>

            {/* User avatar (header) */}
            <div className="hidden sm:flex items-center gap-2.5 pr-2 border-r border-gray-200 dark:border-gray-700 mr-1">
              <div className="w-8 h-8 rounded-lg gradient-primary text-white flex items-center justify-center text-xs font-bold shadow-sm">
                {user?.full_name?.[0] || 'U'}
              </div>
              {isDesktop && (
                <div className="hidden xl:block">
                  <p className="text-sm font-medium text-gray-900 dark:text-white leading-tight">{user?.full_name}</p>
                  <p className="text-[11px] text-gray-400 dark:text-gray-500">
                    {roleShort}
                  </p>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* FEATURE: رسالة واضحة عند انقطاع الاتصال أو بطئه — تمنع شاشة فارغة مبهِمة */}
        <ConnectionBanner />

        {/* Page Content */}
        <main className="flex-1 overflow-auto p-4 md:p-6 lg:p-8">
          <Outlet />
        </main>
        {/* FEATURE: أزرار التمرير السريع — أعلى وأسفل الصفحة بتمرير ناعم */}
        <ScrollTopButton />
      </div>
    </div>
  )
}