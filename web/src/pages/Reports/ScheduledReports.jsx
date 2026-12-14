import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { reportsApi } from '../../services/reports.service'
import { sitesApi } from '../../services/sites.service'
import StatusBadge from '../../components/StatusBadge'
import { ListSkeleton } from '../../components/Skeleton'
import EmptyState from '../../components/EmptyState'
import { CalendarClock, Play, Download, Trash2, Clock3 } from 'lucide-react'
import toast from 'react-hot-toast'
import { SECTION_OPTIONS } from './reportFormat'
import { formatDateTime } from '../../utils/formatDate'

const INTERVAL_OPTIONS = [
  { value: 1, label: 'كل ساعة' },
  { value: 24, label: 'يومياً' },
  { value: 168, label: 'أسبوعياً' },
]

const intervalLabel = (hours) =>
  INTERVAL_OPTIONS.find((o) => o.value === Number(hours))?.label || `كل ${hours} ساعة`

const formatDate = (value) =>
  value ? formatDateTime(value) : '—'

export default function ScheduledReports() {
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [sections, setSections] = useState(['devices', 'tickets'])
  const [intervalHours, setIntervalHours] = useState(24)
  const [siteId, setSiteId] = useState('')

  const { data, isLoading } = useQuery({
    queryKey: ['scheduled-reports'],
    queryFn: () => reportsApi.listScheduled(),
  })
  const reports = data?.data || []

  const { data: sitesRaw } = useQuery({
    queryKey: ['sites', 'scheduled-reports'],
    queryFn: () => sitesApi.getAll({ limit: 500 }),
  })
  const siteOptions = sitesRaw?.data?.items || sitesRaw?.data || []

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['scheduled-reports'] })

  const createMut = useMutation({
    mutationFn: () => reportsApi.createScheduled({
      name: name.trim(),
      sections,
      interval_hours: Number(intervalHours),
      site_id: siteId ? Number(siteId) : null,
      enabled: true,
    }),
    onSuccess: () => {
      toast.success('تم إنشاء التقرير المجدول')
      setName('')
      invalidate()
    },
    onError: (err) => toast.error(err?.response?.data?.error || 'فشل إنشاء التقرير المجدول'),
  })

  const runMut = useMutation({
    mutationFn: (id) => reportsApi.runScheduled(id),
    onSuccess: (res) => {
      if (res?.data?.ok) toast.success('تم توليد التقرير بنجاح')
      else toast.error(res?.data?.error || 'فشل تشغيل التقرير')
      invalidate()
    },
    onError: (err) => toast.error(err?.response?.data?.error || 'فشل تشغيل التقرير'),
  })

  const toggleMut = useMutation({
    mutationFn: (report) => reportsApi.updateScheduled(report.id, { enabled: !report.enabled }),
    onSuccess: invalidate,
    onError: (err) => toast.error(err?.response?.data?.error || 'فشل تحديث التقرير'),
  })

  const deleteMut = useMutation({
    mutationFn: (id) => reportsApi.deleteScheduled(id),
    onSuccess: () => {
      toast.success('تم حذف التقرير المجدول')
      invalidate()
    },
    onError: (err) => toast.error(err?.response?.data?.error || 'فشل حذف التقرير'),
  })

  const toggleSection = (key) =>
    setSections((prev) => (prev.includes(key) ? prev.filter((s) => s !== key) : [...prev, key]))

  const submitCreate = (e) => {
    e.preventDefault()
    if (!name.trim()) return toast.error('اسم التقرير مطلوب')
    if (!sections.length) return toast.error('اختر قسماً واحداً على الأقل')
    createMut.mutate()
  }

  const downloadResult = async (report) => {
    try {
      const res = await reportsApi.getScheduledResult(report.id)
      const blob = new Blob([JSON.stringify(res.data.result, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${report.name || 'scheduled-report'}.json`
      a.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      toast.error(err?.response?.data?.error || 'لا توجد نتيجة للتنزيل بعد')
    }
  }

  const inputCls = 'w-full px-3 py-2 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-primary focus:border-transparent'

  return (
    <div className="card p-5 animate-fade-in">
      <div className="flex items-center gap-3 mb-1">
        <div className="gradient-blue p-2 rounded-lg text-white">
          <CalendarClock size={18} />
        </div>
        <h2 className="text-base font-bold text-gray-900 dark:text-white">تقارير مجدولة</h2>
      </div>
      <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">
        تُولَّد تلقائياً على الخادم حسب الجدول (حتى والصفحة مغلقة)، وتُحفظ آخر نتيجة للتنزيل مع إشعار للإدارة عند الاكتمال.
      </p>

      <form onSubmit={submitCreate} className="rounded-xl border border-gray-200 dark:border-gray-700 p-4 mb-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="text-xs">
            <span className="block mb-1 text-gray-600 dark:text-gray-300 font-semibold">اسم التقرير</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="مثال: تقرير الأجهزة اليومي"
              className={inputCls}
            />
          </label>
          <label className="text-xs">
            <span className="block mb-1 text-gray-600 dark:text-gray-300 font-semibold">دورية التكرار</span>
            <select value={intervalHours} onChange={(e) => setIntervalHours(Number(e.target.value))} className={inputCls}>
              {INTERVAL_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
          <label className="text-xs">
            <span className="block mb-1 text-gray-600 dark:text-gray-300 font-semibold">الشبكة (اختياري)</span>
            <select value={siteId} onChange={(e) => setSiteId(e.target.value)} className={inputCls}>
              <option value="">كل الشبكات</option>
              {siteOptions.map((s) => <option key={s.id} value={String(s.id)}>{s.name || `شبكة ${s.id}`}</option>)}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1.5">
          {SECTION_OPTIONS.map((s) => (
            <label key={s.key} className="flex items-center gap-1.5 text-xs text-gray-600 dark:text-gray-300 cursor-pointer">
              <input
                type="checkbox"
                checked={sections.includes(s.key)}
                onChange={() => toggleSection(s.key)}
                className="accent-blue-600 w-3.5 h-3.5"
              />
              {s.label}
            </label>
          ))}
        </div>
        <button
          type="submit"
          disabled={createMut.isPending}
          className="btn btn-primary px-4 py-2 rounded-xl text-sm font-bold disabled:opacity-50 transition-colors"
        >
          {createMut.isPending ? 'جارٍ الإنشاء...' : 'إنشاء جدول'}
        </button>
      </form>

      {isLoading ? (
        <ListSkeleton rows={3} />
      ) : reports.length === 0 ? (
        <EmptyState icon={CalendarClock} title="لا توجد تقارير مجدولة بعد" description="أنشئ أول تقرير من الأعلى" />
      ) : (
        <div className="space-y-2">
          {reports.map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-3 flex-wrap rounded-xl border border-gray-100 dark:border-gray-700/60 px-4 py-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-sm text-gray-900 dark:text-white">{r.name}</span>
                  {r.last_status === 'success' && <StatusBadge tone="success">نجح آخر تشغيل</StatusBadge>}
                  {r.last_status === 'failed' && (
                    <span title={r.last_error || ''}><StatusBadge tone="danger">فشل آخر تشغيل</StatusBadge></span>
                  )}
                  {!r.last_status && <StatusBadge tone="neutral">لم يُشغّل بعد</StatusBadge>}
                  {!r.enabled && <StatusBadge tone="neutral">موقوف</StatusBadge>}
                </div>
                <p className="text-[11px] text-gray-400 dark:text-gray-500 mt-0.5">
                  {(r.sections || []).map((s) => SECTION_OPTIONS.find((o) => o.key === s)?.label || s).join(' · ')}
                  {' — '}{intervalLabel(r.interval_hours)}
                </p>
                <p className="text-[11px] text-gray-400 dark:text-gray-500 tnum">
                  <Clock3 size={11} className="inline mb-0.5" /> آخر تشغيل: {formatDate(r.last_run_at)}
                  {' • '}التالي: {r.enabled ? formatDate(r.next_run_at) : '—'}
                </p>
                {r.last_status === 'failed' && r.last_error && (
                  <p className="text-[11px] text-red-500 dark:text-red-400 mt-0.5 truncate max-w-md">{r.last_error}</p>
                )}
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => runMut.mutate(r.id)}
                  disabled={runMut.isPending}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 dark:bg-blue-500/10 dark:text-blue-300 dark:hover:bg-blue-500/20 text-xs font-bold disabled:opacity-50"
                >
                  <Play size={13} />
                  تشغيل الآن
                </button>
                {r.has_result && (
                  <button
                    type="button"
                    onClick={() => downloadResult(r)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 text-xs font-bold"
                  >
                    <Download size={13} />
                    تنزيل النتيجة
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => toggleMut.mutate(r)}
                  disabled={toggleMut.isPending}
                  className="px-2.5 py-1.5 rounded-lg border border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 text-xs font-bold disabled:opacity-50"
                >
                  {r.enabled ? 'إيقاف' : 'تفعيل'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm(`حذف التقرير المجدول "${r.name}" نهائياً؟`)) deleteMut.mutate(r.id)
                  }}
                  disabled={deleteMut.isPending}
                  aria-label="حذف التقرير"
                  className="p-1.5 rounded-lg text-gray-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10 transition-colors disabled:opacity-50"
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
