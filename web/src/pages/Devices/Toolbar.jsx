import { CalendarCheck, Bell, RefreshCw, Download, FileText, ChevronDown, Plus, Loader2 } from 'lucide-react'
import toast from 'react-hot-toast'
import { downloadCSV } from '../../utils/csv'
import { TYPE_LABELS, STATUS_LABELS, SOURCE_BADGES, DISCOVERY_BADGES, INTERVAL_FALLBACK } from './DeviceBadges'

export default function Toolbar({ disc, isAdmin, settingsMutation, onlineCount, offlineCount, deviceFilter, setDeviceFilter, monthlyInstallsCount, canReview, pendingApprovalCount, syncMutation, devices, selectedIds, pdfMenuOpen, setPdfMenuOpen, setSelectMenuOpen, setBulkMenuOpen, exportDevicesPdf, exportAllPdfPending, user, setFormTarget }) {
  return (
    <>
{/* Header */}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">الأجهزة</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">إدارة أجهزة الشبكة وبيانات التركيب والمواقع</p>
          {/* FEATURE: معلومات آخر جلب للأجهزة من MikroTik */}
          {(disc?.last_sync?.finished_at || disc?.sync_running) && (
            <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">
              {disc.sync_running
                ? 'جلب تلقائي جارٍ من MikroTik...'
                : `آخر جلب من MikroTik: ${new Date(disc.last_sync.finished_at).toLocaleString('ar-EG')}`}
              {!disc.sync_running && disc.last_sync.seen_count != null ? ` — ${disc.last_sync.seen_count} جهاز ظاهر` : ''}
              {disc.interval && disc.interval !== 'off'
                ? ` — ${disc.interval_options?.find((o) => o.value === disc.interval)?.label || `تلقائي كل ${disc.interval_seconds || disc.interval_minutes} ${disc.interval_seconds ? 'ثانية' : 'دقيقة'}`}`
                : ' — المزامنة التلقائية موقفة'}
            </p>
          )}
          {/* FEATURE: اختيار فترة الجلب التلقائي (مدير فقط) — يُطبَّق فوراً ويبقى بعد إعادة تشغيل الخادم */}
          {isAdmin && (
            <div className="mt-2 flex items-center gap-2 flex-wrap">
              <span className="text-xs text-gray-500 dark:text-gray-400">فترة الجلب التلقائي:</span>
              <select
                value={disc?.interval || '5s'}
                onChange={(e) => settingsMutation.mutate(e.target.value)}
                disabled={settingsMutation.isPending}
                title="تُحفظ الفترة في قاعدة البيانات وتُطبَّق فوراً على المجدول"
                className="text-xs rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 px-2 py-1 focus:outline-none focus:ring-2 focus:ring-purple-400 disabled:opacity-60"
              >
                {(disc?.interval_options?.length ? disc.interval_options : INTERVAL_FALLBACK).map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
              {settingsMutation.isPending && <Loader2 size={13} className="animate-spin text-purple-500" />}
            </div>
          )}
          {/* FEATURE: عدّادات مباشرة — شغّالة/طافية ضمن الفلاتر الحالية */}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/20">
              <span className="w-2 h-2 rounded-full bg-emerald-500" /> الأجهزة الشغالة: {onlineCount}
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-red-50 text-red-700 ring-1 ring-red-600/20 dark:bg-red-500/10 dark:text-red-400 dark:ring-red-500/20">
              <span className="w-2 h-2 rounded-full bg-red-500" /> الأجهزة الطافية: {offlineCount}
            </span>
            <button
              type="button"
              onClick={() => setDeviceFilter(deviceFilter === 'installed_this_month' ? '' : 'installed_this_month')}
              aria-pressed={deviceFilter === 'installed_this_month'}
              title="الأجهزة المركّبة في الشهر الحالي ضمن الشبكة المختارة أعلى الشاشة"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold ring-1 transition-colors ${
                deviceFilter === 'installed_this_month'
                  ? 'bg-indigo-600 text-white ring-indigo-600'
                  : 'bg-indigo-50 text-indigo-700 ring-indigo-600/20 dark:bg-indigo-500/10 dark:text-indigo-300 dark:ring-indigo-500/20 hover:bg-indigo-100 dark:hover:bg-indigo-500/20'
              }`}
            >
              <CalendarCheck size={13} /> المركبة هذا الشهر: {monthlyInstallsCount}
            </button>
            {canReview && (
              <button
                type="button"
                onClick={() => setDeviceFilter(deviceFilter === 'pending_approval' ? '' : 'pending_approval')}
                aria-pressed={deviceFilter === 'pending_approval'}
                title="الأجهزة التي أضافها الفنيون وبانتظار مراجعتك"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold ring-1 transition-colors ${
                  deviceFilter === 'pending_approval'
                    ? 'bg-violet-600 text-white ring-violet-600'
                    : pendingApprovalCount > 0
                      ? 'bg-violet-50 text-violet-700 ring-violet-600/20 dark:bg-violet-500/10 dark:text-violet-300 dark:ring-violet-500/20 hover:bg-violet-100 dark:hover:bg-violet-500/20'
                      : 'bg-gray-50 text-gray-500 ring-gray-300/50 dark:bg-gray-500/10 dark:text-gray-300'
                }`}
              >
                <Bell size={13} /> بانتظار الموافقة: {pendingApprovalCount}
              </button>
            )}
          </div>
          {disc && disc.linked_routers === 0 && (
            <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">
              لا توجد شبكة مفعّلة باكتشاف MikroTik — لتظهر الأجهزة تلقائياً: فعّل الميكروتك من إعدادات الشبكة (التبويب الشبكات)
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          {/* FEATURE: جلب الأجهزة الآن من كل الراوترات المرتبطة (admin) */}
          {isAdmin && (
            <button
              onClick={() => syncMutation.mutate()}
              disabled={syncMutation.isPending}
              className="flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm font-medium bg-purple-500 text-white hover:bg-purple-600 shadow-sm shadow-purple-500/25 disabled:opacity-60 transition-all"
              title="يسحب الأجهزة الظاهرة في تبويب Neighbors في Winbox إلى النظام"
            >
              <RefreshCw size={15} className={syncMutation.isPending ? 'animate-spin' : ''} /> جلب أجهزة MikroTik
            </button>
          )}
          {/* تصدير CSV — حسب النتائج الحالية */}
          <button
            onClick={() => {
              const ok = downloadCSV(
                `devices-${new Date().toISOString().slice(0, 10)}.csv`,
                devices,
                [
                  { label: 'الاسم', value: (d) => d.name },
                  { label: 'رقم الجهاز', value: (d) => d.device_number },
                  { label: 'رقم الشبكة الظاهرة', value: (d) => d.visible_network_number },
                  { label: 'اسم العميل', value: (d) => d.customer_name },
                  { label: 'تلفون العميل', value: (d) => d.customer_phone },
                  { label: 'النوع', value: (d) => TYPE_LABELS[d.device_type] || d.device_type },
                  { label: 'الموديل', value: (d) => d.model },
                  { label: 'المصنع', value: (d) => d.manufacturer },
                  { label: 'MAC', value: (d) => d.mac_address },
                  { label: 'IP', value: (d) => d.ip_address },
                  { label: 'اسم الجهاز على الشبكة', value: (d) => d.hostname },
                  { label: 'مصدر الاكتشاف', value: (d) => DISCOVERY_BADGES[d.discovery_source]?.label || d.discovery_source },
                  { label: 'المنفذ', value: (d) => d.interface_name },
                  { label: 'آخر ظهور', value: (d) => d.last_seen },
                  { label: 'الحالة', value: (d) => STATUS_LABELS[d.status] || d.status },
                  { label: 'صيانة', value: (d) => d.maintenance_at ? 'قيد الصيانة' : '' },
                  { label: 'تصنيف منزلي', value: (d) => d.is_home_device ? 'منزلي' : '' },
                  { label: 'خط العرض', value: (d) => d.location_lat },
                  { label: 'خط الطول', value: (d) => d.location_lng },
                  { label: 'مصدر الإحداثيات', value: (d) => SOURCE_BADGES[d.coordinate_source]?.label || d.coordinate_source },
                  { label: 'العنوان', value: (d) => d.location_address },
                  { label: 'مطابقة Neighbors', value: (d) => d.neighbor_matched_at ? 'مطابق' : (d.is_pre_provisioned ? 'بانتظار المطابقة' : '') },
                  { label: 'تاريخ التركيب', value: (d) => d.installed_at },
                  { label: 'جديد (7 أيام)', value: (d) => (d.is_new ? 'جديد' : '') },
                ]
              )
              if (ok) toast.success(`تم تصدير ${devices.length} جهاز`)
            }}
            disabled={devices.length === 0}
            className="flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm font-medium border border-gray-200 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50 transition-all"
            aria-label="تصدير الأجهزة CSV"
          >
            <Download size={15} /> تصدير CSV
          </button>
          {/* تصدير PDF — شامل / النتائج الحالية / مجموعة محددة */}
          <div className="relative">
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); setPdfMenuOpen((v) => !v); setSelectMenuOpen(false); setBulkMenuOpen(false); }}
              className="flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm font-medium border border-gray-200 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-all"
              aria-label="تصدير PDF"
              aria-haspopup="menu"
              aria-expanded={pdfMenuOpen}
            >
              <FileText size={15} /> تصدير PDF
              <ChevronDown size={14} className={`transition-transform ${pdfMenuOpen ? 'rotate-180' : ''}`} />
            </button>
            {pdfMenuOpen && (
              <div className="absolute left-0 mt-2 w-72 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 shadow-lg z-30 p-1.5" role="menu">
                <button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 disabled:opacity-50"
                  disabled={devices.length === 0}
                  onClick={() => { exportDevicesPdf('current'); setPdfMenuOpen(false); }}>
                  النتائج الحالية ({devices.length})
                </button>
                <button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 disabled:opacity-50"
                  disabled={exportAllPdfPending}
                  onClick={() => { exportDevicesPdf('all'); setPdfMenuOpen(false); }}>
                  {exportAllPdfPending ? 'جارٍ تجهيز كل الأجهزة...' : 'كل الأجهزة (شامل)'}
                </button>
                <button type="button" role="menuitem" className="w-full text-right px-3 py-2 rounded-lg text-sm hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 disabled:opacity-50"
                  disabled={selectedIds.length === 0}
                  onClick={() => { exportDevicesPdf('selected'); setPdfMenuOpen(false); }}>
                  الأجهزة المحددة ({selectedIds.length})
                </button>
                <div className="my-1 border-t border-gray-100 dark:border-gray-700" />
                <p className="px-3 py-1.5 text-[11px] text-gray-400 dark:text-gray-500">لتصدير جهاز واحد: افتح تفاصيل الجهاز ثم اضغط &quot;PDF&quot;.</p>
              </div>
            )}
          </div>
          {(isAdmin || user?.role === 'technician') && (
            <button
              onClick={() => setFormTarget('new')}
              className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium bg-emerald-500 text-white hover:bg-emerald-600 shadow-sm shadow-emerald-500/25 transition-all"
            >
              <Plus size={15} /> إضافة جهاز
            </button>
          )}
        </div>
      </div>
    </>
  )
}
