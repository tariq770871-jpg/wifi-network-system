import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { sitesApi } from '../../services/sites.service'
import { X, Plus } from 'lucide-react'
import toast from 'react-hot-toast'

const PRIORITY_OPTIONS = [
  { value: 'urgent', label: 'عاجل' },
  { value: 'high', label: 'عالٍ' },
  { value: 'medium', label: 'متوسط' },
  { value: 'low', label: 'منخفض' },
]

/**
 * إنشاء مهمة (بلاغ) من لوحة مهام الفنيين مباشرة — نفس عقد POST /api/tickets:
 * العنوان واسم العميل إلزاميان، والإسناد اختياري (بلا إسناد = حوض الانتظار).
 * الفني المنشئ تُسند إليه تلقائياً ولا يرى حقل الإسناد.
 */
export default function TaskCreateModal({ technicians = [], currentUser, defaultSiteId = '', saving, onClose, onSubmit }) {
  const [title, setTitle] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [description, setDescription] = useState('')
  const [priority, setPriority] = useState('medium')
  const [siteId, setSiteId] = useState(defaultSiteId ? String(defaultSiteId) : '')
  const [assignedTo, setAssignedTo] = useState('')
  const isTechnician = currentUser?.role === 'technician'

  const { data: sitesRaw } = useQuery({
    queryKey: ['sites', 'task-create'],
    queryFn: () => sitesApi.getAll({ limit: 500 }),
  })
  const siteOptions = sitesRaw?.data?.items || sitesRaw?.data || []

  const submit = (e) => {
    e.preventDefault()
    if (!title.trim()) return toast.error('عنوان المهمة مطلوب')
    if (!customerName.trim()) return toast.error('اسم العميل مطلوب')
    onSubmit({
      title: title.trim(),
      customer_name: customerName.trim(),
      customer_phone: customerPhone.trim() || undefined,
      description: description.trim() || undefined,
      priority,
      site_id: siteId ? Number(siteId) : undefined,
      assigned_to: isTechnician ? currentUser.id : (assignedTo ? Number(assignedTo) : undefined),
    })
  }

  const inputCls = 'input-field w-full px-4 py-2.5 border border-gray-200 dark:border-gray-600 rounded-xl bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-primary focus:border-transparent placeholder:text-gray-400'

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div
        tabIndex="-1"
        role="dialog"
        aria-modal="true"
        aria-label="إنشاء مهمة"
        className="card p-6 w-full max-w-lg max-h-[calc(100dvh-2rem)] overflow-y-auto bg-white dark:bg-gray-800 animate-fade-in-scale"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-bold text-gray-900 dark:text-white">إنشاء مهمة (بلاغ)</h3>
          <button type="button" onClick={onClose} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200" aria-label="إغلاق">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={submit} className="space-y-4">
          <div>
            <label htmlFor="task-title" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">عنوان المهمة *</label>
            <input id="task-title" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="مثال: فحص اتصال عميل / تغيير راوتر" className={inputCls} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="task-customer" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">اسم العميل *</label>
              <input id="task-customer" value={customerName} onChange={(e) => setCustomerName(e.target.value)} className={inputCls} />
            </div>
            <div>
              <label htmlFor="task-phone" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">الهاتف (اختياري)</label>
              <input id="task-phone" dir="ltr" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} className={inputCls + ' tnum text-left'} />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="task-priority" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">الأولوية</label>
              <select id="task-priority" value={priority} onChange={(e) => setPriority(e.target.value)} className={inputCls}>
                {PRIORITY_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="task-site" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">الشبكة</label>
              <select id="task-site" value={siteId} onChange={(e) => setSiteId(e.target.value)} className={inputCls}>
                <option value="">بدون شبكة</option>
                {siteOptions.map((s) => <option key={s.id} value={String(s.id)}>{s.name || `شبكة ${s.id}`}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="task-assignee" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">إسناد إلى</label>
              {isTechnician ? (
                <p className="text-xs text-gray-400 dark:text-gray-500 py-2.5">ستُسند إليك تلقائياً</p>
              ) : (
                <select id="task-assignee" value={assignedTo} onChange={(e) => setAssignedTo(e.target.value)} className={inputCls}>
                  <option value="">بلا إسناد (حوض الانتظار)</option>
                  {technicians.map((t) => <option key={t.id} value={String(t.id)}>{t.full_name || t.username}</option>)}
                </select>
              )}
            </div>
          </div>

          <div>
            <label htmlFor="task-desc" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">تفاصيل (اختياري)</label>
            <textarea id="task-desc" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="عنوان العميل، وصف العطل، أي ملاحظات للفني..." className={inputCls + ' resize-none'} />
          </div>

          <div className="flex gap-2">
            <button
              type="submit"
              disabled={saving}
              className="btn btn-success flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium disabled:opacity-50"
            >
              <Plus size={15} />
              {saving ? 'جارٍ الإنشاء...' : 'إنشاء المهمة'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="btn btn-outline px-4 py-2.5 rounded-xl text-sm font-medium"
            >
              إلغاء
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
