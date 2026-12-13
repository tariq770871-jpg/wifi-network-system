import api from './api'

export const reportsApi = {
  getDashboard: (params) => api.get('/reports/dashboard', { params }),
  getTechnicians: (params) => api.get('/reports/technicians', { params }),
  getTechnicianWorkload: (params) => api.get('/reports/technician-workload', { params }),
  getBuilder: (params) => api.get('/reports/builder', { params }),
  getDisconnectTimeline: (params) => api.get('/reports/disconnect-timeline', { params }),
  // التقارير المجدولة (توليد خادمي دوري)
  listScheduled: () => api.get('/reports/scheduled'),
  createScheduled: (data) => api.post('/reports/scheduled', data),
  updateScheduled: (id, data) => api.put(`/reports/scheduled/${id}`, data),
  deleteScheduled: (id) => api.delete(`/reports/scheduled/${id}`),
  runScheduled: (id) => api.post(`/reports/scheduled/${id}/run`, {}),
  getScheduledResult: (id) => api.get(`/reports/scheduled/${id}/result`),
}
