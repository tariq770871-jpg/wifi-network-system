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
  // إرسال/استقبال كوكي الجلسة مع كل طلب (نفس الموقع عبر Vite proxy، وعبر النطاق مع CORS صريح)
  withCredentials: true,
})

// مهلات منفصلة بحسب نوع المسار (بند 17): مصادقة وقراءات خفيفة 15ث، تقارير ولوحة قيادة 30ث،
// عمليات إدارية (تعديلات) 45ث — والمهلات الصريحة لكل طلب (مثل ping ‏360ث) تُحترم دائماً.
const TIMEOUT_MS = { auth: 15000, read: 15000, report: 30000, admin: 45000 }

function timeoutForConfig(config) {
  if (config.timeout && config.timeout !== TIMEOUT_MS.admin) return config.timeout
  const url = config.url || ''
  const method = (config.method || 'get').toLowerCase()
  if (url.includes('/ping')) return 360000
  if (url.includes('/auth/')) return TIMEOUT_MS.auth
  if (url.includes('/reports/')) return TIMEOUT_MS.report
  if (method !== 'get') return TIMEOUT_MS.admin
  return TIMEOUT_MS.read
}

// FEATURE: قياس زمن كل طلب لتحديد اتصال بطيء/مقطوع بدل شاشة فارغة مبهِمة
api.interceptors.request.use((config) => {
  config.connectionStartedAt = Date.now()
  config.timeout = timeoutForConfig(config)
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
