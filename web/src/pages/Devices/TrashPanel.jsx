import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { devicesApi } from '../../services/devices.service'
import { RotateCcw, Trash2, RefreshCw, AlertTriangle } from 'lucide-react'
import { TableSkeleton } from '../../components/Skeleton'
import EmptyState from '../../components/EmptyState'
import toast from 'react-hot-toast'
import { formatDateTime } from '../../utils/formatDate'

export default function TrashPanel() {
  const qc = useQueryClient()
  const [search, setSearch] = useState('')

  const { data, isLoading, isFetching, isError, error, refetch } = useQuery({
    queryKey: ['devices-trash', search],
    queryFn: () => devicesApi.listTrash({ all: true, search: search || undefined }),
  })

  const rows = data?.data?.items || []

  const restoreMut = useMutation({
    mutationFn: (id) => devicesApi.restore(id),
    onSuccess: () => {
      toast.success('تم استرجاع الجهاز')
      qc.invalidateQueries({ queryKey: ['devices-trash'] })
      qc.invalidateQueries({ queryKey: ['devices'] })
    },
    onError: (err) => toast.error(err?.response?.data?.error || 'فشل الاسترجاع'),
  })

  const permanentMut = useMutation({
    mutationFn: (id) => devicesApi.permanentDelete(id),
    onSuccess: () => {
      toast.success('تم حذف الجهاز نهائياً')
      qc.invalidateQueries({ queryKey: ['devices-trash'] })
      qc.invalidateQueries({ queryKey: ['devices'] })
    },
    onError: (err) => toast.error(err?.response?.data?.error || 'فشل الحذف النهائي'),
  })

  const onRestore = (d) => {
    if (!window.confirm(`استرجاع الجهاز "${d.name || d.ip_address || d.id}" من سلة المهملات؟`)) return
    restoreMut.mutate(d.id)
  }

  const onPermanentDelete = (d) => {
    if (!window.confirm(`حذف نهائي للجهاز "${d.name || d.ip_address || d.id}"؟\nلا يمكن التراجع عن هذا الإجراء.`)) return
    permanentMut.mutate(d.id)
  }

  return (
    <div className="space-y-4">
      <div className="bg-white dark:bg-gray-900/60 border border-red-200 dark:border-red-500/20 rounded-2xl p-4">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <h2 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
              <Trash2 size={18} className="text-red-500" />
              سلة مهملات الأجهزة
            </h2>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
              الأجهزة المحذوفة تُخفى من القوائم ويمكن استرجاعها أو حذفها نهائياً (للأدمن فقط).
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
          <div className="p-4"><TableSkeleton rows={6} /></div>
        ) : isError ? (
          <div className="p-10 text-center text-red-600 dark:text-red-400" role="alert">
            <AlertTriangle size={28} className="mx-auto mb-2 opacity-70" />
            <p className="text-sm font-bold">تعذّر جلب سلة المهملات</p>
            <p className="text-xs mt-1">{error?.response?.data?.error || error?.message || 'خطأ غير معروف'}</p>
            <button type="button" onClick={() => refetch()} className="mt-3 px-4 py-2 rounded-lg bg-red-600 text-white text-xs font-bold hover:bg-red-700">إعادة المحاولة</button>
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            icon={Trash2}
            title="لا توجد أجهزة في سلة المهملات"
            description="الأجهزة المحذوفة تظهر هنا ويمكن استعادتها"
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-xs text-right">
              <thead className="bg-gray-50 dark:bg-gray-800/60 text-gray-600 dark:text-gray-300">
                <tr>
                  <th className="px-3 py-3 font-semibold">#</th>
                  <th className="px-3 py-3 font-semibold">الاسم</th>
                  <th className="px-3 py-3 font-semibold">IP</th>
                  <th className="px-3 py-3 font-semibold">العميل</th>
                  <th className="px-3 py-3 font-semibold">الهاتف</th>
                  <th className="px-3 py-3 font-semibold">تاريخ الحذف</th>
                  <th className="px-3 py-3 font-semibold">إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((d) => (
                  <tr key={d.id} className="border-t border-gray-100 dark:border-gray-800/80 hover:bg-gray-50/70 dark:hover:bg-gray-800/30">
                    <td className="px-3 py-2 text-gray-500">{d.id}</td>
                    <td className="px-3 py-2 font-medium text-gray-900 dark:text-white">{d.name || '—'}</td>
                    <td className="px-3 py-2 font-mono text-gray-700 dark:text-gray-300">{d.ip_address || '—'}</td>
                    <td className="px-3 py-2 text-gray-700 dark:text-gray-300">{d.customer_name || '—'}</td>
                    <td className="px-3 py-2 text-gray-700 dark:text-gray-300">{d.customer_phone || '—'}</td>
                    <td className="px-3 py-2 text-gray-600 dark:text-gray-400">{d.deleted_at ? formatDateTime(d.deleted_at) : '—'}</td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onRestore(d)}
                          disabled={restoreMut.isPending || permanentMut.isPending}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-500/10 dark:text-emerald-300 dark:hover:bg-emerald-500/20 disabled:opacity-50"
                        >
                          <RotateCcw size={13} />
                          استرجاع
                        </button>
                        <button
                          type="button"
                          onClick={() => onPermanentDelete(d)}
                          disabled={restoreMut.isPending || permanentMut.isPending}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-50 text-red-700 hover:bg-red-100 dark:bg-red-500/10 dark:text-red-300 dark:hover:bg-red-500/20 disabled:opacity-50"
                        >
                          <Trash2 size={13} />
                          حذف نهائي
                        </button>
                      </div>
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
