import { useEffect } from 'react'
import { AlertTriangle, X } from 'lucide-react'

/** نافذة تأكيد موحّدة لكل عمليات الحذف والتحويل — شكل وسلوك واحد في كل الصفحات. */
export default function ConfirmDialog({
  open,
  title = 'تأكيد العملية',
  message,
  details = [],
  confirmLabel = 'تأكيد',
  cancelLabel = 'إلغاء',
  tone = 'danger',
  busy = false,
  onConfirm,
  onClose,
}) {
  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => { if (e.key === 'Escape' && !busy) onClose?.() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, busy, onClose])

  if (!open) return null

  const danger = tone === 'danger'
  const warn = tone === 'warning'
  const iconCls = danger
    ? 'bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-300'
    : warn
      ? 'bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300'
      : 'bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300'
  const btnCls = danger
    ? 'bg-red-600 hover:bg-red-700 text-white'
    : warn
      ? 'bg-amber-500 hover:bg-amber-600 text-white'
      : 'bg-primary hover:bg-primary-dark text-white'

  return (
    <div className="fixed inset-0 z-[1200] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="absolute inset-0 bg-black/55 backdrop-blur-sm" onClick={() => !busy && onClose?.()} />
      <div className="relative w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl bg-white dark:bg-gray-800 shadow-2xl border border-gray-100 dark:border-gray-700 animate-fade-in-scale">
        <div className="flex items-start gap-3 px-5 py-4 border-b border-gray-100 dark:border-gray-700/60">
          <div className={`p-2 rounded-xl flex-shrink-0 ${iconCls}`}><AlertTriangle size={20} /></div>
          <h2 className="flex-1 text-base sm:text-lg font-bold text-gray-900 dark:text-white leading-relaxed">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="إغلاق"
            className="p-2 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors disabled:opacity-50"
          >
            <X size={18} />
          </button>
        </div>

        <div className="px-5 py-4 space-y-3">
          {message && <p className="text-sm leading-relaxed text-gray-600 dark:text-gray-300">{message}</p>}
          {details.length > 0 && (
            <ul className="list-disc list-inside space-y-1.5 rounded-xl bg-gray-50 dark:bg-gray-700/40 px-3.5 py-3 text-xs leading-relaxed text-gray-500 dark:text-gray-400">
              {details.map((d, i) => <li key={i}>{d}</li>)}
            </ul>
          )}
          <div className="flex flex-col sm:flex-row gap-2 pt-2">
            <button
              type="button"
              onClick={() => { onClose?.(); onConfirm?.() }}
              disabled={busy}
              className={`min-h-[44px] flex-1 rounded-xl text-sm font-bold transition-colors disabled:opacity-60 ${btnCls}`}
            >
              {busy ? 'جارٍ التنفيذ…' : confirmLabel}
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="min-h-[44px] px-6 rounded-xl border border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 text-sm font-bold hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors disabled:opacity-60"
            >
              {cancelLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
