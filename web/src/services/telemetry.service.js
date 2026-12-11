import api from './api'

export const telemetryApi = {
  // GET /telemetry/vitals — تجميع قياسات أداء الواجهة (مدير فقط)
  getVitals: (params = {}) => api.get('/telemetry/vitals', { params }),
}
