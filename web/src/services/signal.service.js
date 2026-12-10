import api from './api'

export const signalApi = {
  // تسجيل قراءة إشارة ميدانية (GPS + dBm)
  recordReading: (data) => api.post('/signal/readings', data),
  // تجميع حراري شبكي للخريطة
  getHeatmap: (params = {}) => api.get('/signal/heatmap', { params }),
  // إحصائيات التغطية العامة
  getCoverage: () => api.get('/signal/coverage'),
}
