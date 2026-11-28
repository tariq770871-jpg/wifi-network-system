import { useEffect, useState } from 'react'
import { BellRing, BellOff, CheckCircle2, Loader2 } from 'lucide-react'
import toast from 'react-hot-toast'
import pushService from '../services/push.service'
import ConfirmDialog from './ConfirmDialog'

/** زر واضح لتفعيل إشعارات المتصفح/التطبيق المثبّت (Web Push) */
export default function PushEnableButton() {
  const [state, setState] = useState('loading') // loading | off | on | denied | unsupported
  const [busy, setBusy] = useState(false)
  const [confirmStop, setConfirmStop] = useState(false)

  useEffect(() => {
    let alive = true
    const check = async () => {
      if (!pushService.supported()) return setState('unsupported')
      const permission = pushService.permission()
      if (permission === 'denied') return setState('denied')
      if (permission !== 'granted') return setState('off')
      try {
        setState(await pushService.isSubscribed() ? 'on' : 'off')
      } catch {
        setState('off')
      }
    }
    check()
    return () => { alive = false }
  }, [])

  const enable = async () => {
    setBusy(true)
    try {
      await pushService.enable()
      setState('on')
      toast.success('تم تفعيل الإشعارات — ستصلك التنبيهات حتى والتطبيق مغلق')
    } catch (err) {
      toast.error(err?.response?.data?.error || err.message || 'تعذر تفعيل الإشعارات', { duration: 6000 })
    } finally {
      setBusy(false)
    }
  }

  const disable = async () => {
    setBusy(true)
    try {
      await pushService.disable()
      setState('off')
      toast.success('تم إيقاف الإشعارات على هذا الجهاز')
    } catch {
      toast.error('تعذر إيقاف الإشعارات')
    } finally {
      setBusy(false)
    }
  }

  if (state === 'unsupported' || state === 'loading') return null

  const stopDialog = (
    <ConfirmDialog
      open={confirmStop}
      title="إيقاف إشعارات التطبيق؟"
      message="لن تصلك تنبيهات الأجهزة والبلاغات على هذا الجهاز بعد إيقافها."
      details={['يمكن تفعيل الإشعارات مرة أخرى في أي وقت من نفس الزر.']}
      confirmLabel="إيقاف الإشعارات"
      tone="warning"
      busy={busy}
      onClose={() => setConfirmStop(false)}
      onConfirm={disable}
    />
  )

  if (state === 'on') {
    return (
      <>
        <button
          type="button"
          onClick={() => setConfirmStop(true)}
          disabled={busy}
          title="الإشعارات مفعّلة — اضغط للإيقاف"
          aria-label="الإشعارات مفعّلة"
          className="hidden sm:flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-bold text-emerald-600 bg-emerald-50 dark:bg-emerald-500/10 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/30 hover:bg-emerald-100 dark:hover:bg-emerald-500/20 transition-colors disabled:opacity-60"
        >
          <CheckCircle2 size={16} />
          <span>الإشعارات مفعّلة</span>
        </button>
        {stopDialog}
      </>
    )
  }

  return (
    <>
    <button
      type="button"
      onClick={enable}
      disabled={busy || state === 'denied'}
      title={state === 'denied' ? 'الإذن مرفوض من المتصفح — فعّله من إعدادات الموقع' : 'تفعيل إشعارات المتصفح والهاتف'}
      aria-label="تفعيل الإشعارات"
      className={`flex items-center gap-1.5 px-2 py-2 sm:px-2.5 min-w-[44px] min-h-[44px] rounded-xl text-xs font-bold border transition-colors disabled:opacity-60 ${
        state === 'denied'
          ? 'text-red-600 bg-red-50 dark:bg-red-500/10 dark:text-red-300 border-red-200 dark:border-red-500/30'
          : 'text-primary bg-blue-50 dark:bg-blue-500/10 dark:text-blue-300 border-blue-200 dark:border-blue-500/30 hover:bg-blue-100 dark:hover:bg-blue-500/20'
      }`}
    >
      {busy ? <Loader2 size={16} className="animate-spin" /> : state === 'denied' ? <BellOff size={16} /> : <BellRing size={16} />}
      <span className={state === 'denied' ? 'inline' : 'hidden lg:inline'}>
        {state === 'denied' ? 'إذن مرفوض' : 'تفعيل الإشعارات'}
      </span>
    </button>
    {stopDialog}
    </>
  )
}
