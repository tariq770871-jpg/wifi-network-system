import { useQueryClient } from '@tanstack/react-query'
import { Gauge, RefreshCw, Wifi, WifiOff } from 'lucide-react'
import { CONNECTION, useConnectionStatus } from '../hooks/useConnectionStatus'

const BADGE = {
  [CONNECTION.ONLINE]: {
    label: 'متصل',
    title: 'الاتصال بالخادم يعمل بشكل طبيعي',
    Icon: Wifi,
    cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-700/50',
  },
  [CONNECTION.SLOW]: {
    label: 'بطيء',
    title: 'الخادم يستجيب ببطء — قد تتأخر البيانات',
    Icon: Gauge,
    cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-700/50',
  },
  [CONNECTION.OFFLINE]: {
    label: 'غير متصل',
    title: 'لا يمكن الوصول للخادم — البيانات الظاهرة قد تكون قديمة',
    Icon: WifiOff,
    cls: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-500/10 dark:text-red-300 dark:border-red-700/50',
  },
}

/** شارة حالة الاتصال — تظهر دائماً في شريط الأدوات (أيقونة على الهاتف، كلمة على الشاشات الأكبر). */
export function ConnectionBadge() {
  const status = useConnectionStatus()
  const meta = BADGE[status] || BADGE[CONNECTION.ONLINE]
  const Icon = meta.Icon

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={meta.title}
      title={meta.title}
      className={`flex items-center gap-1.5 rounded-lg border px-2 py-2 sm:px-2.5 sm:py-1.5 text-[11px] font-bold flex-shrink-0 ${meta.cls}`}
    >
      <Icon size={15} aria-hidden="true" />
      <span className="hidden md:inline">{meta.label}</span>
    </div>
  )
}

/** رسالة واضحة أعلى المحتوى عند الانقطاع أو البطء بدل شاشة بيانات فارغة بلا تفسير. */
export function ConnectionBanner() {
  const status = useConnectionStatus()
  const queryClient = useQueryClient()

  if (status === CONNECTION.ONLINE) return null
  const offline = status === CONNECTION.OFFLINE

  return (
    <div
      role="alert"
      className={`flex items-start gap-2.5 px-4 py-2.5 md:px-6 border-b text-right ${
        offline
          ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900/60 text-red-800 dark:text-red-200'
          : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900/60 text-amber-800 dark:text-amber-200'
      }`}
    >
      {offline ? <WifiOff size={18} className="mt-0.5 flex-shrink-0" /> : <Gauge size={18} className="mt-0.5 flex-shrink-0" />}
      <div className="flex-1 min-w-0">
        <p className="text-xs sm:text-sm font-bold">
          {offline ? 'انقطع الاتصال بالخادم' : 'الشبكة بطيئة'}
        </p>
        <p className="text-[11px] sm:text-xs leading-relaxed mt-0.5">
          {offline
            ? 'البيانات الظاهرة قد تكون قديمة أو غير مكتملة. تحقق من اتصال الشبكة ثم اضغط إعادة المحاولة.'
            : 'الاستجابة تستغرق وقتاً أطول من المعتاد. نتابع التحميل تلقائياً وستظهر البيانات فور وصولها.'}
        </p>
      </div>
      {offline && (
        <button
          type="button"
          onClick={() => queryClient.invalidateQueries()}
          className="flex items-center gap-1.5 rounded-lg border border-current px-2.5 py-2 text-[11px] font-bold hover:bg-black/5 dark:hover:bg-white/5 transition-colors flex-shrink-0"
        >
          <RefreshCw size={13} />
          إعادة المحاولة
        </button>
      )}
    </div>
  )
}
