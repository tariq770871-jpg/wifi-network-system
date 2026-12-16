import { useEffect, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ticketsApi } from '../services/tickets.service'
import { sitesApi } from '../services/sites.service'
import { TICKET_PRIORITY_CONFIG } from '../lib/ticketLabels'
import { Ticket, Loader2, Plus, X } from 'lucide-react'
import toast from 'react-hot-toast'

const fieldClass = 'input-field w-full px-4 py-2.5 border border-gray-200 dark:border-gray-600 rounded-xl bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-primary focus:border-transparent placeholder:text-gray-400'
const labelClass = 'block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5'

/**
 * نموذج إضافة بلاغ/مهمة جديد — مشترك بين صفحة البلاغات ولوحة مهام الفنيين.
 * للمدير والدعم الفني فقط (زر الفتح مخفي عن الفني).
 * النصوص هنا محفوظة ومُختبرة في E2E — لا تغيّر aria-label أو تسميات الحقول.
 */
export default function NewTicketModal({ technicians = [], defaultSiteId, onClose }) {
  const queryClient = useQueryClient()
  const [form, setForm] = useState({
    title: '',
    customer_name: '',
    customer_phone: '',
    customer_address: '',
    description: '',
    priority: 'medium',
    assigned_to: '',
    // الشبكة تُسبق مختارة تلقائياً إن كان المبدّل أعلى الشاشة أو لوحة المهام على شبكة محددة
    site_id: defaultSiteId && defaultSiteId !== 'all' ? String(defaultSiteId) : '',
  })
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))

  // قائمة الشبكات لنموذج البلاغ — الحد الأقصى المسموح به في الخادم (500)
  const { data: sitesRaw } = useQuery({
    queryKey: ['sites', 'all'],
    queryFn: () => sitesApi.getAll({ limit: 500 }),
  })
  const sites = Array.isArray(sitesRaw?.data?.items) ? sitesRaw.data.items : []

  const createMutation = useMutation({
    mutationFn: (data) => ticketsApi.create(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tickets'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      // لوحة مهام الفنيين تتغير فور الإنشاء (بلاغ جديد في حوض الانتظار أو مسند)
      queryClient.invalidateQueries({ queryKey: ['technician-workload'] })
      toast.success('تم إنشاء البلاغ بنجاح — أصبح مرئياً للفنيين')
      onClose()
    },
    onError: (err) => toast.error(err.response?.data?.error || 'حدث خطأ أثناء إنشاء البلاغ'),
  })

  // إغلاق بمفتاح Escape ما لم يكن الطلب قيد التنفيذ
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && !createMutation.isPending) onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [createMutation.isPending, onClose])

  const submit = (e) => {
    e.preventDefault()
    if (!form.title.trim()) return toast.error('عنوان البلاغ مطلوب')
    if (!form.customer_name.trim()) return toast.error('اسم العميل مطلوب')
    createMutation.mutate({
      ...form,
      assigned_to: form.assigned_to ? Number(form.assigned_to) : undefined,
      site_id: form.site_id ? Number(form.site_id) : undefined,
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50 modal-backdrop" onClick={createMutation.isPending ? undefined : onClose} />
      <div
        className="relative card w-full max-w-lg max-h-[90vh] overflow-y-auto animate-fade-in-scale"
        role="dialog"
        aria-modal="true"
        aria-label="إضافة بلاغ جديد"
        aria-describedby="new-ticket-modal-desc"
      >
        {/* رأس النافذة */}
        <div className="flex items-center justify-between p-5 border-b border-gray-100 dark:border-gray-700/50 sticky top-0 bg-white dark:bg-gray-800 rounded-t-2xl">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl gradient-primary flex items-center justify-center">
              <Ticket size={18} className="text-white" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">بلاغ جديد</h2>
              <p id="new-ticket-modal-desc" className="text-xs text-gray-500 dark:text-gray-400">سيظهر فوراً للفنيين للانطلاق للإصلاح</p>
            </div>
          </div>
          <button onClick={onClose} disabled={createMutation.isPending} className="p-2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors disabled:opacity-50" aria-label="إغلاق">
            <X size={18} />
          </button>
        </div>

        {/* النموذج */}
        <form onSubmit={submit} className="p-5 space-y-4">
          <div>
            <label htmlFor="new-ticket-title" className={labelClass}>عنوان البلاغ *</label>
            <input
              id="new-ticket-title"
              type="text" value={form.title} onChange={set('title')} maxLength={200}
              placeholder="مثال: انقطاع الإنترنت في منطقة..."
              autoFocus
              className={fieldClass}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="new-ticket-customer" className={labelClass}>اسم العميل *</label>
              <input
                id="new-ticket-customer"
                type="text" value={form.customer_name} onChange={set('customer_name')} maxLength={100}
                placeholder="اسم صاحب البلاغ"
                className={fieldClass}
              />
            </div>
            <div>
              <label htmlFor="new-ticket-phone" className={labelClass}>هاتف العميل</label>
              <input
                id="new-ticket-phone"
                type="tel" value={form.customer_phone} onChange={set('customer_phone')} maxLength={20}
                placeholder="05xxxxxxxx" dir="ltr"
                className={`${fieldClass} text-right`}
              />
            </div>
          </div>

          <div>
            <label htmlFor="new-ticket-address" className={labelClass}>عنوان العميل</label>
            <input
              id="new-ticket-address"
              type="text" value={form.customer_address} onChange={set('customer_address')} maxLength={255}
              placeholder="المدينة / الحي / وصف الموقع"
              className={fieldClass}
            />
          </div>

          <div>
            <label htmlFor="new-ticket-description" className={labelClass}>وصف الخلل</label>
            <textarea
              id="new-ticket-description"
              value={form.description} onChange={set('description')} rows={3} maxLength={5000}
              placeholder="تفاصيل المشكلة كما وردت من العميل..."
              className={`${fieldClass} resize-none`}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="new-ticket-priority" className={labelClass}>الأولوية</label>
              <select
                id="new-ticket-priority"
                value={form.priority} onChange={set('priority')}
                className={`${fieldClass} cursor-pointer`}
              >
                {Object.entries(TICKET_PRIORITY_CONFIG).map(([key, p]) => (<option key={key} value={key}>{p.label}</option>))}
              </select>
            </div>
            <div>
              <label htmlFor="new-ticket-assignee" className={labelClass}>تعيين فني (اختياري)</label>
              <select
                id="new-ticket-assignee"
                value={form.assigned_to} onChange={set('assigned_to')}
                className={`${fieldClass} cursor-pointer`}
              >
                <option value="">بدون تعيين — لاحقاً</option>
                {technicians.map((t) => (<option key={t.id} value={t.id}>{t.full_name}</option>))}
              </select>
            </div>
          </div>

          {/* اختيار الشبكة — ربط البلاغ بشبكة/موقع محدد */}
          <div>
            <label htmlFor="new-ticket-site" className={labelClass}>الشبكة (اختياري)</label>
            <select
              id="new-ticket-site"
              value={form.site_id} onChange={set('site_id')}
              className={`${fieldClass} cursor-pointer`}
            >
              <option value="">بدون شبكة</option>
              {sites.map((s) => (<option key={s.id} value={String(s.id)}>{s.name}</option>))}
            </select>
          </div>

          {/* أزرار الحفظ */}
          <div className="flex gap-3 pt-2">
            <button
              type="submit" disabled={createMutation.isPending}
              className="flex-1 gradient-primary text-white py-2.5 rounded-xl text-sm font-semibold shadow-md shadow-primary/20 hover:opacity-90 transition-opacity disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {createMutation.isPending ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
              إنشاء البلاغ
            </button>
            <button
              type="button" onClick={onClose} disabled={createMutation.isPending}
              className="px-6 py-2.5 rounded-xl text-sm font-medium bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors disabled:opacity-50"
            >
              إلغاء
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
