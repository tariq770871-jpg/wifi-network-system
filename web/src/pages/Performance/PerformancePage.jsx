import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { telemetryApi } from '../../services/telemetry.service'
import EmptyState from '../../components/EmptyState'
import { CardsSkeleton, TableSkeleton } from '../../components/Skeleton'
import {
  Gauge, Timer, MousePointerClick, Layers, Zap, Server, RefreshCw,
} from 'lucide-react'

// عتبات Web Vitals الرسمية (Good / Needs Improvement) — CLS يُخزن مضروباً ×1000
const METRICS = [
  { name: 'LCP', label: 'LCP', desc: 'ظهور أكبر محتوى مرئي', icon: Timer, good: 2500, ni: 4000 },
  { name: 'INP', label: 'INP', desc: 'الاستجابة للضغط والنقر', icon: MousePointerClick, good: 200, ni: 500 },
  { name: 'CLS', label: 'CLS', desc: 'ثبات التخطيط (قفز العناصر)', icon: Layers, good: 100, ni: 250 },
  { name: 'FCP', label: 'FCP', desc: 'أول رسم مرئي', icon: Zap, good: 1800, ni: 3000 },
  { name: 'TTFB', label: 'TTFB', desc: 'استجابة الخادم الأولى', icon: Server, good: 800, ni: 1800 },
]
const metricByName = Object.fromEntries(METRICS.map((m) => [m.name, m]))

const DAY_OPTIONS = [
  { value: 1, label: 'اليوم' },
  { value: 7, label: 'آخر 7 أيام' },
  { value: 30, label: 'آخر 30 يوم' },
  { value: 90, label: 'آخر 90 يوم' },
]

function formatValue(name, value) {
  if (value === null || value === undefined) return '-'
  const v = Number(value)
  if (Number.isNaN(v)) return '-'
  if (name === 'CLS') return (v / 1000).toFixed(3)
  if (v >= 1000) return `${(v / 1000).toFixed(1)} ث`
  return `${Math.round(v)} م.ث`
}

