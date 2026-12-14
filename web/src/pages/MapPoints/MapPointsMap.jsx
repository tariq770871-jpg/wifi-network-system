import { useEffect, useRef } from 'react'
import { MapContainer, Marker, Popup, CircleMarker, useMap, useMapEvents } from 'react-leaflet'
import { Check, X, Pencil, Trash2, Router, Loader2 } from 'lucide-react'
import { LocateControl, LayerToggle, FullscreenControl, AddDeviceControl, MapViewportSaver } from '../../components/MapControls'
import { DEVICE_STATUS, TYPE_LABELS, SOURCE_LABELS, deviceIcon, approvedPointIcon, pendingPointIcon, suggestionPointIcon, newPointIcon } from './mapPointIcons'
import { formatDate } from '../../utils/formatDate'

/** يلتقط النقر على الخريطة أثناء وضع الإضافة */
function MapClickCatcher({ active, onSelect }) {
  useMapEvents({
    click: (e) => {
      if (active) onSelect({ lat: e.latlng.lat, lng: e.latlng.lng })
    },
  })
  return null
}

/** لون خلية الحرارة حسب متوسط الإشارة */
function heatColor(dbm) {
  const v = Number(dbm)
  if (v >= -60) return '#16A34A'
  if (v >= -70) return '#F59E0B'
  return '#DC2626'
}

/** علامة جهاز على الخريطة — popup بتفاصيل الجهاز + فتح تبويب الأجهزة، وتحليق تلقائي عند focusDeviceId */
function DeviceMarker({ device: d, focused, canEdit, onEdit, onDelete }) {
  const map = useMap()
  const markerRef = useRef(null)

  useEffect(() => {
    if (focused && markerRef.current) {
      map.flyTo([d.location_lat, d.location_lng], Math.max(map.getZoom(), 16), { duration: 1 })
      setTimeout(() => markerRef.current?.openPopup(), 1050)
    }
  }, [focused, map, d])

  const st = DEVICE_STATUS[d.status] || DEVICE_STATUS.offline
  return (
    <Marker
      position={[d.location_lat, d.location_lng]}
      icon={deviceIcon(d.status)}
      ref={markerRef}
      zIndexOffset={500}
    >
      <Popup>
        <div className="text-right min-w-[200px]" dir="rtl">
          <div className="flex items-center gap-1.5 font-bold text-sm text-gray-800">
            <Router size={14} className="text-blue-600 flex-shrink-0" />
            <span>{d.name}</span>
            {/* FEATURE: شارة «جديد» من أول ظهور وتبقى 7 أيام */}
            {d.is_new && (
              <span
                title={d.new_until ? `جديد حتى ${formatDate(d.new_until)}` : 'جديد — أول ظهور خلال 7 أيام'}
                className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-blue-600 text-white"
              >
                جديد
              </span>
            )}
            {/* إشارة المنزلي تظهر مع كل الحالات (متصل/غير متصل/صيانة) */}
            {d.is_home_device && (
              <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/20">منزلي</span>
            )}
            {d.maintenance_at && (
              <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-amber-50 text-amber-700 ring-1 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/20">صيانة</span>
            )}
          </div>
          <div className="text-xs text-gray-500 mt-1.5">
            {TYPE_LABELS[d.device_type] || d.device_type}{d.model ? ` · ${d.model}` : ''}
            {' — '}<span style={{ color: st.color }} className="font-bold">{st.label}</span>
          </div>
          {d.ip_address && (
            <div className="text-xs text-gray-500 mt-0.5 font-mono" dir="ltr">{d.ip_address}</div>
          )}
          {d.coordinate_source && (
            <div className="text-[10px] text-gray-400 mt-1">
              موقع: {SOURCE_LABELS[d.coordinate_source]}{d.gps_accuracy != null ? ` ±${Math.round(d.gps_accuracy)}م` : ''}
            </div>
          )}
          <div className="text-[10px] text-gray-400 font-mono" dir="ltr">
            {d.location_lat?.toFixed(5)}, {d.location_lng?.toFixed(5)}
          </div>
          {canEdit && (
            <div className="flex gap-2 mt-2">
              <button
                onClick={() => onEdit(d)}
                className="flex items-center gap-1 bg-blue-600 text-white px-2.5 py-1 rounded-lg text-[11px] font-medium hover:bg-blue-700"
              >
                <Pencil size={11} /> تعديل الإحداثية
              </button>
              <button
                onClick={() => onDelete(d)}
                className="flex items-center gap-1 bg-red-500 text-white px-2.5 py-1 rounded-lg text-[11px] font-medium hover:bg-red-600"
              >
                <Trash2 size={11} /> حذف
              </button>
            </div>
          )}
          <button
            onClick={() => window.__openDeviceDetails?.(d.id)}
            className="mt-2 w-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-lg py-1.5 transition-colors"
          >
            فتح تفاصيل الجهاز في تبويب الأجهزة
          </button>
        </div>
      </Popup>
    </Marker>
  )
}

