// Web Vitals قياسات الأداء الفعلية (LCP/CLS/INP/FCP/TTFB)
// --------------------------------------------------------
// تُرسل إلى نقطة القياسات في الخادم (POST /api/telemetry/vitals) بمجرد توفر
// جلسة مسجّلة (كوكي HttpOnly) — fetch مع keepalive حتى لا تضيع عند إغلاق التبويب،
// وcredentials ليرسل كوكي الجلسة. بدون جلسة (صفحة الدخول) تُتخطى لقبول الخادم المصادقة فقط.
// نفس المقياس قد يُبلَّغ عدة مرات بنفس id — الخادم يحدّث الصف نفسه (upsert).
// يمكن تجاوز المسار عبر VITE_VITALS_ENDPOINT (نشر منفصل مثلاً).
import { onLCP, onCLS, onINP, onFCP, onTTFB } from 'web-vitals'

const REPORT_VITALS = import.meta.env.VITE_VITALS_ENDPOINT || '/api/telemetry/vitals'

function hasSession() {
  try {
    return !!(localStorage.getItem('user') || sessionStorage.getItem('user'))
  } catch {
    return false
  }
}

function report(metric) {
  const payload = {
    name: metric.name,
    value: Math.round(metric.name === 'CLS' ? metric.value * 1000 : metric.value),
    id: metric.id,
    page: window.location.pathname,
    ts: Date.now(),
  }
  if (import.meta.env.DEV) {
    // eslint-disable-next-line no-console
    console.info(`[vitals] ${metric.name}: ${payload.value}`)
  }
  if (!hasSession()) return
  try {
    fetch(REPORT_VITALS, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      credentials: 'include',
      keepalive: true,
    }).catch(() => { /* القياس لا يجب أن يزعج المستخدم أبداً */ })
  } catch { /* تجاهل */ }
}

export function initVitals() {
  try {
    onLCP(report)
    onCLS(report)
    onINP(report)
    onFCP(report)
    onTTFB(report)
  } catch { /* متصفحات قديمة */ }
}
