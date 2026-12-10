import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { devicesApi } from '../../services/devices.service'
import toast from 'react-hot-toast'

// FEATURE: تبويب النبض/Ping — تنفيذ نبض من الراوتر (Winbox-like)
// يدعم: ping IP/Host يدوي + اختيار الراوتر + ping جهاز موجود بالنظام
// ملاحظة: عند تعذر التحديد التلقائي للراوتر، يرجع الخادم needs_router_selection مع قائمة الراوترات.
export default function PingPanel() {
  const [target, setTarget] = useState('')
  const [deviceId, setDeviceId] = useState('')
  const [routerId, setRouterId] = useState('')
  const [count, setCount] = useState('60')
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const [selectionNeeded, setSelectionNeeded] = useState(false)
  const [pending, setPending] = useState(false)

  // قائمة الراوترات المتاحة للنبض (Admin/Support)
  const routersQuery = useQuery({
    queryKey: ['ping-routers'],
    queryFn: () => devicesApi.pingRouters(),
  })
  const routers = (routersQuery.data && Array.isArray(routersQuery.data.data)) ? routersQuery.data.data : []

  // قائمة الأجهزة للاختيار بالنبض (جهاز موجود بالنظام)
  const devicesQuery = useQuery({
    queryKey: ['devices', { page: 1, limit: 200, all: true }],
    queryFn: () => devicesApi.list({ page: 1, limit: 200 }),
  })
  const devices = (devicesQuery.data && Array.isArray(devicesQuery.data.data.items)) ? devicesQuery.data.data.items : []

  // عند عدم وجود راوتر محدد: الخادم يقرر تلقائياً (جهاز من discovery أو راوتر واحد فقط)
  const selectedDevice = devices.find((d) => Number(d.id) === Number(deviceId))

  const applyRouterToPayload = (payload) => {
    if (routerId) payload.router_id = Number(routerId)
    payload.count = Number(count) || 60
    return payload
  }

  const runManualPing = async () => {
    const t = String(target || '').trim()
    if (!t) {
      setError('الهدف مطلوب — أدخل IP أو اسم مضيف')
      return
    }
    setPending(true)
    setError(null)
    setResult(null)
    try {
      const payload = applyRouterToPayload({ target: t })
      const res = await devicesApi.pingTarget(payload)
      setResult(res && res.data ? res.data : null)
    } catch (err) {
      const data = err && err.response ? err.response.data : null
      if (data && data.needs_router_selection) {
        setSelectionNeeded(true)
        setError(data.error || 'تعذر تحديد الراوتر تلقائياً — اختر الراوتر')
      } else {
        setError((data && data.error) || 'فشل تنفيذ النبض')
      }
    } finally {
      setPending(false)
    }
  }

  const runDevicePing = async () => {
    if (!deviceId || !selectedDevice) {
      setError('اختر جهازاً من القائمة')
      return
    }
    setPending(true)
    setError(null)
    setResult(null)
    try {
      // pingDevice يستخدم IP الجهاز كهدف تلقائياً؛ يمكن إضافة router_id/count فقط
      const withRouter = {}
      if (routerId) withRouter.router_id = Number(routerId)
      withRouter.count = Number(count) || 60
      const res = await devicesApi.pingDevice(deviceId, withRouter)
      setResult(res && res.data ? res.data : null)
    } catch (err) {
      const data = err && err.response ? err.response.data : null
      if (data && data.needs_router_selection) {
        setSelectionNeeded(true)
        setError(data.error || 'تعذر تحديد الراوتر تلقائياً — اختر الراوتر')
      } else {
        setError((data && data.error) || 'فشل تنفيذ النبض')
      }
    } finally {
      setPending(false)
    }
  }

  const handleDeviceChange = (value) => {
    setDeviceId(value)
    setTarget('')
    if (!value) setResult(null)
  }

  const displayResult = (r) => {
    if (!r) return null
    return (
      <div className="space-y-1 text-sm" data-testid="ping-result">
        <div className="font-bold text-gray-900 dark:text-white">
          {r.reachable || r.ok ? 'الهدف يستجيب للنبض (Ping)' : 'لا يوجد رد من الهدف'}
        </div>
        <div className="text-gray-600 dark:text-gray-300">الهدف: {r.target || '—'}</div>
        {r.router_name ? <div className="text-gray-600 dark:text-gray-300">الراوتر: {r.router_name}{r.router_ip ? ` (${r.router_ip})` : ''}</div> : null}
        <div className="text-gray-600 dark:text-gray-300">الإرسال: {r.sent ?? '—'} · الاستجابة: {r.received ?? '—'} · فقدان: <span className={(Number(r.packet_loss_pct) || 0) > 0 ? 'text-red-600 font-bold' : 'text-emerald-600 font-bold'}>{r.packet_loss_pct ?? '—'}%</span></div>
        {r.count_used != null ? <div className="text-gray-600 dark:text-gray-300">عدد الحزم: {r.count_used}</div> : null}
        {r.avg_ms != null ? <div className="text-gray-600 dark:text-gray-300">متوسط RTT: {r.avg_ms} ms</div> : null}
        {r.min_ms != null ? <div className="text-gray-600 dark:text-gray-300">أدنى RTT: {r.min_ms} ms</div> : null}
        {r.max_ms != null ? <div className="text-gray-600 dark:text-gray-300">أعلى RTT: {r.max_ms} ms</div> : null}
      </div>
    )
  }

  return (
    <div className="card p-4 space-y-4" data-testid="ping-panel">
      <div>
        <h2 className="text-lg font-bold text-gray-900 dark:text-white">نبض / Ping</h2>
        <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
          تنفيذ نبض من الراوتر (Winbox-like) — يمكن لكل ping أن يستخدم الراوتر المحدد أو التلقائي
        </p>
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-400 px-3 py-2 text-sm" role="alert">
          {error}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="flex flex-col gap-1 text-sm text-gray-700 dark:text-gray-300">
          <span>جهاز (اختياري)</span>
          <select
            value={deviceId}
            onChange={(e) => handleDeviceChange(e.target.value)}
            className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 px-2 py-1.5"
          >
            <option value="">يدوي (IP/Host)</option>
            {devices.map((d) => (
              <option key={d.id} value={d.id}>{d.name}{d.ip_address ? ` (${d.ip_address})` : ''}</option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-sm text-gray-700 dark:text-gray-300">
          <span>الهدف (IP أو اسم مضيف)</span>
          <input
            type="text"
            value={deviceId ? '' : target}
            onChange={(e) => setTarget(e.target.value)}
            disabled={!!deviceId}
            placeholder="مثال: 192.168.1.1 أو myhost.local"
            className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 px-2 py-1.5"
          />
        </label>

        <label className="flex flex-col gap-1 text-sm text-gray-700 dark:text-gray-300">
          <span>الراوتر</span>
          <select
            value={routerId}
            onChange={(e) => setRouterId(e.target.value)}
            className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 px-2 py-1.5"
          >
            <option value="">تلقائي (Auto)</option>
            {routers.map((r) => (
              <option key={r.id} value={r.id}>{r.name}{r.ip_address ? ` (${r.ip_address})` : ''}</option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-sm text-gray-700 dark:text-gray-300">
          <span>مدة/دقة النبض</span>
          <select
            value={count}
            onChange={(e) => setCount(e.target.value)}
            className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 px-2 py-1.5"
          >
            <option value="30">30 حزمة (~30 ثانية)</option>
            <option value="60">60 حزمة (~دقيقة) - موصى به</option>
            <option value="120">120 حزمة (~دقيقتين)</option>
            <option value="300">300 حزمة (~5 دقائق) - أدق</option>
          </select>
        </label>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={deviceId ? runDevicePing : runManualPing}
          disabled={pending}
          className="px-4 py-2 rounded-xl bg-primary text-white text-sm font-bold hover:bg-primary-dark disabled:opacity-60 transition-colors"
        >
          {pending ? 'جارٍ النبض...' : 'نبض / Ping'}
        </button>
        {selectionNeeded && (
          <span className="text-xs text-amber-600 dark:text-amber-400">
            تعذر تحديد الراوتر تلقائياً — اختر الراوتر أعلاه ثم أعد النبض
          </span>
        )}
      </div>

      {result && displayResult(result)}

      {routers.length === 0 && (
        <p className="text-xs text-amber-600 dark:text-amber-400">
          لا توجد راوترات MikroTik مرتبطة — ربط راوتر أولاً لتتمكن من تنفيذ النبض
        </p>
      )}
    </div>
  )
}
