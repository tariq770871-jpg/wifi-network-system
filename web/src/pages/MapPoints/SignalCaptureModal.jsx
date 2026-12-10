import { useState } from 'react'
import { X, Wifi } from 'lucide-react'

/**
 * مودال تسجيل قراءة إشارة ميدانية عند نقطة نُقرت على الخريطة.
 * القيمة تُقاس ميدانياً (تطبيق قياس على الهاتف) وتُدخل يدوياً —
 * المتصفح لا يستطيع قياس dBm الشبكة بنفسه.
 */
export default function SignalCaptureModal({ point, onClose, onSubmit, saving }) {
  const [dbm, setDbm] = useState('')
  const [ssid, setSsid] = useState('')

  if (!point) return null

  const submit = (e) => {
    e.preventDefault()
    const value = Number(dbm)
    if (!Number.isFinite(value) || value < -100 || value > -20) return
    onSubmit({ lat: point.lat, lng: point.lng, signal_dbm: Math.round(value), ssid: ssid.trim() || undefined })
  }

  const inputCls = 'input-field w-full px-4 py-3 border border-gray-200 dark:border-gray-600 rounded-xl bg-white/80 dark:bg-gray-700/80 text-gray-900 dark:text-white focus:ring-2 focus:ring-primary focus:border-transparent'

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div
        tabIndex="-1"
        role="dialog"
        aria-modal="true"
        aria-label="تسجيل قراءة إشارة"
        className="card p-6 w-full max-w-md bg-white dark:bg-gray-800 animate-fade-in-scale"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <Wifi size={17} className="text-primary" />
            تسجيل قراءة إشارة
          </h3>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200" aria-label="إغلاق">
            <X size={18} />
          </button>
        </div>

        <div className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400 mb-4 bg-gray-50 dark:bg-gray-700/30 rounded-lg px-3 py-2">
          <span>الموقع:</span>
          <span className="tnum" dir="ltr">{Number(point.lat).toFixed(5)}, {Number(point.lng).toFixed(5)}</span>
        </div>

        <form onSubmit={submit} className="space-y-4">
          <div>
            <label htmlFor="signal-dbm" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
              قوة الإشارة (dBm) *
            </label>
            <input
              id="signal-dbm"
              type="number"
              min={-100}
              max={-20}
              step={1}
              required
              autoFocus
              dir="ltr"
              value={dbm}
              onChange={(e) => setDbm(e.target.value)}
              placeholder="-65"
              className={inputCls + ' tnum text-left'}
            />
            <p className="text-[11px] text-gray-400 mt-1">أقوى من ‎-60 ممتازة، أضعف من ‎-70 ضعيفة — قِسها بتطبيق قياس WiFi في هاتفك عند هذا الموقع.</p>
          </div>

          <div>
            <label htmlFor="signal-ssid" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
              اسم الشبكة (SSID) — اختياري
            </label>
            <input
              id="signal-ssid"
              type="text"
              dir="ltr"
              value={ssid}
              onChange={(e) => setSsid(e.target.value)}
              placeholder="YemenNet-5G"
              className={inputCls + ' text-left'}
            />
          </div>

          <div className="flex gap-2">
            <button
              type="submit"
              disabled={saving || !dbm}
              className="flex-1 flex items-center justify-center gap-2 bg-blue-600 text-white px-4 py-2.5 rounded-xl text-sm font-medium hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Wifi size={15} />
              {saving ? 'جارٍ الحفظ...' : 'حفظ القراءة'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl text-sm font-medium text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors"
            >
              إلغاء
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
