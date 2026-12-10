import { createPortal } from 'react-dom'

export default function BulkModals({ bulkOpen, setBulkOpen, bulkRouteId, setBulkRouteId, allRoutes, bulkMutation, bulkSiteOpen, setBulkSiteOpen, bulkSiteId, setBulkSiteId, sites, bulkSiteMutation, selectedIds }) {
  return (
    <>
{bulkOpen && createPortal(
        <div className="fixed inset-0 z-[1100] flex items-center justify-center p-3 bg-black/60 backdrop-blur-xs" role="dialog" aria-modal="true" aria-label="نقل الأجهزة إلى مسار">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-gray-800 border border-gray-100 dark:border-gray-700 shadow-2xl p-5 animate-fade-in-scale">
            <h3 className="font-bold text-gray-900 dark:text-white mb-1">نقل {selectedIds.length} جهاز إلى مسار</h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">اختر المسار الوجهة. اترك "بدون مسار" لفك الربط. سيتم ضبط الشبكة تلقائياً حسب المسار.</p>
            <select value={bulkRouteId} onChange={(e) => setBulkRouteId(e.target.value)} className="w-full px-3 py-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-primary/40">
              <option value="">بدون مسار / فك الربط</option>
              {allRoutes.map((r) => <option key={r.id} value={String(r.id)}>{r.name}{r.site_name ? ` — ${r.site_name}` : ''}</option>)}
            </select>
            <div className="flex gap-2 mt-5">
              <button type="button" onClick={() => bulkMutation.mutate()} disabled={bulkMutation.isPending}
                className="flex-1 py-2.5 rounded-xl text-sm font-bold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-60 transition-colors">
                {bulkMutation.isPending ? 'جارٍ النقل...' : 'تأكيد النقل'}
              </button>
              <button type="button" onClick={() => setBulkOpen(false)} className="px-4 py-2.5 rounded-xl text-sm font-bold border border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
                إلغاء
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* نقل جماعي إلى شبكة */}
      {bulkSiteOpen && createPortal(
        <div className="fixed inset-0 z-[1100] flex items-center justify-center p-3 bg-black/60 backdrop-blur-xs" role="dialog" aria-modal="true" aria-label="نقل الأجهزة إلى شبكة">
          <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-gray-800 border border-gray-100 dark:border-gray-700 shadow-2xl p-5 animate-fade-in-scale">
            <h3 className="font-bold text-gray-900 dark:text-white mb-1">نقل {selectedIds.length} جهاز إلى شبكة</h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">اختر الشبكة الوجهة. إذا كان مسار الجهاز لا يتبع نفس الشبكة سيتم فك ربط المسار تلقائياً لتجنب التعارض.</p>
            <select value={bulkSiteId} onChange={(e) => setBulkSiteId(e.target.value)} className="w-full px-3 py-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-primary/40">
              <option value="">بدون شبكة / فك الربط</option>
              {sites.map((st) => <option key={st.id} value={String(st.id)}>{st.name}</option>)}
            </select>
            <div className="flex gap-2 mt-5">
              <button type="button" onClick={() => bulkSiteMutation.mutate()} disabled={bulkSiteMutation.isPending}
                className="flex-1 py-2.5 rounded-xl text-sm font-bold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-60 transition-colors">
                {bulkSiteMutation.isPending ? 'جارٍ النقل...' : 'تأكيد النقل'}
              </button>
              <button type="button" onClick={() => setBulkSiteOpen(false)} className="px-4 py-2.5 rounded-xl text-sm font-bold border border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
                إلغاء
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Details drawer — portal إلى body: fixed يبقى مرتبطاً بالشاشة لا بعنصر الصفحة الممرَّر */}
    </>
  )
}
