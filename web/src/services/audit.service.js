import api from './api'

export const auditApi = {
  // GET /audit-logs — قائمة تدقيق مرقمة (مدير فقط)
  getAll: (params = {}) => api.get('/audit-logs', { params }),
  getById: (id) => api.get(`/audit-logs/${id}`),
}
