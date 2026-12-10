import { useQuery } from '@tanstack/react-query'
import { RefreshCw, AlertCircle, PauseCircle } from 'lucide-react'
import { devicesApi } from '../services/devices.service'

function ago(iso) {
  if (!iso) return 'لم تتم مزامنة بعد'
  const seconds = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000))
  if (seconds < 60) return `قبل ${seconds} ث`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `قبل ${minutes} د`
  return `قبل ${Math.floor(minutes / 60)} س`
}

/** مؤشر مزامنة مدمج في الهيدر — لا يعرض تفاصيل كثيرة، والتفاصيل في title فقط. */
export default function SyncIndicator() {
  const { data } = useQuery({
    queryKey: ['discovery-status'],
    queryFn: devicesApi.discoveryStatus,
    staleTime: 30000,
    refetchInterval: 60000,
    refetchIntervalInBackground: false,
    retry: false,
  })
  const disc = data?.data
  const stopped = !disc || disc.interval === 'off' || !disc.scheduler_active
  const failed = disc?.last_sync?.status === 'failed'
  const Icon = stopped ? PauseCircle : failed ? AlertCircle : RefreshCw
  const label = stopped
    ? 'المزامنة متوقفة'
    : failed
      ? 'آخر مزامنة فاشلة'
      : `آخر مزامنة: ${ago(disc.last_sync?.finished_at)}`
  const cls = stopped || failed
    ? 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-500/10 border-amber-200 dark:border-amber-700/40'
    : 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-700/40'

  return (
    <span
      title={`${label} — الفاصل: ${disc?.interval || 'غير معروف'}`}
      aria-label={label}
      className={`hidden lg:inline-flex items-center gap-1.5 h-[44px] px-2.5 rounded-xl border text-[11px] font-bold transition-colors ${cls}`}
    >
      <Icon size={14} className={stopped || failed ? '' : 'animate-pulse'} />
      <span className="max-w-[150px] truncate">{label}</span>
    </span>
  )
}
