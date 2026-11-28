import api from './api'

/** تحويل المفتاح العام (base64URL) إلى Uint8Array المطلوب من Push API */
function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(base64)
  return Uint8Array.from(raw, (ch) => ch.charCodeAt(0))
}

export const pushService = {
  supported() {
    return typeof window !== 'undefined'
      && 'Notification' in window
      && 'serviceWorker' in navigator
      && 'PushManager' in window
  },

  permission() {
    return this.supported() ? Notification.permission : 'unsupported'
  },

  async getRegistration() {
    const existing = await navigator.serviceWorker.getRegistration()
    return existing || navigator.serviceWorker.register('/sw.js')
  },

  async isSubscribed() {
    if (!this.supported()) return false
    const reg = await this.getRegistration()
    return !!(await reg.pushManager.getSubscription())
  },

  /** طلب الإذن + الاشتراك + حفظ الاشتراك في قاعدة البيانات */
  async enable() {
    if (!this.supported()) throw new Error('متصفحك لا يدعم إشعارات التطبيق')
    if (Notification.permission === 'denied') {
      throw new Error('الإذن مرفوض من إعدادات المتصفح — فعّله من إعدادات الموقع ثم حاول مرة أخرى')
    }
    const permission = Notification.permission === 'granted'
      ? 'granted'
      : await Notification.requestPermission()
    if (permission !== 'granted') throw new Error('لم يتم منح إذن الإشعارات — اسمح بالإشعارات لهذا الموقع من إعدادات المتصفح ثم حاول مرة أخرى')

    const response = await api.get('/push/public-key')
    //Interceptor يُعيد response.data، والمفتاح داخل data — ندعم الشكلين لضمان التوافق
    const publicKey = response?.data?.publicKey || response?.publicKey
    if (!publicKey) throw new Error('الخادم لم يفعّل الإشعارات بعد')

    const reg = await this.getRegistration()
    let subscription = await reg.pushManager.getSubscription()
    if (!subscription) {
      subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      })
    }
    const plain = subscription.toJSON()
    await api.post('/push/subscribe', {
      subscription: { endpoint: plain.endpoint, keys: plain.keys },
      device_label: navigator.userAgent.slice(0, 120),
    })
    return true
  },

  /** إيقاف الإشعارات على هذا الجهاز وحذف الاشتراك من قاعدة البيانات */
  async disable() {
    if (!this.supported()) return false
    const reg = await this.getRegistration()
    const subscription = await reg.pushManager.getSubscription()
    if (subscription) {
      await api.post('/push/unsubscribe', { endpoint: subscription.endpoint }).catch(() => {})
      await subscription.unsubscribe().catch(() => {})
    } else {
      await api.post('/push/unsubscribe', {}).catch(() => {})
    }
    return true
  },
}

export default pushService
