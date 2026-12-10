import { ChevronDown } from 'lucide-react'
import toast from 'react-hot-toast'

export default function BulkActions({ devices, selectedIds, someSelected, selectMenuOpen, setSelectMenuOpen, bulkMenuOpen, setBulkMenuOpen, setPdfMenuOpen, selectAllCurrent, invertSelection, clearSelection, isAdmin, setBulkRouteId, setBulkOpen, setBulkSiteId, setBulkSiteOpen, bulkSetHomeMutation, bulkSetExternalMutation, bulkMergeMutation, bulkAssignBranchMutation, bulkSetReviewMutation, bulkDeleteMutation, branchFilter, setConfirmDialog, exportDevicesPdf }) {
  return (
<div className="card p-3 flex flex-wrap items-center gap-2 sticky top-2 z-20 shadow-sm">
        <div className="relative" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => { setSelectMenuOpen((v) => !v); setBulkMenuOpen(false); setPdfMenuOpen(false); }}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
            aria-haspopup="menu"
            aria-expanded={selectMenuOpen}
            title="خيارات التحديد"
          >
            تحديد
            <span className="px-1.5 py-0.5 rounded-md bg-gray-100 dark:bg-gray-700 text-[10px] font-extrabold">{selectedIds.length}</span>
            <ChevronDown size={14} className={`transition-transform ${selectMenuOpen ? 'rotate-180' : ''}`} />
          </button>
          {selectMenuOpen && (
            <div className="absolute right-0 mt-2 w-64 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-lg z-30 p-1.5" role="menu">
              <button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 disabled:opacity-50"
                disabled={devices.length === 0}
                onClick={() => { selectAllCurrent(); setSelectMenuOpen(false); }}>
                تحديد الكل (النتائج الحالية)
              </button>
              <button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 disabled:opacity-50"
                disabled={devices.length === 0}
                onClick={() => { invertSelection(); setSelectMenuOpen(false); }}>
                عكس التحديد
              </button>
              <button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 disabled:opacity-50"
                disabled={selectedIds.length === 0}
                onClick={() => { clearSelection(); setSelectMenuOpen(false); }}>
                إلغاء تحديد الكل
              </button>
              <div className="my-1 border-t border-gray-100 dark:border-gray-700" />
              <p className="px-3 py-1.5 text-[11px] text-gray-400 dark:text-gray-500">يمكنك تحديد الأجهزة فردياً من مربعات الاختيار.</p>
            </div>
          )}
        </div>

        <span className="text-xs text-gray-500 dark:text-gray-400">المحدد: <b className="text-gray-800 dark:text-gray-100">{selectedIds.length}</b> / {devices.length}</span>
        {someSelected && <span className="text-[11px] px-2 py-1 rounded-lg bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300 border border-amber-100 dark:border-amber-500/20">تحديد جزئي</span>}

        <div className="flex-1" />

        {isAdmin && (
          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => { setBulkMenuOpen((v) => !v); setSelectMenuOpen(false); setPdfMenuOpen(false); }}
              disabled={selectedIds.length === 0}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100/70 dark:hover:bg-emerald-500/20 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
              aria-haspopup="menu"
              aria-expanded={bulkMenuOpen}
              title="إجراءات جماعية على الأجهزة المحددة"
            >
              إجراءات جماعية
              <ChevronDown size={14} className={`transition-transform ${bulkMenuOpen ? 'rotate-180' : ''}`} />
            </button>
            {bulkMenuOpen && (
              <div className="absolute left-0 mt-2 w-72 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-lg z-30 p-1.5" role="menu">
                <button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200"
                  onClick={() => { setBulkRouteId(''); setBulkOpen(true); setBulkMenuOpen(false); }}>
                  نقل إلى مسار...
                </button>
                <button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200"
                  onClick={() => { setBulkSiteId(''); setBulkSiteOpen(true); setBulkMenuOpen(false); }}>
                  نقل إلى شبكة...
                </button>
                <div className="my-1 border-t border-gray-100 dark:border-gray-700" />
                <button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200"
                  onClick={() => { setBulkMenuOpen(false); bulkSetHomeMutation.mutate(); }}>
                  تعيين منزلي (مستثنى من الصيانة)...
                </button>
                <button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200"
                  onClick={() => { setBulkMenuOpen(false); bulkSetExternalMutation.mutate(); }}>
                  تعيين خارجي...
                </button>
                <div className="my-1 border-t border-gray-100 dark:border-gray-700" />
                <button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200"
                  onClick={() => {
                    setBulkMenuOpen(false);
                    if (selectedIds.length !== 2) { toast.error('حدد جهازين فقط للدمج (الأول = المصدر، الثاني = الهدف)'); return; }
                    setConfirmDialog({
                      title: 'دمج الجهازين المحددين؟',
                      message: 'سيتم دمج الجهاز الأول (المصدر) داخل الجهاز الثاني (الهدف) ثم حذف المصدر.',
                      details: ['حدد جهازين فقط: الأول = المصدر، الثاني = الهدف.', 'سيتم نقل بيانات المصدر الناقصة إلى الهدف ثم حذف المصدر.', 'لا يمكن التراجع بعد التنفيذ.'],
                      confirmLabel: 'نعم، ادمج',
                      tone: 'danger',
                      run: () => bulkMergeMutation.mutate(),
                    });
                  }}>
                  دمج جهازين...
                </button>
                                <button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200"
                  onClick={() => { if(!branchFilter || branchFilter==='none'){ toast.error('اختر فرعاً من فلتر الفروع أولاً'); return; } bulkAssignBranchMutation.mutate(branchFilter); }}>
                  نقل للفرع المحدد (حسب الفلتر)
                </button>
                <button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200"
                  onClick={() => { bulkAssignBranchMutation.mutate(null); }}>
                  إزالة الفرع من المحدد
                </button>
                <div className="my-1 border-t border-gray-100 dark:border-gray-700" />
                <button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200"
                  onClick={() => { bulkSetReviewMutation.mutate(true); }}>
                  نقل للمراجعة
                </button>
                <button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200"
                  onClick={() => { bulkSetReviewMutation.mutate(false); }}>
                  إخراج من المراجعة
                </button>
                <div className="my-1 border-t border-gray-100 dark:border-gray-700" />
<button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-red-50 dark:hover:bg-red-900/20 text-red-600 dark:text-red-400"
                  onClick={() => { setBulkMenuOpen(false); setConfirmDialog({ title: 'حذف الأجهزة المحددة؟', message: `سيتم حذف ${selectedIds.length} جهازاً نهائياً من القائمة والخريطة والداشبورد.`, details: ['لا يمكن التراجع عن الحذف بعد تنفيذه.', 'تبقى سجلات الاكتشاف السابقة محفوظة في قاعدة البيانات.'], confirmLabel: 'نعم، احذف', tone: 'danger', run: () => bulkDeleteMutation.mutate() }); }}>
                  حذف جماعي...
                </button>
                <button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200"
                  onClick={() => { exportDevicesPdf('selected'); setBulkMenuOpen(false); }}>
                  تصدير المحدد PDF
                </button>
              </div>
            )}
          </div>
        )}

        {selectedIds.length > 0 && (
          <button type="button" onClick={clearSelection} className="px-3 py-2 rounded-xl text-xs font-bold text-gray-500 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
            مسح التحديد
          </button>
        )}
      </div>
  )
}
