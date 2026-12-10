import { Search, Home, MapPin, LayoutGrid, List, GitBranch } from 'lucide-react'
import { TYPE_LABELS, DEVICE_FILTER_OPTIONS, SORT_OPTIONS } from './DeviceBadges'

export default function FiltersBar({ search, setSearch, deviceFilter, setDeviceFilter, routeFilter, setRouteFilter, branchFilter, setBranchFilter, branches, visibleRoutes, statusFilter, setStatusFilter, typeFilter, setTypeFilter, sourceFilter, setSourceFilter, sort, setSort, toggleSortDir, viewMode, changeViewMode, activeFilters, selectedIds, bulkAssignBranchMutation, unassignedCount, selectedSiteId, isMobile }) {
  return (
    <>
{/* Search + Filters */}
      <div className="card p-4 flex flex-col md:flex-row gap-3 md:items-center">
        <div className="relative flex-1">
          <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={search}
            onChange={(e) => { setSearch(e.target.value) }}
            placeholder="بحث بالاسم، الموديل، الرقم التسلسلي، MAC أو IP…"
            className="w-full pr-9 pl-3 py-2.5 rounded-xl border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900/60 text-sm text-gray-900 dark:text-white placeholder-gray-400 focus:ring-2 focus:ring-primary/40 focus:border-primary outline-none transition-all"
            aria-label="بحث في الأجهزة"
          />
        </div>
        <div className="flex gap-2 flex-wrap">
          {/* FEATURE: فلتر عرض الأجهزة — الشغالة/الكل/المنقطعة/طفت اليوم/قيد الصيانة */}
          <select value={deviceFilter} onChange={(e) => { setDeviceFilter(e.target.value) }} aria-label="عرض الأجهزة حسب الحالة"
            className="px-3 py-2.5 rounded-xl text-xs font-bold border border-purple-200 dark:border-purple-500/30 bg-purple-50/50 dark:bg-purple-500/10 text-purple-700 dark:text-purple-300 outline-none focus:ring-2 focus:ring-purple-400/40">
            {DEVICE_FILTER_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
          {/* FEATURE: اختصار فلتر منزلي — ضغطة واحدة للعرض/الإلغاء */}
          <button
            type="button"
            onClick={() => setDeviceFilter(deviceFilter === 'home_devices' ? '' : 'home_devices')}
            aria-pressed={deviceFilter === 'home_devices'}
            className={`px-3 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition-colors ${
              deviceFilter === 'home_devices'
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-white dark:bg-gray-900/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30 hover:bg-emerald-50 dark:hover:bg-emerald-500/10'
            }`}
          >
            <Home size={13} /> فلتر منزلي
          </button>
          {/* FEATURE: اختصار فلتر خارجي — ضغطة واحدة للعرض/الإلغاء */}
          <button
            type="button"
            onClick={() => setDeviceFilter(deviceFilter === 'external_devices' ? '' : 'external_devices')}
            aria-pressed={deviceFilter === 'external_devices'}
            className={`px-3 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition-colors ${
              deviceFilter === 'external_devices'
                ? 'bg-orange-600 text-white border-orange-600'
                : 'bg-white dark:bg-gray-900/60 text-orange-700 dark:text-orange-300 border-orange-200 dark:border-orange-500/30 hover:bg-orange-50 dark:hover:bg-orange-500/10'
            }`}
          >
            <MapPin size={13} /> فلتر خارجي
          </button>
          {/* FEATURE: فلتر المكررة — زر خارجي منفصل (ليس ضمن قائمة الفلاتر) */}
          <button
            type="button"
            onClick={() => setDeviceFilter(deviceFilter === 'duplicates' ? '' : 'duplicates')}
            aria-pressed={deviceFilter === 'duplicates'}
            className={`px-3 py-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition-colors ${
              deviceFilter === 'duplicates'
                ? 'bg-amber-600 text-white border-amber-600'
                : 'bg-white dark:bg-gray-900/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-500/30 hover:bg-amber-50 dark:hover:bg-amber-500/10'
            }`}
            title="عرض الأجهزة المكررة (نفس MAC أو IP أو الرقم التسلسلي)"
          >
            مكررة
          </button>
          {/* FEATURE: فلتر المسار — كل المسارات / مسار محدد / بدون مسار */}
          <select value={routeFilter} onChange={(e) => { setRouteFilter(e.target.value); setBranchFilter('') }} aria-label="تصفية بالمسار"
            className="px-3 py-2.5 rounded-xl text-xs font-bold border border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 outline-none focus:ring-2 focus:ring-indigo-400/40">
            <option value="">كل المسارات</option>
            <option value="none">بدون مسار / غير مصنّف</option>
            {visibleRoutes.map((r) => <option key={r.id} value={String(r.id)}>{r.name}</option>)}
          </select>
          <select value={branchFilter} onChange={(e) => setBranchFilter(e.target.value)} aria-label="فلترة حسب الفرع"
            className="px-3 py-2.5 rounded-xl text-xs font-bold border border-violet-200 dark:border-violet-500/30 bg-violet-50/50 dark:bg-violet-500/10 text-violet-700 dark:text-violet-300 outline-none focus:ring-2 focus:ring-violet-400/40">
            <option value="">كل الفروع</option>
            <option value="none">بدون فرع</option>
            {branches.map((b) => <option key={b.id} value={String(b.id)}>{b.route_name ? b.route_name + ' / ' : ''}{b.name}</option>)}
          </select>
          {selectedIds.length > 0 && branchFilter && branchFilter !== 'none' && (
            <button type="button" onClick={() => bulkAssignBranchMutation.mutate(branchFilter)}
              disabled={bulkAssignBranchMutation.isPending}
              className="px-3 py-2.5 rounded-xl text-xs font-bold border border-violet-300 bg-violet-600 text-white hover:bg-violet-700 disabled:opacity-50">
              تعيين المحدد للفرع
            </button>
          )}
          <select value={statusFilter} onChange={(e) => { setStatusFilter(e.target.value) }} aria-label="تصفية بالحالة"
            className="px-3 py-2.5 rounded-xl text-xs font-medium border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900/60 text-gray-700 dark:text-gray-200 outline-none focus:ring-2 focus:ring-primary/40">
            <option value="">كل الحالات</option>
            <option value="online">متصل</option>
            <option value="offline">غير متصل</option>
          </select>
          <select value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value) }} aria-label="تصفية بالنوع"
            className="px-3 py-2.5 rounded-xl text-xs font-medium border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900/60 text-gray-700 dark:text-gray-200 outline-none focus:ring-2 focus:ring-primary/40">
            <option value="">كل الأنواع</option>
            {Object.entries(TYPE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <select value={sourceFilter} onChange={(e) => { setSourceFilter(e.target.value) }} aria-label="تصفية بمصدر الإحداثية"
            className="px-3 py-2.5 rounded-xl text-xs font-medium border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900/60 text-gray-700 dark:text-gray-200 outline-none focus:ring-2 focus:ring-primary/40">
            <option value="">كل مصادر الموقع</option>
            <option value="gps">GPS</option>
            <option value="manual">يدوي</option>
            <option value="mikrotik">MikroTik</option>
          </select>
          {/* FEATURE: شريط الترتيب في عرض البطاقات — اختيار الحقل + زر اتجاه ▲/▼ */}
          {(viewMode === 'cards' || isMobile) && (
            <div className={`flex items-center gap-1 px-1.5 py-1 rounded-xl border transition-colors ${
              sort.by ? 'border-primary/40 bg-blue-50/60 dark:bg-blue-500/10' : 'border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900/60'
            }`}>
              <select
                value={sort.by}
                onChange={(e) => setSort({ by: e.target.value, dir: 'asc' })}
                aria-label="ترتيب الأجهزة"
                className="max-w-[170px] px-2 py-1.5 rounded-lg text-xs font-medium bg-transparent text-gray-700 dark:text-gray-200 outline-none"
              >
                {SORT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              <button
                type="button"
                disabled={!sort.by}
                onClick={toggleSortDir}
                title={sort.dir === 'asc' ? 'ترتيب تصاعدي ▲ — اضغط للعكس' : 'ترتيب تنازلي ▼ — اضغط للعكس'}
                className={`w-7 h-7 rounded-lg text-xs font-bold transition-colors ${
                  sort.by
                    ? 'text-primary dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-500/20'
                    : 'text-gray-300 dark:text-gray-600 cursor-not-allowed'
                }`}
              >
                {sort.by ? (sort.dir === 'asc' ? '▲' : '▼') : '▲'}
              </button>
            </div>
          )}
          {/* FEATURE: تبديل نمط العرض — بطاقات / قوائم (يُحفظ في localStorage) */}
          <div className="hidden md:flex items-center gap-1 p-1 rounded-xl border border-gray-200 dark:border-gray-600 bg-gray-50 dark:bg-gray-900/60" role="group" aria-label="نمط عرض الأجهزة">
            <button
              onClick={() => changeViewMode('cards')}
              aria-pressed={viewMode === 'cards'}
              title="عرض البطاقات"
              className={`p-2 rounded-lg transition-colors ${viewMode === 'cards' ? 'bg-primary text-white' : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'}`}
            >
              <LayoutGrid size={14} />
            </button>
            <button
              onClick={() => changeViewMode('list')}
              aria-pressed={viewMode === 'list'}
              title="عرض القوائم"
              className={`p-2 rounded-lg transition-colors ${viewMode === 'list' ? 'bg-primary text-white' : 'text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'}`}
            >
              <List size={14} />
            </button>
          </div>
          {activeFilters > 0 && (
            <button
              onClick={() => { setStatusFilter(''); setTypeFilter(''); setSourceFilter(''); setDeviceFilter(''); setRouteFilter(''); setBranchFilter('') }}
              className="px-3 py-2.5 rounded-xl text-xs font-medium text-primary hover:bg-blue-50 dark:hover:bg-blue-500/10 transition-colors"
            >
              مسح التصفية ({activeFilters})
            </button>
          )}
        </div>
      </div>

      {/* FEATURE: ملخص المسارات — ضغطة لعرض أجهزة المسار أو ما طفى فيه */}
      {(visibleRoutes.length > 0 || unassignedCount > 0) && (
        <div className="card p-3 sm:p-4">
          <div className="flex items-center gap-2 mb-2.5">
            <GitBranch size={15} className="text-indigo-500 dark:text-indigo-400" />
            <h3 className="text-xs font-bold text-gray-700 dark:text-gray-200">ملخص المسارات</h3>
            {selectedSiteId !== 'all' && <span className="text-[11px] text-gray-400">للشبكة المختارة</span>}
          </div>
          <div className="flex flex-wrap gap-2">
            {visibleRoutes.map((r) => (
              <div key={r.id} className={`flex items-center gap-1 rounded-xl border px-2 py-1.5 text-[11px] transition-colors ${
                routeFilter === String(r.id)
                  ? 'border-indigo-400 bg-indigo-50 dark:bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                  : 'border-gray-200 dark:border-gray-700 bg-gray-50/60 dark:bg-gray-800/60 text-gray-600 dark:text-gray-300'
              }`}>
                <button type="button" onClick={() => { setRouteFilter(String(r.id)); setStatusFilter('') }} className="flex items-center gap-1 font-bold hover:underline" title="عرض كل أجهزة المسار">
                  <GitBranch size={11} /> <span className="max-w-[130px] truncate">{r.name}</span>
                  <span className="text-gray-400">({Number(r.total_devices) || 0})</span>
                </button>
                <button type="button" onClick={() => { setRouteFilter(String(r.id)); setStatusFilter('offline') }}
                  className={`px-1.5 py-0.5 rounded-lg font-bold ${Number(r.offline_count) > 0 ? 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300' : 'text-gray-400'}`}
                  title="عرض الأجهزة التي طفت في هذا المسار">
                  طفت: {Number(r.offline_count) || 0}
                </button>
              </div>
            ))}
            <button type="button" onClick={() => setRouteFilter('none')}
              className={`flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition-colors ${
                routeFilter === 'none' ? 'border-amber-400 bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300' : 'border-gray-200 dark:border-gray-700 bg-gray-50/60 dark:bg-gray-800/60 text-gray-500 dark:text-gray-400'
              }`}>
              بدون مسار ({unassignedCount})
            </button>
          </div>
        </div>
      )}

      {/* شريط تحديد/إجراءات جماعية */}
    </>
  )
}
