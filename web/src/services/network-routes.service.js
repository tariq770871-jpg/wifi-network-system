import api from './api'

// FEATURE: مسارات الشبكة — عتبة السقوط، جهاز الارتكاز، التأكيد وسجل التنبيهات
export const networkRoutesApi = {
  getAll: (params) => api.get('/network-routes', { params }),
  getById: (id) => api.get(`/network-routes/${id}`),
  getAlerts: (id, limit = 50) => api.get(`/network-routes/${id}/alerts`, { params: { limit } }),
  create: (data) => api.post('/network-routes', data),
  update: (id, data) => api.put(`/network-routes/${id}`, data),
  delete: (id) => api.delete(`/network-routes/${id}`),
  evaluate: (routeId) => api.post('/network-routes/evaluate', routeId ? { route_id: routeId } : {}),
}
