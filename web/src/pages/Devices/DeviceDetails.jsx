import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { networkRoutesApi } from '../../services/network-routes.service'
import { devicesApi } from '../../services/devices.service'
import { Skeleton } from '../../components/Skeleton'
import StatusBadge, { toneForStatus } from '../../components/StatusBadge'
import { TYPE_LABELS, STATUS_LABELS, externalLabel, externalCls, SOURCE_BADGES, DISCOVERY_BADGES, NewBadge, PendingBadge } from './DeviceBadges'
import { openDeviceInBrowser } from './DeviceActions'
import { GitBranch, Bell, ExternalLink, Activity, Satellite, MapPin, FileText, CheckCircle2, Ban, Wrench, Home, Pencil, Trash2 } from 'lucide-react'
import { formatDate, formatDateTime } from '../../utils/formatDate'
/** FEATURE: المسارات المرتبطة بالجهاز — العتبة، حالة التأكيد وسجل التنبيهات */
function DeviceRoutePanel({ device }) {
  const [openAlerts, setOpenAlerts] = useState(null)
  const { data } = useQuery({
    queryKey: ['network-routes', { site_id: device.site_id }],
    queryFn: () => networkRoutesApi.getAll(device.site_id ? { site_id: device.site_id } : {}),
    enabled: device.site_id != null,
  })
  const routes = Array.isArray(data?.data) ? data.data : []
  const { data: alertsData } = useQuery({
    queryKey: ['network-route-alerts', openAlerts],
    queryFn: () => networkRoutesApi.getAlerts(openAlerts, 20),
    enabled: openAlerts != null,
  })
  const alerts = Array.isArray(alertsData?.data) ? alertsData.data : []

  if (routes.length === 0) return null
  return (
    <div className="space-y-2">
      <h3 className="text-xs font-bold text-gray-500 dark:text-gray-400 flex items-center gap-1.5">
        <GitBranch size={13} /> مسارات الشبكة المرتبطة
      </h3>
      {routes.map((r) => {
        const conf = r.confirmation || {}
        return (
          <div key={r.id} className="p-2.5 sm:p-3 rounded-xl border border-gray-100 dark:border-gray-700/50 bg-gray-50/60 dark:bg-gray-800/40">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] sm:text-xs font-bold text-gray-800 dark:text-gray-100 break-words">{r.name}</span>
              <span className="text-[9px] sm:text-[10px] px-1.5 py-0.5 rounded-full bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-200 whitespace-nowrap">
                عتبة {r.outage_threshold_pct}%
              </span>
            </div>
            <p className={`text-[10px] sm:text-[11px] mt-1.5 ${conf.confirmed ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
              {conf.confirmed
                ? `الحالة مؤكدة: ${r.status === 'healthy' ? 'صحيح' : r.status === 'partial_outage' ? 'انقطاع جزئي' : 'سقوط كامل'}`
                : `قيد التأكيد — ${conf.hits}/${conf.required_hits} دورات · ${conf.required_seconds} ثانية`}
            </p>
            <button
              onClick={() => setOpenAlerts(openAlerts === r.id ? null : r.id)}
              className="mt-1.5 sm:mt-2 flex items-center gap-1 text-[10px] sm:text-[11px] font-medium text-primary hover:underline"
            >
              <Bell size={11} /> سجل التنبيهات ({r.alert_count || 0})
            </button>
            {openAlerts === r.id && (
              <div className="mt-2 space-y-1.5 border-t border-gray-200 dark:border-gray-700 pt-2">
                {alerts.length === 0 ? (
                  <p className="text-[11px] text-gray-400">لا توجد تنبيهات</p>
                ) : alerts.map((a) => (
                  <p key={a.id} className="text-[11px] text-gray-600 dark:text-gray-300 leading-relaxed">
                    • {a.message}
                  </p>
                ))}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

/** لوحة تفاصيل الجهاز — كل بيانات الجهاز + قراءة الموارد الحية */
function DeviceDetails({ device: d, onClose, isAdmin, canReview, onEdit, onConfirm, confirming, onIgnore, ignorePending, onSetHome, onResume, homePending, resumePending, onSetExternal, externalPending, onApprove, onReject, approvePending, rejectPending, onDelete, onExportPdf, onPing }) {
  const navigate = useNavigate()

  const { data: resourcesData, isLoading: resourcesLoading, isError: resourcesError } = useQuery({
    queryKey: ['device-resources', d.id],
    queryFn: () => devicesApi.getStatus(d.id).then((r) => r.data),
    enabled: !!d.is_mikrotik_linked,
  })
  const resources = resourcesData?.resources || null
  const wanLabel = !resources?.wan?.status ? '—'
    : resources.wan.status === 'ok' ? `متصل${resources.wan.gateway ? ` (${resources.wan.gateway})` : ''}`
    : resources.wan.status === 'interface_down' ? 'الواجهة مطفأة'
    : resources.wan.status === 'no_default_route' ? 'لا مسار افتراضي'
    : 'غير معروف'

  const rows = [
    ['النوع', TYPE_LABELS[d.device_type]],
    ['رقم الجهاز', d.device_number || '—'],
    ['رقم الشبكة الظاهرة', d.visible_network_number || '—'],
    // FEATURE: قالب الخارجي بلا عميل — لا صفوف عميل، وبيانات التركيب تظهر أدناه
    ...(d.is_external_device === true ? [] : [
      ['اسم العميل الرباعي', d.customer_name || '—'],
      ['تلفون العميل', d.customer_phone || '—'],
    ]),
    ['الشبكة', d.site_name || '—'],
    ['المسار', d.route_name || 'بدون مسار / غير مصنّف'],
    ['الموديل / نوع القطعة', d.model || '—'],
    ['الشركة المصنّعة', d.manufacturer || '—'],
    ['عنوان MAC', d.mac_address || '—'],
    ['عنوان IP', d.ip_address || '—'],
    // FEATURE: بيانات الاكتشاف من MikroTik
    ['اسم الجهاز على الشبكة', d.hostname || '—'],
    ['مصدر الاكتشاف', DISCOVERY_BADGES[d.discovery_source]?.label || '—'],
    ['الواجهة', d.interface_name || '—'],
    ['مكتشف عبر الراوتر', d.discovered_from || '—'],
    ['الحالة', STATUS_LABELS[d.status]],
    ['الموافقة', d.approval_status === 'pending' ? `بانتظار الموافقة${d.created_by_name ? ` — أضافه ${d.created_by_name}` : ''}` : 'موافق عليه'],
    ['الصيانة', d.maintenance_at ? 'قيد الصيانة' : 'لا'],
    ['تصنيف منزلي', d.is_home_device ? 'نعم (مستثنى من الصيانة الميدانية)' : 'لا'],
    ['تصنيف الجهاز', externalLabel(d.is_external_device)],
    ['تاريخ التركيب', d.installed_at ? formatDate(d.installed_at) : '—'],
    ['الفني المركّب', d.installed_by_name || '—'],
    ['مصدر الإحداثية', SOURCE_BADGES[d.coordinate_source]?.label || '—'],
    ['العنوان', d.location_address || '—'],
    ['توابع الجهاز', d.accessories || '—'],
    ['طول السلك', d.cable_length_m != null ? `${d.cable_length_m} متر` : '—'],
    ['حالة المطابقة', d.neighbor_matched_at ? 'مُطابق مع MikroTik Neighbors' : (d.is_pre_provisioned ? 'محضّر — بانتظار أول ظهور في Neighbors' : '—')],
    ['دقة الموقع', d.gps_accuracy != null ? `±${Math.round(d.gps_accuracy)} متر` : '—'],
    ['آخر SSID', d.last_ssid || '—'],
    ['أول ظهور', d.first_seen_at ? formatDateTime(d.first_seen_at) : (d.neighbor_matched_at ? formatDateTime(d.neighbor_matched_at) : (d.created_at ? formatDateTime(d.created_at) : '—'))],
    ['آخر ظهور', d.last_seen ? formatDateTime(d.last_seen) : '—'],
    ['آخر تحديث اكتشاف', d.discovery_updated_at ? formatDateTime(d.discovery_updated_at) : '—'],
    ['ملاحظات', d.notes || '—'],
  ]

  return (
    <div className="fixed inset-0 z-[1000] flex" role="dialog" aria-modal="true" aria-label={`تفاصيل ${d.name}`}>
      <div className="absolute inset-0 bg-black/50 modal-backdrop" onClick={onClose} />
      <div className="relative mr-auto h-full w-full max-w-md bg-white dark:bg-gray-800 shadow-2xl overflow-y-auto animate-fade-in">
        <div className="sticky top-0 bg-white dark:bg-gray-800 border-b border-gray-100 dark:border-gray-700/50 px-5 py-4 flex items-center justify-between z-10">
          <h2 className="font-bold text-gray-900 dark:text-white truncate">{d.name}</h2>
          <button onClick={onClose} aria-label="إغلاق" className="p-2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors text-lg font-bold">×</button>
        </div>

        <div className="p-5 space-y-5">
          {/* Status chips */}
          <div className="flex flex-wrap gap-2">
            <StatusBadge size="pill" tone={toneForStatus(d.status)}>{STATUS_LABELS[d.status]}</StatusBadge>
            {d.approval_status === 'pending' && <PendingBadge by={d.created_by_name} />}
            {d.is_new && <NewBadge until={d.new_until} />}
            {d.maintenance_at && (
              <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-700 ring-1 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/20">
                قيد الصيانة
              </span>
            )}
            {d.is_home_device && (
              <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/20">
                منزلي — مستثنى من الصيانة الميدانية
              </span>
            )}
            <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${externalCls(d.is_external_device)}`}>
              {externalLabel(d.is_external_device)}
            </span>
            {d.coordinate_source && (
              <span className={`px-2.5 py-1 rounded-full text-xs font-bold ${SOURCE_BADGES[d.coordinate_source]?.cls}`}>
                موقع: {SOURCE_BADGES[d.coordinate_source]?.label}
              </span>
            )}
          </div>

          {/* IP في الأعلى + فتح في المتصفح (زر الفتح للإدارة/الدعم فقط، لا يظهر للفني) */}
          {d.ip_address && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] text-gray-500 dark:text-gray-400">IP:</span>
              <span className="px-2.5 py-1.5 rounded-lg text-xs font-mono bg-gray-100 dark:bg-gray-700 text-gray-800 dark:text-gray-100 border border-gray-200 dark:border-gray-600" dir="ltr">{d.ip_address}</span>
              {(isAdmin || canReview) && (
                <button
                  onClick={() => openDeviceInBrowser(d)}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold bg-blue-600 text-white hover:bg-blue-700 transition-colors"
                  title="فتح واجهة الجهاز في المتصفح"
                >
                  <ExternalLink size={13} /> فتح في المتصفح
                </button>
              )}
              {(isAdmin || canReview) && (
                <button
                  onClick={() => onPing && onPing(d)}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold bg-purple-600 text-white hover:bg-purple-700 transition-colors"
                  title="نبض هذا الجهاز من الراوتر (Winbox-like) — Admin/Support"
                >
                  <Activity size={13} /> نبض / Ping
                </button>
              )}
            </div>
          )}

          {/* All fields */}
          <dl className="space-y-0 divide-y divide-gray-100 dark:divide-gray-700/50">
            {rows.map(([k, v]) => (
              <div key={k} className="flex items-start justify-between gap-3 py-2.5">
                <dt className="text-xs text-gray-400 dark:text-gray-500 flex-shrink-0">{k}</dt>
                <dd className="text-xs font-medium text-gray-800 dark:text-gray-100 text-left" dir={/[A-F0-9:.]/.test(String(v)) && k !== 'الحالة' ? 'ltr' : undefined}>{v}</dd>
              </div>
            ))}
          </dl>

          {/* FEATURE: مسارات الشبكة — العتبة، التأكيد وسجل التنبيهات المرتبطة */}
          {/* الموارد الحية من الراوتر */}
          {d.is_mikrotik_linked && (
            <div className="rounded-xl border border-gray-100 dark:border-gray-700/60 p-3">
              <h4 className="text-xs font-bold text-gray-700 dark:text-gray-200 mb-2">الموارد الحية</h4>
              {resourcesLoading ? (
                <Skeleton className="h-16 w-full" />
              ) : resourcesError || !resources ? (
                <p className="text-[11px] text-gray-400 dark:text-gray-500">تعذر جلب الموارد الحية حالياً.</p>
              ) : (
                <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs text-gray-600 dark:text-gray-300">
                  <div>المعالج: <b className="tnum">{resources.cpu_load ?? '—'}%</b></div>
                  <div>الذاكرة الحرة: <b className="tnum">{resources.free_memory_mb ?? '—'} / {resources.total_memory_mb ?? '—'} MB</b></div>
                  <div>حرارة المعالج: <b className="tnum">{resources.temperature_c != null ? `${resources.temperature_c}°C` : '—'}</b></div>
                  <div>WAN: <b>{wanLabel}</b></div>
                  <div className="col-span-2 text-gray-500 dark:text-gray-400">
                    Uptime: <span className="tnum" dir="ltr">{resources.uptime || '—'}</span>
                    {resources.version ? ` · الإصدار ${resources.version}` : ''}
                    {resources.board_name ? ` · ${resources.board_name}` : ''}
                  </div>
                </div>
              )}
            </div>
          )}

          <DeviceRoutePanel device={d} />

          {/* Location links */}
          {d.location_lat != null && (
            <div className="space-y-2">
              <button
                onClick={() => navigate('/map-points', { state: { focusDeviceId: d.id } })}
                className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl text-sm font-medium text-primary hover:bg-blue-50 dark:hover:bg-blue-500/10 transition-colors border border-gray-200 dark:border-gray-600"
              >
                <Satellite size={15} /> عرض على خريطة النظام
              </button>
              <a
                href={`https://www.openstreetmap.org/?mlat=${d.location_lat}&mlon=${d.location_lng}#map=17/${d.location_lat}/${d.location_lng}`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl text-sm font-medium text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors border border-gray-200 dark:border-gray-600"
              >
                <MapPin size={15} /> فتح في OpenStreetMap الخارجية
              </a>
            </div>
          )}

          {/* FEATURE: عرض الصور المرفقة — صورة الجهاز / هوية العميل بعد الحفظ */}

          {(d.device_photo_data || (d.customer_id_photo_data && d.is_external_device !== true)) && (
            <div className="space-y-2">
              {d.device_photo_data && (
                <div>
                  <p className="text-xs font-bold text-gray-500 dark:text-gray-400 mb-1.5">{d.is_external_device === true ? 'صورة الجهاز / موقع التركيب' : 'صورة الجهاز'}</p>
                  <img src={d.device_photo_data} alt="صورة الجهاز" className="w-full h-40 object-cover rounded-xl border border-gray-200 dark:border-gray-700 bg-white" />
                </div>
              )}
              {d.customer_id_photo_data && d.is_external_device !== true && (
                <div>
                  <p className="text-xs font-bold text-gray-500 dark:text-gray-400 mb-1.5">صورة هوية العميل</p>
                  <img src={d.customer_id_photo_data} alt="صورة هوية العميل" className="w-full h-40 object-cover rounded-xl border border-gray-200 dark:border-gray-700 bg-white" />
                </div>
              )}
            </div>
          )}

          {/* FEATURE: موافقة المدير/الدعم على جهاز أضافه فني */}
          {/* تصدير / مشاركة PDF */}
          {onExportPdf && (
            <button
              onClick={() => onExportPdf(d)}
              className="flex items-center justify-center gap-2 w-full py-2.5 rounded-xl text-sm font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors border border-gray-200 dark:border-gray-600"
            >
              <FileText size={15} /> مشاركة / حفظ بيانات الجهاز PDF
            </button>
          )}

          {canReview && d.approval_status === 'pending' && (
            <div className="flex gap-2 flex-wrap pt-2 border-t border-gray-100 dark:border-gray-700/50">
              <button
                onClick={onApprove}
                disabled={approvePending}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium bg-emerald-500 text-white hover:opacity-90 transition-opacity disabled:opacity-60"
              >
                <CheckCircle2 size={14} /> موافقة على الجهاز
              </button>
              <button
                onClick={onReject}
                disabled={rejectPending}
                className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium text-red-500 border border-red-200 dark:border-red-500/30 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors disabled:opacity-60"
              >
                <Ban size={14} /> رفض وحذف
              </button>
            </div>
          )}

          {/* Admin actions */}
          {isAdmin && d.approval_status !== 'pending' && (
            <div className="flex gap-2 flex-wrap pt-2 border-t border-gray-100 dark:border-gray-700/50">
              {/* FEATURE: قسم الصيانة — كل إجراءات المرشح/الإتمام/التصنيف المنزلي في مكان واحد */}
              <div className="w-full text-xs font-bold text-gray-500 dark:text-gray-400">إجراءات الجهاز</div>
              {(d.maintenance_candidate || d.maintenance_at) && (
                <div className="w-full flex items-center gap-1.5 text-xs font-bold text-amber-600 dark:text-amber-400">
                  <Wrench size={13} /> قسم الصيانة
                </div>
              )}
              {d.maintenance_candidate && (
                <>
                  <button
                    onClick={onConfirm}
                    disabled={confirming}
                    className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium bg-amber-500 text-white hover:opacity-90 transition-opacity disabled:opacity-60"
                  >
                    <Wrench size={14} /> تأكيد الصيانة
                  </button>
                  <button
                    onClick={() => onSetHome(d, true)}
                    disabled={homePending}
                    className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium bg-emerald-500 text-white hover:opacity-90 transition-opacity disabled:opacity-60"
                    title="مستثنى من الصيانة الميدانية — يختفي من قائمة المرشحين"
                  >
                    <Home size={14} /> تعيين منزلي
                  </button>
                  <button
                    onClick={onIgnore}
                    disabled={ignorePending}
                    className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium text-gray-600 border border-gray-200 dark:border-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors disabled:opacity-60"
                    title="تجاهل طلب الصيانة لهذا الانقطاع — تختفي الأزرار ويعودان عند انقطاع جديد، بدون تغيير حالة الاتصال"
                  >
                    <Ban size={14} /> تجاهل
                  </button>
                </>
              )}
              {d.maintenance_at && (
                <button
                  onClick={() => onResume(d)}
                  disabled={resumePending}
                  className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium bg-blue-500 text-white hover:opacity-90 transition-opacity disabled:opacity-60"
                  title="ينهي الصيانة ويجعل الجهاز متصلاً — أي انقطاع لاحق يعيد طلب تأكيد الصيانة أو التعيين المنزلي"
                >
                  <CheckCircle2 size={14} /> تحويل إلى نشط (إتمام الصيانة)
                </button>
              )}
              {d.is_home_device && !d.maintenance_candidate && (
                <button
                  onClick={() => onSetHome(d, false)}
                  disabled={homePending}
                  className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium text-emerald-600 border border-emerald-200 dark:border-emerald-500/30 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 transition-colors disabled:opacity-60"
                >
                  <Home size={14} /> إلغاء المنزلي
                </button>
              )}
              {isAdmin && (
                <button
                  onClick={() => onSetExternal(d, d.is_external_device !== true)}
                  disabled={externalPending}
                  className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium border transition-colors disabled:opacity-60 ${
                    d.is_external_device === true
                      ? 'text-gray-600 border-gray-200 dark:border-gray-500/30 hover:bg-gray-50 dark:hover:bg-gray-500/10'
                      : 'text-orange-600 border-orange-200 dark:border-orange-500/30 hover:bg-orange-50 dark:hover:bg-orange-500/10'
                  }`}
                  title={d.is_external_device === true ? 'إزالة تصنيف الجهاز الخارجي' : 'تعيين الجهاز كخارجي'}
                >
                  <MapPin size={14} /> {d.is_external_device === true ? 'إزالة الخارجي' : 'تعيين خارجي'}
                </button>
              )}
              <div className="w-full flex gap-2 pt-1">
                <button onClick={onEdit} className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium bg-primary text-white shadow-sm hover:opacity-90 active:scale-[0.98] transition">
                  <Pencil size={14} /> تعديل
                </button>
                <button onClick={onDelete} className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-medium text-red-500 border border-red-200 dark:border-red-500/30 shadow-sm hover:bg-red-50 dark:hover:bg-red-500/10 active:scale-[0.98] transition">
                  <Trash2 size={14} /> حذف
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default DeviceDetails
