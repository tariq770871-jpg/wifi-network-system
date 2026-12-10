import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { devicesApi } from '../../services/devices.service'
import { RefreshCw, AlertTriangle, ClipboardCheck, LogOut } from 'lucide-react'
import { TableSkeleton } from '../../components/ui/Skeleton'
import { toast } from '../../components/ui/Toast'

const statusLabel = (s) => {
  if (s === 'online') return 'متصل'
  if (s === 'offline') return 'غير متصل'
  return s || '—'
}

export default function ReviewPanel() {
  const qc = useQueryClient()
  const [search, setSearch] = useState('')

  const { data, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['devices-review', search],
    queryFn: () => devicesApi.listReview({ all: true, search: search || undefined }).then((r) => r.data),
  })

  const rows = Array.isArray(data?.data) ? data.data : []

  const moveOutMut = useMutation({
    mutationFn: (id) => devicesApi.setReview(id, false),
    onSuccess: () => {
      toast.success('تم إخراج الجهاز من المراجعة')
      qc.invalidateQueries({ queryKey: ['devices-review'] })
      qc.invalidateQueries({ queryKey: ['devices'] })
    },
    onError: (err) => toast.error(err?.response?.data?.error || 'فشل تحديث الحالة'),
  })

  const onMoveOut = (d) => {
    if (!window.confirm(`إخراج الجهاز "${d.name || d.ip_address || d.id}" من المراجعة؟`)) return
    moveOutMut.mutate(d.id)
  }

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-gray-900/60 border border-amber-200 dark:border-amber-500/20 rounded-2xl p-4">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h2 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <ClipboardCheck size={18} className="text-amber-500" />
              قيد المراجعة
            </h2>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
              أجهزة منقولة يدوياً للمراجعة (لم تُركب/لم تعمل بعد). تبقى هنا حتى لو اتصلت، ويمكنك نقلها يدوياً للشبكة/الراوتر الفعلي.
            </p>
          </div>
          <button
            type="button"
            onClick={() => refetch()}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-gray-200 dark:border-gray-700 text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800"
          >
            <RefreshCw size={14} className={isFetching ? 'animate-spin' : ''} />
            تحديث
          </button>
        </div>

        <div className="mt-4 flex items-center gap-3 flex-wrap">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث بالاسم / IP / MAC / العميل..."
            className="w-full sm:w-80 px-3 py-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-sm"
          />
          <span className="text-xs text-gray-500 dark:text-gray-400">العدد: {rows.length}</span>
        </div>
      </div>

      <div className="bg-white dark:bg-gray-900/60 border border-gray-200 dark:border-gray-700/60 rounded-2xl overflow-hidden">
        {isLoading ? (
          <div className="p-4"><TableSkeleton rows={6} cols={7} /></div>
        ) : rows.length === 0 ? (
          <div className="p-10 text-center text-gray-500 dark:text-gray-400">
            <AlertTriangle size={28} className="mx-auto mb-2 opacity-50" />
            لا توجد أجهزة في المراجعة
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1000px] text-xs text-right">
              <thead className="bg-gray-50 dark:bg-gray-800/60 text-gray-600 dark:text-gray-300">
                <tr>
                  <th className="px-3 py-3 font-semibold">#</th>
                  <th className="px-3 py-3 font-semibold">الاسم</th>
                  <th className="px-3 py-3 font-semibold">IP</th>
                  <th className="px-3 py-3 font-semibold">الحالة</th>
                  <th className="px-3 py-3 font-semibold">اكتُشف من (راوتر)</th>
                  <th className="px-3 py-3 font-semibold">آخر ظهور</th>
                  <th className="px-3 py-3 font-semibold">الشبكة/المسار</th>
                  <th className="px-3 py-3 font-semibold">إجراء</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((d) => (
                  <tr key={d.id} className="border-t border-gray-100 dark:border-gray-800/80 hover:bg-gray-50/70 dark:hover:bg-gray-800/30">
                    <td className="px-3 py-2 text-gray-500">{d.id}</td>
                    <td className="px-3 py-2 font-medium text-gray-900 dark:text-white">{d.name || '—'}</td>
                    <td className="px-3 py-2 font-mono text-gray-700 dark:text-gray-300">{d.ip_address || '—'}</td>
                    <td className="px-3 py-2">
                      <span className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-bold ${d.status === 'online' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300'}`}>
                        {statusLabel(d.status)}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-gray-700 dark:text-gray-300">{d.discovered_from || d.source_router || '—'}</td>
                    <td className="px-3 py-2 text-gray-600 dark:text-gray-400">{d.last_seen ? new Date(d.last_seen).toLocaleString('ar-EG') : '—'}</td>
                    <td className="px-3 py-2 text-gray-600 dark:text-gray-400">{d.site_name || d.route_name || '—'}</td>
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        onClick={() => onMoveOut(d)}
                        disabled={moveOutMut.isPending}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 text-amber-700 hover:bg-amber-100 dark:bg-amber-500/10 dark:text-amber-300 dark:hover:bg-amber-500/20 disabled:opacity-50"
                      >
                        <LogOut size={13} />
                        إخراج من المراجعة
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