function ratingFor(name, p95) {
  const meta = metricByName[name]
  if (!meta || p95 === null || p95 === undefined) {
    return { label: 'لا بيانات', cls: 'bg-gray-50 text-gray-600 ring-gray-600/20 dark:bg-gray-500/10 dark:text-gray-300 dark:ring-gray-400/20' }
  }
  if (p95 <= meta.good) return { label: 'جيد', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/20' }
  if (p95 <= meta.ni) return { label: 'يحتاج تحسين', cls: 'bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/20' }
  return { label: 'ضعيف', cls: 'bg-red-50 text-red-700 ring-red-600/20 dark:bg-red-500/10 dark:text-red-400 dark:ring-red-500/20' }
}

function RatingBadge({ name, p95 }) {
  const r = ratingFor(name, p95)
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold ring-1 ring-inset ${r.cls}`}>
      {r.label}
    </span>
  )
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

const thClass = 'px-5 py-3.5 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider whitespace-nowrap'
const tdClass = 'px-5 py-4 text-sm text-gray-800 dark:text-gray-200'

function SectionCard({ title, children }) {
  return (
    <section className="card overflow-hidden">
      <div className="px-5 py-4 border-b border-gray-100 dark:border-gray-700/50">
        <h2 className="text-sm font-bold text-gray-900 dark:text-white">{title}</h2>
      </div>
      {children}
    </section>
  )
}

export default function PerformancePage() {
  const [days, setDays] = useState(7)

  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ['telemetry-vitals', days],
    queryFn: () => telemetryApi.getVitals({ days }),
  })
  const payload = data?.data || {}
  const summary = payload.summary || []
  const byPage = payload.byPage || []
  const recent = payload.recent || []
  const totals = payload.totals || { total: 0, users: 0, pages: 0 }
  const summaryByName = Object.fromEntries(summary.map((r) => [r.metric_name, r]))

  return (
    <div className="space-y-5">
      {/* الترويسة */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <Gauge size={24} className="text-primary" aria-hidden="true" />
            أداء الواجهة
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            قياسات حقيقية من متصفحات المستخدمين — سرعة التحميل والاستجابة وثبات الصفحات
          </p>
          {totals.total > 0 && (
            <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">
              <span className="tnum">{totals.total}</span> قياس من{' '}
              <span className="tnum">{totals.users}</span> مستخدم على{' '}
              <span className="tnum">{totals.pages}</span> صفحة
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl border border-gray-200 dark:border-gray-600 overflow-hidden" role="group" aria-label="النطاق الزمني">
            {DAY_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                aria-pressed={days === opt.value}
                onClick={() => setDays(opt.value)}
                className={`px-3 py-2 text-xs font-bold transition-colors ${
                  days === opt.value
                    ? 'bg-primary text-white'
                    : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching}
            className="btn-outline inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold disabled:opacity-50"
            aria-label="تحديث القياسات"
          >
            <RefreshCw size={14} className={isFetching ? 'animate-spin' : ''} aria-hidden="true" />
            تحديث
          </button>
        </div>
      </div>

      {isLoading ? (
        <>
          <CardsSkeleton count={5} />
          <div className="card"><TableSkeleton rows={4} /></div>
        </>
      ) : isError ? (
        <div className="card p-8 text-center" role="alert">
          <p className="text-sm font-bold text-red-600 dark:text-red-400">تعذّر جلب قياسات الأداء</p>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">تحقق من الاتصال ثم حاول مرة أخرى</p>
          <button type="button" onClick={() => refetch()} className="btn-primary mt-4 px-4 py-2 rounded-xl text-sm font-bold">
            إعادة المحاولة
          </button>
        </div>
      ) : totals.total === 0 ? (
        <div className="card">
          <EmptyState
            icon={Gauge}
            title="لا توجد قياسات بعد"
            description="تُجمع القياسات تلقائياً عند تصفح المستخدمين المسجلين للصفحات، وستظهر هنا خلال النطاق الزمني المحدد."
          />
        </div>
      ) : (
        <>
          {/* بطاقات المقاييس */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-4">
            {METRICS.map((meta) => {
              const row = summaryByName[meta.name]
              const Icon = meta.icon
              return (
                <div key={meta.name} className="card card-lift p-4 sm:p-5 animate-fade-in-scale">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="p-2 rounded-xl bg-blue-50 dark:bg-blue-500/10 text-primary dark:text-blue-300" aria-hidden="true">
                        <Icon size={18} />
                      </span>
                      <div>
                        <p className="text-sm font-bold text-gray-900 dark:text-white" dir="ltr">{meta.label}</p>
                        <p className="text-[11px] text-gray-500 dark:text-gray-400">{meta.desc}</p>
                      </div>
                    </div>
                    <RatingBadge name={meta.name} p95={row?.p95} />
                  </div>
                  <p className="mt-3 text-2xl font-bold text-gray-900 dark:text-white tnum" dir="ltr">
                    {row ? formatValue(meta.name, row.p95) : '-'}
                  </p>
                  <p className="text-[11px] text-gray-400 dark:text-gray-500">القيمة عند 95٪ من القياسات (p95)</p>
                  <dl className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-700/50 grid grid-cols-3 gap-2 text-center">
                    <div>
                      <dt className="text-[10px] text-gray-400">العدد</dt>
                      <dd className="text-xs font-bold text-gray-800 dark:text-gray-200 tnum">{row ? row.count : '-'}</dd>
                    </div>
                    <div>
                      <dt className="text-[10px] text-gray-400">المتوسط</dt>
                      <dd className="text-xs font-bold text-gray-800 dark:text-gray-200 tnum">{row ? formatValue(meta.name, row.avg) : '-'}</dd>
                    </div>
                    <div>
                      <dt className="text-[10px] text-gray-400">الوسيط p50</dt>
                      <dd className="text-xs font-bold text-gray-800 dark:text-gray-200 tnum">{row ? formatValue(meta.name, row.p50) : '-'}</dd>
                    </div>
                  </dl>
                </div>
              )
            })}
          </div>

          {/* حسب الصفحة */}
          <SectionCard title="أبطأ الصفحات لكل مقياس">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px]">
                <thead className="bg-gray-50 dark:bg-gray-700/40">
                  <tr>
                    <th className={thClass}>الصفحة</th>
                    <th className={thClass}>المقياس</th>
                    <th className={thClass}>القياسات</th>
                    <th className={thClass}>المتوسط</th>
                    <th className={thClass}>p95</th>
                    <th className={thClass}>التقييم</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50 dark:divide-gray-700/30">
                  {byPage.map((r) => (
                    <tr key={`${r.page}-${r.metric_name}`} className="hover:bg-gray-50 dark:hover:bg-gray-700/20 transition-colors">
                      <td className={tdClass}><span dir="ltr" className="font-mono text-xs break-all">{r.page}</span></td>
                      <td className={tdClass}><span className="font-bold" dir="ltr">{r.metric_name}</span></td>
                      <td className={`${tdClass} tnum`}>{r.count}</td>
                      <td className={`${tdClass} tnum`}>{formatValue(r.metric_name, r.avg)}</td>
                      <td className={`${tdClass} tnum font-bold`}>{formatValue(r.metric_name, r.p95)}</td>
                      <td className={tdClass}><RatingBadge name={r.metric_name} p95={r.p95} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>

          {/* آخر القياسات */}
          <SectionCard title="آخر القياسات">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px]">
                <thead className="bg-gray-50 dark:bg-gray-700/40">
                  <tr>
                    <th className={thClass}>الوقت</th>
                    <th className={thClass}>المستخدم</th>
                    <th className={thClass}>الصفحة</th>
                    <th className={thClass}>المقياس</th>
                    <th className={thClass}>القيمة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50 dark:divide-gray-700/30">
                  {recent.map((r) => (
                    <tr key={r.id} className="hover:bg-gray-50 dark:hover:bg-gray-700/20 transition-colors">
                      <td className={`${tdClass} tnum whitespace-nowrap`}>{formatTime(r.created_at)}</td>
                      <td className={tdClass}>{r.username || '-'}</td>
                      <td className={tdClass}><span dir="ltr" className="font-mono text-xs break-all">{r.page}</span></td>
                      <td className={tdClass}><span className="font-bold" dir="ltr">{r.metric_name}</span></td>
                      <td className={`${tdClass} tnum font-bold`}>{formatValue(r.metric_name, r.value)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </SectionCard>
        </>
      )}
    </div>
  )
}
