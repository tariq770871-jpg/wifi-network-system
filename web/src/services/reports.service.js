import api from './api'

export const reportsApi = {
  getDashboard: (params) => api.get('/reports/dashboard', { params }),
  getTechnicians: (params) => api.get('/reports/technicians', { params }),
}
