import { Fragment, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { devicesApi } from '../../services/devices.service'
import { sitesApi } from '../../services/sites.service'
import { networkRoutesApi } from '../../services/network-routes.service'
import { RefreshCw, AlertTriangle, ClipboardCheck, LogOut, Link2, X, Trash2 } from 'lucide-react'
import { TableSkeleton } from '../../components/Skeleton'
import EmptyState from '../../components/EmptyState'
import toast from 'react-hot-toast'
import { formatDateTime } from '../../utils/formatDate'

const statusLabel = (s) => {
  if (s === 'online') return 'متصل'
  if (s === 'offline') return 'غير متصل'
  return s || '—'
}

export default function ReviewPanel({ canDelete = false }) {
  const qc = useQueryClient()
  const [search, setSearch] = useState('')
  const [assigningId, setAssigningId] = useState(null)
  const [assignSiteId, setAssignSiteId] = useState('')
  const [assignRouteId, setAssignRouteId] = useState('')

  const { data, isLoading, isFetching, isError, error, refetch } = useQuery({
    queryKey: ['devices-review', search],
    queryFn: () => devicesApi.listReview({ all: true, search: search || undefined }),
  })

  const rows = data?.data?.items || []

  const moveOutMut = useMutation({
    mutationFn: (id) => devicesApi.setReview(id, false),
    onSuccess: () => {
      toast.success('تم إخراج الجهاز من المراجعة')
      qc.invalidateQueries({ queryKey: ['devices-review'] })
      qc.invalidateQueries({ queryKey: ['devices'] })
      qc.invalidateQueries({ queryKey: ['technician-workload'] })
    },
    onError: (err) => toast.error(err?.response?.data?.error || 'فشل تحديث الحالة'),
  })

  const onMoveOut = (d) => {
    if (!window.confirm(`إخراج الجهاز "${d.name || d.ip_address || d.id}" من المراجعة؟`)) return
    moveOutMut.mutate(d.id)
  }

  // FEATURE: حذف الجهاز من المراجعة مباشرة (نقل لسلة المهملات — قابل للاسترجاع) — للمدير فقط خلفياً
  const deleteMut = useMutation({
    mutationFn: (id) => devicesApi.delete(id),
    onSuccess: () => {
      toast.success('تم حذف الجهاز (نُقل إلى سلة المهملات)')
      qc.invalidateQueries({ queryKey: ['devices-review'] })
      qc.invalidateQueries({ queryKey: ['devices'] })
      qc.invalidateQueries({ queryKey: ['dashboard'] })
      qc.invalidateQueries({ queryKey: ['technician-workload'] })
    },
    onError: (err) => toast.error(err?.response?.data?.error || err?.message || 'فشل حذف الجهاز'),
  })

  const onDelete = (d) => {
    if (!window.confirm(`حذف الجهاز "${d.name || d.ip_address || d.id}"؟ سيتم نقله إلى سلة المهملات ويمكن استرجاعه لاحقاً من تبويب سلة المهملات.`)) return
    deleteMut.mutate(d.id)
  }

  // FEATURE: إسناد سريع (شبكة/مسار) + خروج من المراجعة في خطوة واحدة
  const { data: sitesData } = useQuery({
    queryKey: ['sites', 'review-assign'],
    queryFn: () => sitesApi.getAll({ limit: 500 }),
    enabled: !!assigningId,
  })
  const siteOptions = sitesData?.data?.items || sitesData?.data || []
  const { data: routesData } = useQuery({
    queryKey: ['network-routes', 'review-assign', assignSiteId],
    queryFn: () => networkRoutesApi.getAll(assignSiteId ? { site_id: assignSiteId } : {}).then((r) => r.data),
    enabled: !!assigningId,
  })
  const routeOptions = Array.isArray(routesData) ? routesData : (routesData?.data || [])

  const assignMut = useMutation({
    mutationFn: ({ id, payload }) => devicesApi.assignReview(id, payload),
    onSuccess: () => {
      toast.success('تم إسناد الجهاز وإخراجه من المراجعة')
      setAssigningId(null)
      qc.invalidateQueries({ queryKey: ['devices-review'] })
      qc.invalidateQueries({ queryKey: ['devices'] })
      qc.invalidateQueries({ queryKey: ['dashboard'] })
      qc.invalidateQueries({ queryKey: ['technician-workload'] })
    },
    onError: (err) => toast.error(err?.response?.data?.error || 'فشل الإسناد'),
  })

  const openAssign = (d) => {
    setAssigningId(d.id)
    setAssignSiteId(d.site_id ? String(d.site_id) : '')
    setAssignRouteId(d.route_id ? String(d.route_id) : '')
  }

  const submitAssign = (d) => {
    assignMut.mutate({
      id: d.id,
      payload: {
        site_id: assignSiteId ? Number(assignSiteId) : null,
        route_id: assignRouteId ? Number(assignRouteId) : null,
      },
    })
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
          <div className="p-4"><TableSkeleton rows={6} /></div>
        ) : isError ? (
          <div className="p-10 text-center text-red-600 dark:text-red-400" role="alert">
            <AlertTriangle size={28} className="mx-auto mb-2 opacity-70" />
            <p className="text-sm font-bold">تعذّر جلب أجهزة المراجعة</p>
            <p className="text-xs mt-1">{error?.response?.data?.error || error?.message || 'خطأ غير معروف'}</p>
            <button type="button" onClick={() => refetch()} className="mt-3 px-4 py-2 rounded-lg bg-red-600 text-white text-xs font-bold hover:bg-red-700">إعادة المحاولة</button>
          </div>
        ) : rows.length === 0 ? (
          <EmptyState
            icon={ClipboardCheck}
            title="لا توجد أجهزة في المراجعة"
            description="كل الأجهزة المكتشفة تمت مراجعتها"
          />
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
                  <Fragment key={d.id}>
                  <tr className="border-t border-gray-100 dark:border-gray-800/80 hover:bg-gray-50/70 dark:hover:bg-gray-800/30">
                    <td className="px-3 py-2 text-gray-500">{d.id}</td>
                    <td className="px-3 py-2 font-medium text-gray-900 dark:text-white">{d.name || '—'}</td>
                    <td className="px-3 py-2 font-mono text-gray-700 dark:text-gray-300">{d.ip_address || '—'}</td>
                    <td className="px-3 py-2">
                      <span className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-bold ${d.status === 'online' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' : 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300'}`}>
                        {statusLabel(d.status)}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-gray-700 dark:text-gray-300">{d.discovered_from || d.source_router || '—'}</td>
                    <td className="px-3 py-2 text-gray-600 dark:text-gray-400">{d.last_seen ? formatDateTime(d.last_seen) : '—'}</td>
                    <td className="px-3 py-2 text-gray-600 dark:text-gray-400">{d.site_name || d.route_name || '—'}</td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => onMoveOut(d)}
                          disabled={moveOutMut.isPending}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-50 text-amber-700 hover:bg-amber-100 dark:bg-amber-500/10 dark:text-amber-300 dark:hover:bg-amber-500/20 disabled:opacity-50"
                        >
                          <LogOut size={13} />
                          إخراج من المراجعة
                        </button>
                        <button
                          type="button"
                          onClick={() => openAssign(d)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 text-blue-700 hover:bg-blue-100 dark:bg-blue-500/10 dark:text-blue-300 dark:hover:bg-blue-500/20"
                        >
                          <Link2 size={13} />
                          إسناد وإخراج
                        </button>
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => onDelete(d)}
                            disabled={deleteMut.isPending}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-50 text-red-700 hover:bg-red-100 dark:bg-red-500/10 dark:text-red-300 dark:hover:bg-red-500/20 disabled:opacity-50"
                          >
                            <Trash2 size={13} />
                            حذف
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                  {assigningId === d.id && (
                    <tr className="border-t border-gray-100 dark:border-gray-800/80 bg-blue-50/40 dark:bg-blue-500/5">
                      <td colSpan={8} className="px-3 py-3">
                        <div className="flex items-end gap-2 flex-wrap">
                          <label className="text-[11px] font-semibold text-gray-600 dark:text-gray-300">
                            الشبكة
                            <select
                              value={assignSiteId}
                              onChange={(e) => { setAssignSiteId(e.target.value); setAssignRouteId('') }}
                              className="mt-1 block w-48 px-2.5 py-2 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-xs"
                            >
                              <option value="">بدون شبكة</option>
                              {siteOptions.map((s) => <option key={s.id} value={String(s.id)}>{s.name || `شبكة ${s.id}`}</option>)}
                            </select>
                          </label>
                          <label className="text-[11px] font-semibold text-gray-600 dark:text-gray-300">
                            المسار
                            <select
                              value={assignRouteId}
                              onChange={(e) => setAssignRouteId(e.target.value)}
                              className="mt-1 block w-52 px-2.5 py-2 rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-xs"
                            >
                              <option value="">بدون مسار</option>
                              {routeOptions.map((r) => <option key={r.id} value={String(r.id)}>{r.name}{r.site_name ? ` — ${r.site_name}` : ''}</option>)}
                            </select>
                          </label>
                          <button
                            type="button"
                            onClick={() => submitAssign(d)}
                            disabled={assignMut.isPending}
                            className="px-3 py-2 rounded-lg bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 disabled:opacity-50"
                          >
                            {assignMut.isPending ? 'جارٍ الإسناد...' : 'تأكيد الإسناد والإخراج'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setAssigningId(null)}
                            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 text-xs hover:bg-gray-50 dark:hover:bg-gray-700"
                          >
                            <X size={13} />
                            إلغاء
                          </button>
                        </div>
                      </td>
                    </tr>
                  )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
