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
  updateItem: (id, data) => api.put(`/warehouses/items/${id}`, data),
  voidMovement: (id, data) => api.post(`/warehouses/movements/${id}/void`, data),
  transferStock: (warehouseId, data) => api.post(`/warehouses/${warehouseId}/transfer`, data),
  createMovement: (warehouseId, data) => api.post(`/warehouses/${warehouseId}/movements`, data),
  getCategories: (params) => api.get('/warehouses/categories', { params }),
  createCategory: (data) => api.post('/warehouses/categories', data),
  updateCategory: (id, data) => api.put(`/warehouses/categories/${id}`, data),
  archiveCategory: (id) => api.delete(`/warehouses/categories/${id}`),
  getUnits: (params) => api.get('/warehouses/units', { params }),
  createUnit: (data) => api.post('/warehouses/units', data),
  updateUnit: (id, data) => api.put(`/warehouses/units/${id}`, data),
  archiveUnit: (id) => api.delete(`/warehouses/units/${id}`),
  getCustody: (params) => api.get('/warehouses/custody', { params }),
  issueCustody: (data) => api.post('/warehouses/custody', data),
  returnCustody: (id) => api.post(`/warehouses/custody/${id}/return`, {}),
}
