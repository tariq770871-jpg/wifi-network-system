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
  // FEATURE: الفروع (مسار ← فرع) — POST /api/network-routes/branches (كانت مفقودة فانهارت كل شاشات الفروع)
  listBranches: (params) => api.get('/network-routes/branches', { params }),
  createBranch: (data) => api.post('/network-routes/branches', data),
  updateBranch: (id, data) => api.put(`/network-routes/branches/${id}`, data),
  deleteBranch: (id) => api.delete(`/network-routes/branches/${id}`),
}