export default function MapPointsMap({ startupView, addMode, newPoint, setNewPoint, devices, approvedPoints, pendingPoints, showDevices, showApproved, showPending, focusedDeviceId, canCreateDevice, canReview, canModifyPoint, reviewMutation, onEditDevice, onDeleteDeviceCoords, onEditPoint, onDeletePointCoords, signalCaptureActive, onSignalPoint, showHeatmap, heatCells, coverage }) {
  return (
    <>
{/* Map */}
        <div className="card overflow-hidden h-[420px] sm:h-[500px] relative">
          {addMode && (
            <div className="absolute top-2 left-1/2 -translate-x-1/2 z-20 bg-amber-500 text-white text-xs font-medium px-3 py-1.5 rounded-lg shadow-lg whitespace-nowrap">
              {newPoint ? 'أكمل البيانات في النموذج' : 'انقر على الخريطة في موضع النقطة أو الجهاز الجديد'}
            </div>
          )}
          {!startupView ? (
            <div className="h-full w-full flex items-center justify-center gap-2 text-sm text-gray-500 dark:text-gray-400">
              <Loader2 size={16} className="animate-spin" /> جارٍ تجهيز الخريطة...
            </div>
          ) : (
          <MapContainer center={startupView.center} zoom={startupView.zoom} className="z-10 h-full w-full">
            <MapViewportSaver />
            <MapClickCatcher active={(addMode && !newPoint) || signalCaptureActive} onSelect={signalCaptureActive && !addMode ? onSignalPoint : setNewPoint} />
            <LocateControl />
            <FullscreenControl />
            <AddDeviceControl />
            <LayerToggle>
              {/* دليل العلامات — يظهر داخل درج الخريطة القابل للفتح/الإغلاق */}
              <div className="flex items-center gap-2 text-[11px] text-gray-600 dark:text-gray-300">
                <span className="w-3 h-3 rounded flex-shrink-0 bg-success" /> جهاز متصل
              </div>
              <div className="flex items-center gap-2 text-[11px] text-gray-600 dark:text-gray-300">
                <span className="w-3 h-3 rounded flex-shrink-0 bg-gray-500" /> جهاز غير متصل
              </div>
              <div className="flex items-center gap-2 text-[11px] text-gray-600 dark:text-gray-300">
                <span className="w-3 h-3 rounded flex-shrink-0 bg-warning" /> جهاز بصيانة
              </div>
              <div className="flex items-center gap-2 text-[11px] text-gray-600 dark:text-gray-300">
                <span className="w-3 h-3 rounded-full flex-shrink-0 bg-warning" /> نقطة بانتظار (?)
              </div>
              <div className="flex items-center gap-2 text-[11px] text-gray-600 dark:text-gray-300">
                <span className="w-3 h-3 rounded-full flex-shrink-0 bg-primary" /> مقترح إحداثية لجهاز (?)
              </div>
              <div className="flex items-center gap-2 text-[11px] text-gray-600 dark:text-gray-300">
                <span className="w-3 h-3 rounded-full flex-shrink-0 bg-success" /> نقطة معتمدة
              </div>
              <div className="flex items-center gap-2 text-[11px] text-gray-600 dark:text-gray-300">
                <span className="w-3 h-3 rounded bg-emerald-100 ring-1 ring-emerald-600/30 flex-shrink-0" /> جهاز منزلي (مستثنى من الصيانة)
              </div>
              {showHeatmap && (
                <>
                  <div className="flex items-center gap-2 text-[11px] text-gray-600 dark:text-gray-300">
                    <span className="w-3 h-3 rounded-full flex-shrink-0 bg-success" /> إشارة قوية (أعلى من ‎-60)
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-gray-600 dark:text-gray-300">
                    <span className="w-3 h-3 rounded-full flex-shrink-0 bg-warning" /> إشارة متوسطة (‎-70 .. ‎-60)
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-gray-600 dark:text-gray-300">
                    <span className="w-3 h-3 rounded-full flex-shrink-0 bg-danger" /> إشارة ضعيفة (أدنى من ‎-70)
                  </div>
                  {coverage && (
                    <div className="text-[10px] text-gray-400 dark:text-gray-500 pt-1 tnum">
                      إجمالي القراءات: {coverage.total_readings} · المتوسط: {coverage.avg_dbm} dBm
                    </div>
                  )}
                </>
              )}
            </LayerToggle>
            {newPoint && <Marker position={[newPoint.lat, newPoint.lng]} icon={newPointIcon} />}
            {/* طبقة الحرارة — قراءات إشارة مجمّعة شبكياً */}
            {showHeatmap && (heatCells || []).map((cell, i) => (
              <CircleMarker
                key={`heat-${i}`}
                center={[Number(cell.cell_lat), Number(cell.cell_lng)]}
                radius={110}
                pathOptions={{ color: heatColor(cell.avg_dbm), fillColor: heatColor(cell.avg_dbm), fillOpacity: 0.45, weight: 1 }}
              >
                <Popup>
                  <div className="text-right min-w-[150px]" dir="rtl">
                    <div className="font-bold text-sm tnum" dir="ltr">{cell.avg_dbm} dBm</div>
                    <div className="text-xs text-gray-500 mt-1">قراءات: <span className="tnum">{cell.readings}</span> · أضعف: <span className="tnum">{cell.min_dbm}</span></div>
                  </div>
                </Popup>
              </CircleMarker>
            ))}
            {/* الأجهزة — مزامنة حية مع تبويب الأجهزة */}
            {showDevices && devices.map(d => (
              <DeviceMarker
                key={`dev-${d.id}`}
                device={d}
                focused={focusedDeviceId != null && String(d.id) === String(focusedDeviceId)}
                canEdit={canCreateDevice}
                onEdit={onEditDevice}
                onDelete={onDeleteDeviceCoords}
              />
            ))}
            {/* النقاط المعتمدة */}
            {showApproved && approvedPoints.filter(p => p.location_lat && p.location_lng).map(p => (
              <Marker key={p.id} position={[p.location_lat, p.location_lng]} icon={approvedPointIcon}>
                <Popup>
                  <div className="text-right min-w-[150px]" dir="rtl">
                    <div className="font-bold text-sm">{p.name}</div>
                    {p.note && <div className="text-xs text-gray-500 mt-1">{p.note}</div>}
                    <div className="text-[10px] text-emerald-600 mt-1">نقطة معتمدة ✓</div>
                    {canReview && (
                      <div className="flex gap-2 mt-2">
                        <button
                          onClick={() => onEditPoint(p)}
                          className="flex items-center gap-1 bg-blue-600 text-white px-2.5 py-1 rounded-lg text-[11px] font-medium hover:bg-blue-700"
                        >
                          <Pencil size={11} /> تعديل
                        </button>
                        <button
                          onClick={() => onDeletePointCoords(p)}
                          className="flex items-center gap-1 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200 px-2.5 py-1 rounded-lg text-[11px] font-medium"
                        >
                          <Trash2 size={11} /> حذف
                        </button>
                      </div>
                    )}
                  </div>
                </Popup>
              </Marker>
            ))}
            {/* النقاط بانتظار المراجعة */}
            {showPending && pendingPoints.filter(p => p.location_lat && p.location_lng).map(p => (
              <Marker
                key={`pend-${p.id}`}
                position={[p.location_lat, p.location_lng]}
                icon={p.device_id ? suggestionPointIcon : pendingPointIcon}
                zIndexOffset={700}
              >
                <Popup>
                  <div className="text-right min-w-[170px]" dir="rtl">
                    <div className="font-bold text-sm">{p.name}</div>
                    {p.device_id && (
                      <div className="text-xs text-blue-600 mt-1">مقترح إحداثية للجهاز: {p.device_name || `#${p.device_id}`}</div>
                    )}
                    {p.note && <div className="text-xs text-gray-500 mt-1">{p.note}</div>}
                    <div className="text-[10px] text-amber-600 mt-1">بانتظار موافقة جهة مخوّلة</div>
                    {canReview && (
                      <div className="flex gap-2 mt-2">
                        <button
                          onClick={() => reviewMutation.mutate({ id: p.id, status: 'approved' })}
                          className="flex items-center gap-1 bg-emerald-500 text-white px-2.5 py-1 rounded-lg text-[11px] font-medium hover:bg-emerald-600"
                        >
                          <Check size={11} /> موافقة
                        </button>
                        <button
                          onClick={() => reviewMutation.mutate({ id: p.id, status: 'rejected' })}
                          className="flex items-center gap-1 bg-red-500 text-white px-2.5 py-1 rounded-lg text-[11px] font-medium hover:bg-red-600"
                        >
                          <X size={11} /> رفض
                        </button>
                      </div>
                    )}
                    {canModifyPoint(p) && (
                      <div className="flex gap-2 mt-2">
                        <button
                          onClick={() => onEditPoint(p)}
                          className="flex items-center gap-1 bg-blue-600 text-white px-2.5 py-1 rounded-lg text-[11px] font-medium hover:bg-blue-700"
                        >
                          <Pencil size={11} /> تعديل
                        </button>
                        <button
                          onClick={() => onDeletePointCoords(p)}
                          className="flex items-center gap-1 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200 px-2.5 py-1 rounded-lg text-[11px] font-medium"
                        >
                          <Trash2 size={11} /> حذف
                        </button>
                      </div>
                    )}
                  </div>
                </Popup>
              </Marker>
            ))}
          </MapContainer>
          )}
        </div>
    </>
  )
}
