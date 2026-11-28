import api from './api'

export const trackingApi = {
  // FEATURE: شبكة المبدّل العام تُرسل للخادم لتصفية الفنيين الظاهرين على الخريطة
  getLive: (siteId) => api.get('/tracking/live', { params: siteId ? { site_id: siteId } : {} }),
  getPath: (userId, from, to) => api.get(`/tracking/path/${userId}`, { params: { from, to } }),
  getSignalReadings: (params) => api.get('/tracking/signal', { params }),
  // حالة تتبع المستخدم الحالي (can_track + سبب المنع بدقة)
  getStatus: () => api.get('/tracking/status'),
  // تسجيل موقع (يُستخدم من صفحة التتبع — الأخطاء تُعاد للمستدعي لعرضها)
  logLocation: (payload) => api.post('/tracking/log', payload),
}
