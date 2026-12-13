import { ExternalLink, Activity, CheckCircle2, Ban, Wrench, Home, Pencil, Trash2 } from 'lucide-react'

const canOpenInBrowser = (d, roleAllowed) => roleAllowed && !!String(d?.ip_address || '').trim()
function openDeviceInBrowser(d) {
  const ip = String(d?.ip_address || '').trim()
  if (!ip) return
  const url = /^https?:\/\//i.test(ip) ? ip : `http://${ip}`
  window.open(url, '_blank', 'noopener,noreferrer')
}

// FEATURE: تبديل عرض الأجهزة (بطاقات/قوائم) — حالة محلية جديدة باتباع نمط الملف النشط
const VIEW_MODE_KEY = 'devices_view_mode'
function getInitialViewMode() {
  return localStorage.getItem(VIEW_MODE_KEY) === 'list' ? 'list' : 'cards'
}

/** رأس عمود قابل للفرز: النقر الأول تصاعدي ▲ ثم تنازلي ▼ مع تمييز العمود النشط */
function SortableHeader({ field, label, sort, onSort }) {
  const active = sort.by === field
  return (
    <th
      className="px-3 py-2.5 font-semibold"
      aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
    >
      <button
        type="button"
        onClick={() => onSort(field)}
        title={`ترتيب حسب ${label}`}
        className={`inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
          active ? 'text-primary dark:text-blue-400' : 'hover:text-gray-700 dark:hover:text-gray-200'
        }`}
      >
        <span>{label}</span>
        <span className="inline-flex flex-col text-[8px] leading-[7px]" aria-hidden="true">
          <span className={active && sort.dir === 'asc' ? 'text-primary dark:text-blue-400 font-bold' : 'text-gray-400 dark:text-gray-500'}>▲</span>
          <span className={active && sort.dir === 'desc' ? 'text-primary dark:text-blue-400 font-bold' : 'text-gray-400 dark:text-gray-500'}>▼</span>
        </span>
      </button>
    </th>
  )
}

/** إجراءات الجهاز مشتركة بين البطاقات والقوائم */
function DeviceActions({ d, isAdmin, canReview, onEdit, onDelete, onConfirm, onIgnore, onSetHome, onResume, onApprove, onReject, onPing, approvePending, rejectPending, ignorePending, homePending, resumePending, inTable = false }) {
  const btnCls = 'flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition-all shadow-sm active:scale-[0.97]'
  return (
    <div
      className={`flex items-center gap-1.5 flex-wrap ${inTable ? '' : 'mt-3 pt-3 border-t border-gray-100 dark:border-gray-700/50'}`}
      onClick={(e) => e.stopPropagation()}
    >
      {canOpenInBrowser(d, isAdmin || canReview) && (
        <button
          onClick={() => openDeviceInBrowser(d)}
          className={`${btnCls} text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-900/20`}
          title="فتح واجهة الجهاز في المتصفح (للإدارة/الدعم فقط)"
        >
          <ExternalLink size={12} /> فتح في المتصفح
        </button>
      )}
      {canReview && (
        <button
          onClick={() => onPing && onPing(d)}
          className={`${btnCls} text-purple-600 dark:text-purple-400 hover:bg-purple-50 dark:hover:bg-purple-900/20`}
          title="نبض هذا الجهاز من الراوتر (Winbox-like) — Admin/Support"
        >
          <Activity size={12} /> نبض / Ping
        </button>
      )}
      {canReview && d.approval_status === 'pending' && (
        <>
          <button
            onClick={() => onApprove(d)}
            disabled={approvePending}
            className={`${btnCls} text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 disabled:opacity-60`}
            title="الموافقة تجعل الجهاز نشطاً وتسمح بمطابقته مع MikroTik Neighbors"
          >
            <CheckCircle2 size={12} /> موافقة
          </button>
          <button
            onClick={() => onReject(d)}
            disabled={rejectPending}
            className={`${btnCls} text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 disabled:opacity-60`}
            title="الرفض يحذف الجهاز المعلّق نهائياً"
          >
            <Ban size={12} /> رفض
          </button>
        </>
      )}
      {isAdmin && d.approval_status !== 'pending' && (
        <>
          {d.maintenance_candidate && (
            <>
              <button
                onClick={() => onConfirm(d)}
                className={`${btnCls} text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-500/10`}
                title="جهاز غير متصل أو انقطع اليوم — أكّد تحويله إلى الصيانة"
              >
                <Wrench size={12} /> تأكيد الصيانة
              </button>
              <button
                onClick={() => onSetHome(d, true)}
                disabled={homePending}
                className={`${btnCls} text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 disabled:opacity-60`}
                title="تصنيف الجهاز كمنزلي — مستثنى من الصيانة الميدانية ويختفي من قائمة المرشحين"
              >
                <Home size={12} /> تعيين منزلي
              </button>
              <button
                onClick={() => onIgnore(d)}
                disabled={ignorePending}
                className={`${btnCls} text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-60`}
                title="تجاهل طلب الصيانة لهذا الانقطاع — تختفي الأزرار ويعودان عند انقطاع جديد، بدون تغيير حالة الاتصال"
              >
                <Ban size={12} /> تجاهل
              </button>
            </>
          )}
          {d.maintenance_at && (
            <button
              onClick={() => onResume(d)}
              disabled={resumePending}
              className={`${btnCls} text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-500/10 disabled:opacity-60`}
              title="ينهي الصيانة ويجعل الجهاز متصلاً — أي انقطاع لاحق يعيد طلب تأكيد الصيانة أو التعيين المنزلي"
            >
              <CheckCircle2 size={12} /> تحويل إلى نشط
            </button>
          )}
          {d.is_home_device && !d.maintenance_candidate && (
            <button
              onClick={() => onSetHome(d, false)}
              disabled={homePending}
              className={`${btnCls} text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-60`}
              title="إلغاء تصنيف الجهاز المنزلي وإعادته لدورة الصيانة"
            >
              <Home size={12} /> إلغاء المنزلي
            </button>
          )}
          <button
            onClick={() => onEdit(d)}
            className={`${btnCls} text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700`}
          >
            <Pencil size={12} /> تعديل
          </button>
        </>
      )}
      {isAdmin && d.approval_status !== 'pending' && (
        <button
          onClick={() => onDelete(d)}
          className={`${btnCls} text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 mr-auto`}
        >
          <Trash2 size={12} /> حذف
        </button>
      )}
    </div>
  )
}

export { canOpenInBrowser, openDeviceInBrowser, SortableHeader, DeviceActions, VIEW_MODE_KEY, getInitialViewMode }
