import axios from 'axios'
import { reportSuccess, reportNetworkError, startConnectionMonitor } from '../hooks/useConnectionStatus'

// FEATURE: مراقبة الاتصال تعمل من أول طلب API — لا حاجة لتفعيلها من واجهة معينة
startConnectionMonitor()

const API_URL = import.meta.env.VITE_API_URL || '/api'

// SECURITY: التوكن لا يُخزن في JS إطلاقاً — كوكي HttpOnly يضبطه الخادم تلقائياً
// (محصّن ضد سرقة XSS). نحفظ فقط بيانات العرض غير الحساسة (الاسم/الدور).
function clearAuth() {
  localStorage.removeItem('user')
  localStorage.removeItem('saved_username')
  sessionStorage.removeItem('user')
}

const api = axios.create({
  baseURL: API_URL,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 15000,
  // إرسال/استقبال كوكي الجلسة مع كل طلب (نفس الموقع عبر Vite proxy، وعبر النطاق مع CORS صريح)
  withCredentials: true,
})

// FEATURE: قياس زمن كل طلب لتحديد اتصال بطيء/مقطوع بدل شاشة فارغة مبهِمة
api.interceptors.request.use((config) => {
  config.connectionStartedAt = Date.now()
  return config
})

api.interceptors.response.use(
  (response) => {
    reportSuccess(Date.now() - (response.config?.connectionStartedAt || Date.now()))
    return response.data
  },
  (error) => {
    const elapsed = Date.now() - (error.config?.connectionStartedAt || Date.now())
    if (error.response) reportSuccess(elapsed)
    else reportNetworkError()
    if (error.response?.status === 401 && !window.location.pathname.startsWith('/login')) {
      clearAuth()
      window.location.href = '/login'
    }
    return Promise.reject(error)
  }
)

export default api
