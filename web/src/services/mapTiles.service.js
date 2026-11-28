import api from './api'

export const mapTilesApi = {
  getStatus: () => api.get('/map-tiles/status'),
  cacheArea: (data) => api.post('/map-tiles/cache-area', data),
  cacheAll: () => api.post('/map-tiles/cache-all'),
}
