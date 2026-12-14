import { useState, useRef, useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { devicesApi } from '../../services/devices.service'
import toast from 'react-hot-toast'
import { formatTime } from '../../utils/formatDate'

// FEATURE: تبويب النبض/Ping — تنفيذ نبض من الراوتر (Winbox-like)
// يدعم: ping يدوي/جهاز + اختيار راوتر + مدة/دقة + مراقبة مستمرة (سجل/إيقاف يدوي)
export default function PingPanel() {
  const [target, setTarget] = useState('')
  const [deviceId, setDeviceId] = useState('')
  const [routerId, setRouterId] = useState('')
  const [count, setCount] = useState('60')
  const [mode, setMode] = useState('single') // single | continuous
  const [intervalSec, setIntervalSec] = useState('10')
  const [monitorRunning, setMonitorRunning] = useState(false)
  const [monitorLog, setMonitorLog] = useState([])
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const [selectionNeeded, setSelectionNeeded] = useState(false)
  const [pending, setPending] = useState(false)
  const stopRef = useRef(false)

  useEffect(() => () => { stopRef.current = true }, [])

  const routersQuery = useQuery({
    queryKey: ['ping-routers'],
    queryFn: () => devicesApi.pingRouters(),
  })
  const routers = (routersQuery.data && Array.isArray(routersQuery.data.data)) ? routersQuery.data.data : []

  const devicesQuery = useQuery({
    queryKey: ['devices', { page: 1, limit: 200 }],
    queryFn: () => devicesApi.list({ page: 1, limit: 200 }),
  })
  const devices = (devicesQuery.data && Array.isArray(devicesQuery.data.data.items)) ? devicesQuery.data.data.items : []
  const selectedDevice = devices.find((d) => Number(d.id) === Number(deviceId))

  const payloadBase = () => {
    const p = { count: Number(count) || 60 }
    if (routerId) p.router_id = Number(routerId)
    return p
  }

  const runOne = async () => {
    if (deviceId && selectedDevice) {
      const res = await devicesApi.pingDevice(deviceId, payloadBase())
      return res && res.data ? res.data : null
    }
    const t = String(target || '').trim()
    if (!t) throw new Error('الهدف مطلوب — أدخل IP أو اسم مضيف')
    const res = await devicesApi.pingTarget({ ...payloadBase(), target: t })
    return res && res.data ? res.data : null
  }

  const appendLog = (entry) => {
    setMonitorLog((prev) => [entry, ...prev].slice(0, 100))
  }

  const runManualPing = async () => {
    setPending(true)
    setError(null)
    setResult(null)
    try {
      const r = await runOne()
      setResult(r)
    } catch (err) {
      const data = err && err.response ? err.response.data : null
      if (data && data.needs_router_selection) {
        setSelectionNeeded(true)
        setError(data.error || 'تعذر تحديد الراوتر تلقائياً — اختر الراوتر')
      } else {
        setError((data && data.error) || err?.message || 'فشل تنفيذ النبض')
      }
    } finally {
      setPending(false)
    }
  }

  const startMonitor = async () => {
    if (monitorRunning) return
    // validate
    if (!deviceId && !String(target || '').trim()) { setError('الهدف مطلوب — أدخل IP/Host أو اختر جهاز'); return }
    stopRef.current = false
    setMonitorRunning(true)
    setError(null)
    setResult(null)
    appendLog({ ts: new Date().toISOString(), kind: 'info', text: 'بدأت المراقبة المستمرة' })
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
    try {
      while (!stopRef.current) {
        const startedAt = Date.now()
        try {
          const r = await runOne()
          setResult(r)
          appendLog({
            ts: new Date().toISOString(),
            kind: (r && (r.reachable || r.ok)) ? 'ok' : 'bad',
            text: `${(r && (r.reachable || r.ok)) ? 'رد' : 'لا رد'} | فقدان ${r?.packet_loss_pct ?? '-'}% | sent ${r?.sent ?? '-'} recv ${r?.received ?? '-'} | avg ${r?.avg_ms ?? '-'}ms`,
            raw: r,
          })
        } catch (err) {
          const data = err && err.response ? err.response.data : null
          const msg = (data && data.error) || err?.message || 'فشل النبض'
          appendLog({ ts: new Date().toISOString(), kind: 'bad', text: msg })
          if (data && data.needs_router_selection) {
            setSelectionNeeded(true)
            setError(data.error || 'تعذر تحديد الراوتر تلقائياً — اختر الراوتر')
            break
          }
        }
        const delayMs = Math.max(5, Number(intervalSec) || 10) * 1000
        const elapsed = Date.now() - startedAt
        const remain = delayMs - elapsed
        if (remain > 0) await wait(remain)
      }
    } finally {
      setMonitorRunning(false)
      appendLog({ ts: new Date().toISOString(), kind: 'info', text: 'توقفت المراقبة' })
    }
  }

  const stopMonitor = () => { stopRef.current = true; setMonitorRunning(false) }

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
          تنفيذ نبض من الراوتر (Winbox-like) — يدعم فحص مرة واحدة أو مراقبة مستمرة بسجل وإيقاف يدوي.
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
          <select value={deviceId} onChange={(e) => handleDeviceChange(e.target.value)} className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 px-2 py-1.5">
            <option value="">يدوي (IP/Host)</option>
            {devices.map((d) => (
              <option key={d.id} value={d.id}>{d.name}{d.ip_address ? ` (${d.ip_address})` : ''}</option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-sm text-gray-700 dark:text-gray-300">
          <span>الهدف (IP أو اسم مضيف)</span>
          <input type="text" value={deviceId ? '' : target} onChange={(e) => setTarget(e.target.value)} disabled={!!deviceId} placeholder="مثال: 192.168.1.1" className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 px-2 py-1.5" />
        </label>

        <label className="flex flex-col gap-1 text-sm text-gray-700 dark:text-gray-300">
          <span>الراوتر</span>
          <select value={routerId} onChange={(e) => setRouterId(e.target.value)} className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 px-2 py-1.5">
            <option value="">تلقائي (Auto)</option>
            {routers.map((r) => (
              <option key={r.id} value={r.id}>{r.name}{r.ip_address ? ` (${r.ip_address})` : ''}</option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 text-sm text-gray-700 dark:text-gray-300">
          <span>مدة/دقة الفحص (كل عينة)</span>
          <select value={count} onChange={(e) => setCount(e.target.value)} className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 px-2 py-1.5">
            <option value="10">10 حزم (~10 ثوانٍ) - سريع</option>
            <option value="30">30 حزمة (~30 ثانية)</option>
            <option value="60">60 حزمة (~دقيقة) - موصى به</option>
            <option value="120">120 حزمة (~دقيقتين)</option>
            <option value="300">300 حزمة (~5 دقائق) - أدق</option>
          </select>
        </label>
      </div>

      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm text-gray-700 dark:text-gray-300">
          <span>الوضع</span>
          <select value={mode} onChange={(e) => setMode(e.target.value)} className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 px-2 py-1.5">
            <option value="single">مرة واحدة</option>
            <option value="continuous">مراقبة مستمرة (سجل)</option>
          </select>
        </label>
        {mode === 'continuous' && (
          <label className="flex flex-col gap-1 text-sm text-gray-700 dark:text-gray-300">
            <span>فاصل بين العينات</span>
            <select value={intervalSec} onChange={(e) => setIntervalSec(e.target.value)} className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 px-2 py-1.5">
              <option value="5">5 ثوانٍ</option>
              <option value="10">10 ثوانٍ</option>
              <option value="30">30 ثانية</option>
              <option value="60">60 ثانية</option>
            </select>
          </label>
        )}

        {mode === 'single' ? (
          <button type="button" onClick={runManualPing} disabled={pending} className="px-4 py-2 rounded-xl bg-primary text-white text-sm font-bold hover:bg-primary-dark disabled:opacity-60 transition-colors">
            {pending ? 'جارٍ النبض...' : 'نبض / Ping'}
          </button>
        ) : (
          <div className="flex gap-2">
            <button type="button" onClick={startMonitor} disabled={monitorRunning} className="px-4 py-2 rounded-xl bg-purple-600 text-white text-sm font-bold hover:bg-purple-700 disabled:opacity-60 transition-colors">
              {monitorRunning ? 'المراقبة تعمل...' : 'بدء المراقبة المستمرة'}
            </button>
            <button type="button" onClick={stopMonitor} disabled={!monitorRunning} className="px-4 py-2 rounded-xl border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 text-sm font-bold disabled:opacity-50">
              إيقاف
            </button>
          </div>
        )}
        {selectionNeeded && <span className="text-xs text-amber-600 dark:text-amber-400">تعذر تحديد الراوتر تلقائياً — اختر الراوتر ثم أعد المحاولة</span>}
      </div>

      {result && displayResult(result)}

      {mode === 'continuous' && (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-gray-900 dark:text-white">سجل المراقبة (آخر 100)</h3>
            <button type="button" onClick={() => setMonitorLog([])} className="text-xs text-gray-500 hover:text-gray-700 dark:text-gray-400">مسح السجل</button>
          </div>
          <div className="max-h-64 overflow-auto rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/40 p-2 space-y-1">
            {monitorLog.length === 0 ? (
              <div className="text-xs text-gray-500 dark:text-gray-400">لا يوجد سجل بعد.</div>
            ) : monitorLog.map((e, i) => (
              <div key={i} className={`text-xs font-mono ${e.kind === 'bad' ? 'text-red-600 dark:text-red-400' : e.kind === 'ok' ? 'text-emerald-700 dark:text-emerald-400' : 'text-gray-600 dark:text-gray-300'}`}>
                [{formatTime(e.ts)}] {e.text}
              </div>
            ))}
          </div>
        </div>
      )}

      {routers.length === 0 && (
        <p className="text-xs text-amber-600 dark:text-amber-400">
          لا توجد راوترات MikroTik مرتبطة — اربط راوتر أولاً لتتمكن من تنفيذ النبض
        </p>
      )}
    </div>
  )
}
