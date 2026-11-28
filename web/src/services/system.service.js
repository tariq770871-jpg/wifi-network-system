import api from './api'

export const systemApi = {
  // فحص خفيف للإعدادات: حجم سجل الأخطاء + حالة المزامنة (مقتطف محدود فقط)
  health: () => api.get('/system/health'),
}
