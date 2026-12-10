import L from '../../lib/leaflet-setup'

const TYPE_LABELS = {
  router: 'راوتر', switch: 'سويتش', access_point: 'نقطة وصول', antenna: 'هوائي', other: 'أخرى',
}
const DEVICE_STATUS = {
  online: { label: 'متصل', color: '#16A34A' },
  offline: { label: 'غير متصل', color: '#6B7280' },
  maintenance: { label: 'صيانة', color: '#F59E0B' },
}
const SOURCE_LABELS = { gps: 'GPS', manual: 'يدوي', mikrotik: 'MikroTik', suggestion: 'مقترح معتمد' }

// رمز WiFi داخل علامة الجهاز (نفس أيقونة الشبكة في الهوية)
const WIFI_SVG = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.55a11 11 0 0 1 14.08 0M1.42 9a16 16 0 0 1 21.16 0M8.53 16.11a6 6 0 0 1 6.95 0M12 20h.01"/></svg>`

/** علامة الجهاز — لونها يتبع حالة الاتصال */
const deviceIcon = (status) => L.divIcon({
  html: `<div style="width:26px;height:26px;border-radius:8px;background:${DEVICE_STATUS[status]?.color || '#6B7280'};border:2px solid white;box-shadow:0 2px 8px rgba(0,0,0,0.35);display:flex;align-items:center;justify-content:center;">${WIFI_SVG}</div>`,
  iconSize: [26, 26],
  iconAnchor: [13, 13],
  className: 'device-marker',
})

const pointIcon = (color, badge = '') => L.divIcon({
  html: `<div style="width:22px;height:22px;background:${color};border:3px solid white;border-radius:50%;box-shadow:0 2px 8px ${color}66;display:flex;align-items:center;justify-content:center;color:white;font-size:13px;font-weight:900;line-height:1;">${badge}</div>`,
  iconSize: [28, 28],
  iconAnchor: [14, 14],
  className: '',
})

const approvedPointIcon = pointIcon('#16A34A')
const pendingPointIcon = pointIcon('#F59E0B', '?')
// مقترح الإحداثية لجهاز: دبوس أزرق بعلامة استفهام — يختلف عن نقاط الخريطة المعلّقة
const suggestionPointIcon = pointIcon('#1976D2', '?')

// دبوس أحمر مؤقت لموضع النقطة الجديدة قبل الحفظ
const newPointIcon = L.divIcon({
  html: `<div style="width:20px;height:20px;background:#DC2626;border:3px solid white;border-radius:50%;box-shadow:0 2px 8px rgba(220,38,38,0.5);"></div>`,
  iconSize: [26, 26],
  iconAnchor: [13, 13],
  className: '',
})

export { TYPE_LABELS, DEVICE_STATUS, SOURCE_LABELS, WIFI_SVG, deviceIcon, pointIcon, approvedPointIcon, pendingPointIcon, suggestionPointIcon, newPointIcon }
