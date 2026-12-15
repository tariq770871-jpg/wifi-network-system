import api from './api'

// FEATURE: المخازن والجرد — خدمات الواجهة للمخازن والأصناف والحركات
export const warehousesApi = {
  getAll: (params) => api.get('/warehouses', { params }),
  getById: (id) => api.get(`/warehouses/${id}`),
  create: (data) => api.post('/warehouses', data),
  update: (id, data) => api.put(`/warehouses/${id}`, data),
  delete: (id) => api.delete(`/warehouses/${id}`),
  getItems: (params) => api.get('/warehouses/items', { params }),
  createItem: (data) => api.post('/warehouses/items', data),
  createMovement: (warehouseId, data) => api.post(`/warehouses/${warehouseId}/movements`, data),
}
