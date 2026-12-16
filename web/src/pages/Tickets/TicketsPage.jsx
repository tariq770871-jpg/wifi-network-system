import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ticketsApi } from '../../services/tickets.service'
import { usersApi } from '../../services/users.service'
import { sitesApi } from '../../services/sites.service'
import { useAuthStore } from '../../hooks/useAuth'
import { useSiteStore } from '../../hooks/useSiteStore'
import { STALE } from '../../lib/queryTimes'
import StatusBadge, { toneForStatus } from '../../components/StatusBadge'
import { TableSkeleton } from '../../components/Skeleton'
import EmptyState from '../../components/EmptyState'
import {
  Search, Filter, Ticket, Inbox, Loader2, UserCheck, Plus, X, Play, CheckCircle2, AlertCircle,
  Network, Eye, Pencil, Trash2, Save, ChevronRight, ChevronLeft, MapPin, MessageSquareText,
} from 'lucide-react'
import toast from 'react-hot-toast'

const PAGE_SIZE = 20
const statusLabels = { pending: 'قيد الانتظار', assigned: 'معين', in_progress: 'قيد التنفيذ', completed: 'مكتمل', cancelled: 'ملغي' }
const priorityConfig = {
  low: { label: 'منخفض', color: 'text-gray-500', bg: 'bg-gray-100 dark:bg-gray-700' },
  medium: { label: 'متوسط', color: 'text-blue-600 dark:text-blue-400', bg: 'bg-blue-50 dark:bg-blue-500/10' },
  high: { label: 'عالي', color: 'text-orange-600 dark:text-orange-400', bg: 'bg-orange-50 dark:bg-orange-500/10' },
  urgent: { label: 'عاجل', color: 'text-red-600 dark:text-red-400', bg: 'bg-red-50 dark:bg-red-500/10' },
}

const formatDateTime = (value) => {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' })
}

const fieldClass = 'input-field w-full px-4 py-2.5 border border-gray-200 dark:border-gray-600 rounded-xl bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-primary focus:border-transparent placeholder:text-gray-400'
const labelClass = 'block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5'

// ===== نموذج إضافة بلاغ جديد — للمدير والدعم الفني فقط =====
function NewTicketModal({ technicians, defaultSiteId, onClose }) {
  const queryClient = useQueryClient()
  const [form, setForm] = useState({
    title: '',
    customer_name: '',
    customer_phone: '',
    customer_address: '',
    description: '',
    priority: 'medium',
    assigned_to: '',
    // FEATURE: الشبكة تُسبق مختارة تلقائياً إن كان المبدّل أعلى الشاشة على شبكة محددة
    site_id: defaultSiteId && defaultSiteId !== 'all' ? String(defaultSiteId) : '',
  })
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))

  // FEATURE: قائمة الشبكات لنموذج البلاغ
  const { data: sitesRaw } = useQuery({ queryKey: ['sites'], queryFn: () => sitesApi.getAll() })
  const sites = Array.isArray(sitesRaw?.data?.items) ? sitesRaw.data.items : []

  const createMutation = useMutation({
    mutationFn: (data) => ticketsApi.create(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tickets'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      toast.success('تم إنشاء البلاغ بنجاح — أصبح مرئياً للفنيين')
      onClose()
    },
    onError: (err) => toast.error(err.response?.data?.error || 'حدث خطأ أثناء إنشاء البلاغ'),
  })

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
      <div className="absolute inset-0 bg-black/50 modal-backdrop" onClick={onClose} />
      <div className="relative card w-full max-w-lg max-h-[90vh] overflow-y-auto animate-fade-in-scale" role="dialog" aria-modal="true" aria-label="إضافة بلاغ جديد">
        {/* رأس النافذة */}
        <div className="flex items-center justify-between p-5 border-b border-gray-100 dark:border-gray-700/50 sticky top-0 bg-white dark:bg-gray-800 rounded-t-2xl">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl gradient-primary flex items-center justify-center">
              <Ticket size={18} className="text-white" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">بلاغ جديد</h2>
              <p className="text-xs text-gray-500 dark:text-gray-400">سيظهر فوراً للفنيين للانطلاق للإصلاح</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors" aria-label="إغلاق">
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
                {Object.entries(priorityConfig).map(([key, p]) => (<option key={key} value={key}>{p.label}</option>))}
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

          {/* FEATURE: اختيار الشبكة — ربط البلاغ بشبكة/موقع محدد */}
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
              type="button" onClick={onClose}
              className="px-6 py-2.5 rounded-xl text-sm font-medium bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors"
            >
              إلغاء
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

// ===== نافذة ملاحظات الإكمال — الفني يكتب ملاحظاته قبل إغلاق البلاغ =====
function CompleteTicketModal({ ticket, isPending, onClose, onSubmit }) {
  const [notes, setNotes] = useState('')
  const submit = (e) => {
    e.preventDefault()
    onSubmit(notes)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50 modal-backdrop" onClick={isPending ? undefined : onClose} />
      <div className="relative card w-full max-w-md animate-fade-in-scale" role="dialog" aria-modal="true" aria-label="إكمال البلاغ">
        <div className="flex items-center justify-between p-5 border-b border-gray-100 dark:border-gray-700/50">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500 flex items-center justify-center flex-shrink-0">
              <CheckCircle2 size={18} className="text-white" />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">إكمال البلاغ</h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 truncate">{ticket.title}</p>
            </div>
          </div>
          <button onClick={onClose} disabled={isPending} className="p-2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors" aria-label="إغلاق">
            <X size={18} />
          </button>
        </div>
        <form onSubmit={submit} className="p-5 space-y-4">
          <div>
            <label htmlFor="completion-notes" className={labelClass}>ملاحظات الإكمال (اختياري)</label>
            <textarea
              id="completion-notes"
              value={notes} onChange={(e) => setNotes(e.target.value)}
              rows={4} maxLength={2000}
              placeholder="ماذا تم إصلاحه أو استبداله؟"
              className={`${fieldClass} resize-none`}
            />
          </div>
          <div className="flex gap-3 pt-1">
            <button
              type="submit" disabled={isPending}
              className="btn btn-success flex-1 inline-flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold disabled:opacity-50"
            >
              {isPending ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} />}
              تأكيد الإكمال
            </button>
            <button
              type="button" onClick={onClose} disabled={isPending}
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

function InfoItem({ label, children }) {
  return (
    <div>
      <div className="text-[11px] font-semibold text-gray-400 dark:text-gray-500 mb-0.5">{label}</div>
      <div className="text-sm text-gray-800 dark:text-gray-200 break-words">{children}</div>
    </div>
  )
}

// ===== نافذة تفاصيل البلاغ: عرض كامل + تعديل (مدير/دعم) + حذف (مدير فقط) =====
function TicketDetailModal({ ticketId, canManage, isAdmin, onClose }) {
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [form, setForm] = useState(null)

  const { data, isLoading } = useQuery({
    queryKey: ['ticket', ticketId],
    queryFn: () => ticketsApi.getById(ticketId),
  })
  const ticket = data?.data

  const { data: sitesRaw } = useQuery({
    queryKey: ['sites'],
    queryFn: () => sitesApi.getAll(),
    enabled: canManage,
  })
  const sites = Array.isArray(sitesRaw?.data?.items) ? sitesRaw.data.items : []

  const updateMutation = useMutation({
    mutationFn: (payload) => ticketsApi.update(ticketId, payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tickets'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      queryClient.invalidateQueries({ queryKey: ['ticket', ticketId] })
      toast.success('تم تحديث البلاغ')
      setEditing(false)
    },
    onError: (err) => toast.error(err.response?.data?.error || 'تعذّر تحديث البلاغ'),
  })

  const deleteMutation = useMutation({
    mutationFn: () => ticketsApi.delete(ticketId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tickets'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      queryClient.removeQueries({ queryKey: ['ticket', ticketId] })
      toast.success('تم حذف البلاغ')
      onClose()
    },
    onError: (err) => toast.error(err.response?.data?.error || 'تعذّر حذف البلاغ'),
  })

  const startEdit = () => {
    if (!ticket) return
    setForm({
      title: ticket.title || '',
      description: ticket.description || '',
      customer_name: ticket.customer_name || '',
      customer_phone: ticket.customer_phone || '',
      customer_address: ticket.customer_address || '',
      priority: ticket.priority || 'medium',
      status: ticket.status || 'pending',
      site_id: ticket.site_id != null ? String(ticket.site_id) : '',
    })
    setConfirmDelete(false)
    setEditing(true)
  }

  const setField = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))

  const submitEdit = (e) => {
    e.preventDefault()
    if (!form.title.trim()) return toast.error('عنوان البلاغ مطلوب')
    if (!form.customer_name.trim()) return toast.error('اسم العميل مطلوب')
    updateMutation.mutate({
      title: form.title.trim(),
      description: form.description,
      customer_name: form.customer_name.trim(),
      customer_phone: form.customer_phone.trim(),
      customer_address: form.customer_address.trim(),
      priority: form.priority,
      status: form.status,
      site_id: form.site_id ? Number(form.site_id) : null,
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50 modal-backdrop" onClick={editing ? undefined : onClose} />
      <div className="relative card w-full max-w-2xl max-h-[90vh] flex flex-col animate-fade-in-scale" role="dialog" aria-modal="true" aria-label="تفاصيل البلاغ">
        <div className="flex items-center justify-between p-5 border-b border-gray-100 dark:border-gray-700/50">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl gradient-primary flex items-center justify-center flex-shrink-0">
              <Ticket size={18} className="text-white" />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-gray-900 dark:text-white truncate">
                {editing ? 'تعديل البلاغ' : (ticket?.title || 'تفاصيل البلاغ')}
              </h2>
              {!editing && ticket && (
                <p className="text-xs text-gray-500 dark:text-gray-400">بلاغ #{ticket.id}{ticket.site_name ? ` — ${ticket.site_name}` : ''}</p>
              )}
            </div>
          </div>
          <button onClick={onClose} disabled={updateMutation.isPending} className="p-2 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors" aria-label="إغلاق">
            <X size={18} />
          </button>
        </div>

        <div className="p-5 overflow-y-auto">
          {isLoading || !ticket ? (
            <div className="py-10 flex items-center justify-center text-gray-400">
              <Loader2 className="animate-spin" size={22} />
            </div>
          ) : editing ? (
            <form onSubmit={submitEdit} className="space-y-4">
              <div>
                <label htmlFor="edit-ticket-title" className={labelClass}>عنوان البلاغ *</label>
                <input id="edit-ticket-title" type="text" value={form.title} onChange={setField('title')} maxLength={200} className={fieldClass} />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="edit-ticket-customer" className={labelClass}>اسم العميل *</label>
                  <input id="edit-ticket-customer" type="text" value={form.customer_name} onChange={setField('customer_name')} maxLength={100} className={fieldClass} />
                </div>
                <div>
                  <label htmlFor="edit-ticket-phone" className={labelClass}>هاتف العميل</label>
                  <input id="edit-ticket-phone" type="tel" dir="ltr" value={form.customer_phone} onChange={setField('customer_phone')} maxLength={20} className={`${fieldClass} text-right`} />
                </div>
              </div>
              <div>
                <label htmlFor="edit-ticket-address" className={labelClass}>عنوان العميل</label>
                <input id="edit-ticket-address" type="text" value={form.customer_address} onChange={setField('customer_address')} maxLength={255} className={fieldClass} />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label htmlFor="edit-ticket-priority" className={labelClass}>الأولوية</label>
                  <select id="edit-ticket-priority" value={form.priority} onChange={setField('priority')} className={`${fieldClass} cursor-pointer`}>
                    {Object.entries(priorityConfig).map(([key, p]) => (<option key={key} value={key}>{p.label}</option>))}
                  </select>
                </div>
                <div>
                  <label htmlFor="edit-ticket-status" className={labelClass}>الحالة</label>
                  <select id="edit-ticket-status" value={form.status} onChange={setField('status')} className={`${fieldClass} cursor-pointer`}>
                    {Object.entries(statusLabels).map(([key, label]) => (<option key={key} value={key}>{label}</option>))}
                  </select>
                </div>
                <div>
                  <label htmlFor="edit-ticket-site" className={labelClass}>الشبكة</label>
                  <select id="edit-ticket-site" value={form.site_id} onChange={setField('site_id')} className={`${fieldClass} cursor-pointer`}>
                    <option value="">بدون شبكة</option>
                    {sites.map((s) => (<option key={s.id} value={String(s.id)}>{s.name}</option>))}
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="edit-ticket-description" className={labelClass}>وصف الخلل</label>
                <textarea id="edit-ticket-description" value={form.description} onChange={setField('description')} rows={4} maxLength={5000} className={`${fieldClass} resize-none`} />
              </div>
              <div className="flex gap-3 pt-1">
                <button
                  type="submit" disabled={updateMutation.isPending}
                  className="flex-1 gradient-primary text-white py-2.5 rounded-xl text-sm font-semibold shadow-md shadow-primary/20 hover:opacity-90 transition-opacity disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {updateMutation.isPending ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
                  حفظ التعديلات
                </button>
                <button
                  type="button" onClick={() => setEditing(false)} disabled={updateMutation.isPending}
                  className="px-6 py-2.5 rounded-xl text-sm font-medium bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors disabled:opacity-50"
                >
                  إلغاء
                </button>
              </div>
            </form>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge tone={toneForStatus(ticket.status)}>
                  {statusLabels[ticket.status] || ticket.status}
                </StatusBadge>
                <span className={`inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-medium ${priorityConfig[ticket.priority]?.bg || 'bg-gray-100 dark:bg-gray-700'} ${priorityConfig[ticket.priority]?.color || 'text-gray-500'}`}>
                  الأولوية: {priorityConfig[ticket.priority]?.label || ticket.priority}
                </span>
                {ticket.site_name && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-indigo-50 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300">
                    <Network size={11} />
                    {ticket.site_name}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <InfoItem label="العميل">{ticket.customer_name}</InfoItem>
                <InfoItem label="الهاتف">
                  {ticket.customer_phone
                    ? <a href={`tel:${ticket.customer_phone}`} dir="ltr" className="text-primary hover:underline">{ticket.customer_phone}</a>
                    : '—'}
                </InfoItem>
                <InfoItem label="العنوان">{ticket.customer_address || '—'}</InfoItem>
                <InfoItem label="الفني">{ticket.technician_name || 'غير معيَّن'}</InfoItem>
                <InfoItem label="أنشأه">{ticket.creator_name || '—'}</InfoItem>
                <InfoItem label="تاريخ الإنشاء">{formatDateTime(ticket.created_at)}</InfoItem>
                <InfoItem label="بدء العمل">{formatDateTime(ticket.started_at)}</InfoItem>
                <InfoItem label="الإكمال">{formatDateTime(ticket.completed_at)}</InfoItem>
              </div>

              <div>
                <div className="text-[11px] font-semibold text-gray-400 dark:text-gray-500 mb-1">الوصف</div>
                <div className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap bg-gray-50 dark:bg-gray-700/30 rounded-xl p-3">
                  {ticket.description || 'لا يوجد وصف'}
                </div>
              </div>

              {ticket.completion_notes && (
                <div>
                  <div className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 mb-1 flex items-center gap-1">
                    <MessageSquareText size={12} />
                    ملاحظات الإكمال
                  </div>
                  <div className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap bg-emerald-50/60 dark:bg-emerald-500/10 rounded-xl p-3">
                    {ticket.completion_notes}
                  </div>
                </div>
              )}

              {ticket.location_lat != null && ticket.location_lng != null && (
                <InfoItem label="الموقع">
                  <a
                    href={`https://www.google.com/maps?q=${ticket.location_lat},${ticket.location_lng}`}
                    target="_blank" rel="noreferrer"
                    className="inline-flex items-center gap-1 text-primary hover:underline"
                  >
                    <MapPin size={13} />
                    عرض على الخريطة ({ticket.location_lat}, {ticket.location_lng})
                  </a>
                </InfoItem>
              )}
            </div>
          )}
        </div>

        {!editing && ticket && (
          <div className="p-4 border-t border-gray-100 dark:border-gray-700/50 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {canManage && (
                <button onClick={startEdit} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-semibold bg-primary/10 text-primary hover:bg-primary/20 transition-colors">
                  <Pencil size={14} />
                  تعديل البلاغ
                </button>
              )}
              {isAdmin && !confirmDelete && (
                <button onClick={() => setConfirmDelete(true)} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-sm font-semibold bg-red-50 text-red-600 hover:bg-red-100 dark:bg-red-500/10 dark:text-red-400 transition-colors">
                  <Trash2 size={14} />
                  حذف البلاغ
                </button>
              )}
              {isAdmin && confirmDelete && (
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-medium text-red-600 dark:text-red-400">تأكيد حذف البلاغ نهائياً؟</span>
                  <button
                    onClick={() => deleteMutation.mutate()} disabled={deleteMutation.isPending}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-red-600 text-white hover:bg-red-700 transition-colors disabled:opacity-50"
                  >
                    {deleteMutation.isPending ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                    تأكيد الحذف
                  </button>
                  <button
                    onClick={() => setConfirmDelete(false)} disabled={deleteMutation.isPending}
                    className="px-3 py-2 rounded-xl text-xs font-medium bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors disabled:opacity-50"
                  >
                    تراجع
                  </button>
                </div>
              )}
            </div>
            <button onClick={onClose} className="px-4 py-2 rounded-xl text-sm font-medium bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors">
              إغلاق
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

export default function TicketsPage() {
  const [filter, setFilter] = useState('')
  const [debouncedFilter, setDebouncedFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [page, setPage] = useState(1)
  const [showNewModal, setShowNewModal] = useState(false)
  const [selectedTicketId, setSelectedTicketId] = useState(null)
  const [completingTicket, setCompletingTicket] = useState(null)

  // FEATURE: رابط عميق من بطاقات الداشبورد (?status=pending) يفتح القائمة مبدئيًا بحالة البلاغ المطلوبة
  const location = useLocation()
  useEffect(() => {
    const s = new URLSearchParams(location.search).get('status')
    if (s && ['pending', 'assigned', 'in_progress', 'completed', 'cancelled'].includes(s)) {
      setStatusFilter(s)
      setPage(1)
    }
  }, [location.search])

  // البحث الخادمي بمهلة قصيرة — لا نرسل طلباً مع كل ضغطة مفتاح
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedFilter(filter.trim())
      setPage(1)
    }, 350)
    return () => clearTimeout(timer)
  }, [filter])

  const queryClient = useQueryClient()
  const { user } = useAuthStore()
  // FEATURE: الشبكة المختارة من المبدّل أعلى الشاشة (all = كل الشبكات)
  const { selectedSiteId } = useSiteStore()

  // الصلاحيات: المدير والدعم الفني يضيفان بلاغاً ويعينان الفنيين — الفني ينفذ بلاغاته
  const role = user?.role
  const canManage = role === 'admin' || role === 'support'
  const isAdmin = role === 'admin'
  const isTechnician = role === 'technician'

  // FEATURE: تمرير الشبكة المختارة إلى الخادم للفلترة المركزية
  const siteParams = selectedSiteId !== 'all' ? { site_id: Number(selectedSiteId) } : {}
  const { data: ticketsRaw, isLoading, isFetching } = useQuery({
    queryKey: ['tickets', statusFilter, selectedSiteId, debouncedFilter, page],
    queryFn: () => ticketsApi.getAll({
      ...(statusFilter ? { status: statusFilter } : {}),
      ...siteParams,
      ...(debouncedFilter ? { search: debouncedFilter } : {}),
      page,
      limit: PAGE_SIZE,
    }),
  })

  // تغيير الفلتر أو الشبكة يعيدنا للصفحة الأولى
  useEffect(() => {
    setPage(1)
  }, [statusFilter, selectedSiteId])

  const { data: usersRaw } = useQuery({
    queryKey: ['users'],
    queryFn: usersApi.getAll,
    enabled: canManage,
    // قائمة الفنيين للإسناد ثابتة نسبياً — 5 دقائق (تُبطل فوراً عند أي تعديل مستخدمين)
    staleTime: STALE.STATIC,
  })

  const assignMutation = useMutation({
    mutationFn: ({ id, technicianId }) => ticketsApi.assign(id, technicianId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tickets'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      toast.success('تم تعيين الفني بنجاح')
    },
    onError: (err) => toast.error(err.response?.data?.error || 'حدث خطأ'),
  })

  // FEATURE: تبنّي البلاغ — الفني يحجز بلاغاً غير معيَّن لأحد فيصبح معيَّناً له
  const claimMutation = useMutation({
    mutationFn: (id) => ticketsApi.claim(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tickets'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      toast.success('تم تبنّي البلاغ — أصبح معيَّناً لك')
    },
    onError: (err) => toast.error(err.response?.data?.error || 'حدث خطأ'),
  })

  const startMutation = useMutation({
    mutationFn: (id) => ticketsApi.start(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tickets'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      toast.success('تم بدء العمل على البلاغ')
    },
    onError: (err) => toast.error(err.response?.data?.error || 'حدث خطأ'),
  })

  const completeMutation = useMutation({
    mutationFn: ({ id, notes }) => ticketsApi.complete(id, notes),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tickets'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
      toast.success('تم إكمال البلاغ — أحسنت!')
      setCompletingTicket(null)
    },
    onError: (err) => toast.error(err.response?.data?.error || 'حدث خطأ'),
  })

  // GET /tickets و GET /users يعيدان { items, pagination } — وليس مصفوفة مباشرة
  const tickets = Array.isArray(ticketsRaw?.data?.items) ? ticketsRaw.data.items : []
  const pagination = ticketsRaw?.data?.pagination || { page: 1, limit: PAGE_SIZE, total: 0, pages: 1 }
  const counts = ticketsRaw?.data?.counts || null
  const allUsers = Array.isArray(usersRaw?.data?.items) ? usersRaw.data.items : []
  const technicians = allUsers.filter(u => u.role === 'technician' && u.is_active !== false)

  // إن حُذف آخر بلاغ في آخر صفحة نعود للصفحة المتاحة
  useEffect(() => {
    if (ticketsRaw && page > pagination.pages) setPage(pagination.pages)
  }, [ticketsRaw, page, pagination.pages])

  // عدّادات الشرائح من الخادم (عبر كل الحالات، لا من الصفحة الحالية)
  const countFor = (key) => {
    if (counts) return key === '' ? counts.all : (counts[key] ?? 0)
    return key === '' ? tickets.length : tickets.filter(t => t.status === key).length
  }

  // بلاغات الفني الحالي: زر تبنّي للبلاغات غير المعيَّنة، زر بدء للمعيَّن عليه، وزر إكمال لما هو قيد التنفيذ
  const ticketActions = (ticket) => {
    if (!isTechnician) return null
    // FEATURE: تبنّي البلاغ — بلاغ "قيد الانتظار" بلا فني يظهر له زر تبنّي يحجزه به
    if (ticket.assigned_to == null && ticket.status === 'pending') {
      return (
        <button
          onClick={() => claimMutation.mutate(ticket.id)}
          disabled={claimMutation.isPending}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 text-white hover:bg-amber-600 transition-colors disabled:opacity-50 shadow-sm"
        >
          {claimMutation.isPending ? <Loader2 size={13} className="animate-spin" /> : <UserCheck size={13} />}
          تبنّي البلاغ
        </button>
      )
    }
    if (ticket.assigned_to !== user?.id) return null
    if (ticket.status === 'pending' || ticket.status === 'assigned') {
      return (
        <button
          onClick={() => startMutation.mutate(ticket.id)}
          disabled={startMutation.isPending}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-primary text-white hover:opacity-90 transition-opacity disabled:opacity-50 shadow-sm"
        >
          {startMutation.isPending ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
          بدء العمل
        </button>
      )
    }
    if (ticket.status === 'in_progress') {
      return (
        <button
          onClick={() => setCompletingTicket(ticket)}
          disabled={completeMutation.isPending}
          className="btn btn-success inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-50"
        >
          {completeMutation.isPending ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
          إكمال
        </button>
      )
    }
    return null
  }

  // قائمة تعيين الفني (للمدير/الدعم) — تُستخدم في الجدول وبطاقات الجوال
  const renderAssignSelect = (ticket) => (
    <select
      onChange={(e) => { if (e.target.value) assignMutation.mutate({ id: ticket.id, technicianId: e.target.value }); e.target.value = '' }}
      className="text-xs border border-gray-200 dark:border-gray-600 rounded-lg px-2.5 py-1.5 bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-300 focus:ring-2 focus:ring-primary focus:border-transparent cursor-pointer"
      defaultValue=""
    >
      <option value="" disabled>تعيين فني</option>
      {technicians.map(t => (<option key={t.id} value={t.id}>{t.full_name}</option>))}
    </select>
  )

  const priorityBadge = (ticket) => (
    <span className={`inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-medium ${priorityConfig[ticket.priority]?.bg || 'bg-gray-100 dark:bg-gray-700'} ${priorityConfig[ticket.priority]?.color || 'text-gray-500'}`}>
      {priorityConfig[ticket.priority]?.label || ticket.priority}
    </span>
  )

  const detailsButton = (ticket, withLabel = false) => (
    <button
      onClick={() => setSelectedTicketId(ticket.id)}
      aria-label="تفاصيل البلاغ"
      title="تفاصيل البلاغ"
      className={withLabel
        ? 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors'
        : 'p-1.5 rounded-lg text-gray-400 hover:text-primary hover:bg-primary/10 transition-colors'}
    >
      <Eye size={withLabel ? 13 : 15} />
      {withLabel && 'التفاصيل'}
    </button>
  )

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header & Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">البلاغات</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            {isTechnician ? 'بلاغات الشبكة — تبنَّ أي بلاغ غير معيَّن لتبدأ العمل عليه' : 'إدارة ومتابعة جميع بلاغات الشبكة'}
          </p>
        </div>
        <div className="flex items-center gap-3 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-72">
            <Search className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" size={17} />
            {isFetching ? (
              <Loader2 className="absolute left-3 top-1/2 -translate-y-1/2 text-primary animate-spin" size={15} />
            ) : null}
            <input
              type="text"
              placeholder="بحث بالعنوان أو العميل..."
              aria-label="بحث في البلاغات"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              className={`${fieldClass} pr-10 pl-4`}
            />
          </div>
          {/* زر إضافة بلاغ — المدير والدعم الفني فقط */}
          {canManage && (
            <button
              onClick={() => setShowNewModal(true)}
              className="gradient-primary text-white px-4 py-2.5 rounded-xl text-sm font-semibold shadow-md shadow-primary/20 hover:opacity-90 transition-opacity flex items-center gap-2 whitespace-nowrap"
            >
              <Plus size={17} />
              بلاغ جديد
            </button>
          )}
        </div>
      </div>

      {/* Filter Chips */}
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => setStatusFilter('')}
          className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium transition-all duration-200 ${
            !statusFilter
              ? 'gradient-primary text-white shadow-md shadow-primary/20'
              : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-700'
          }`}
        >
          <Filter size={14} />
          الكل
          <span className={`text-xs px-1.5 py-0.5 rounded-md ${!statusFilter ? 'bg-white/20' : 'bg-gray-100 dark:bg-gray-700'}`}>
            {countFor('')}
          </span>
        </button>
        {Object.entries(statusLabels).map(([key, label]) => {
          const count = countFor(key)
          return (
            <button
              key={key}
              onClick={() => setStatusFilter(statusFilter === key ? '' : key)}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-sm font-medium transition-all duration-200 ${
                statusFilter === key
                  ? 'gradient-primary text-white shadow-md shadow-primary/20'
                  : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 border border-gray-200 dark:border-gray-700'
              }`}
            >
              {label}
              {count > 0 && (
                <span className={`text-xs px-1.5 py-0.5 rounded-md ${statusFilter === key ? 'bg-white/20' : 'bg-gray-100 dark:bg-gray-700'}`}>
                  {count}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {/* Table (desktop) + Cards (mobile) */}
      <div className="card overflow-hidden">
        {isLoading ? (
          <TableSkeleton rows={6} />
        ) : tickets.length === 0 ? (
          <EmptyState
            icon={Inbox}
            title="لا توجد بلاغات"
            description="لم يتم العثور على بلاغات مطابقة"
          />
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full min-w-[760px]">
                <thead>
                  <tr className="border-b border-gray-100 dark:border-gray-700/50">
                    <th className="px-5 py-3.5 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">البلاغ</th>
                    <th className="px-5 py-3.5 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">العميل</th>
                    <th className="px-5 py-3.5 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">الحالة</th>
                    <th className="px-5 py-3.5 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">الأولوية</th>
                    <th className="px-5 py-3.5 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">الفني</th>
                    <th className="px-5 py-3.5 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50 dark:divide-gray-700/30">
                  {tickets.map((ticket, idx) => {
                    const actions = ticketActions(ticket)
                    return (
                      <tr
                        key={ticket.id}
                        className="table-row-hover hover:bg-gray-50/80 dark:hover:bg-gray-700/20 animate-fade-in"
                        style={{ animationDelay: `${idx * 0.03}s` }}
                      >
                        <td className="px-5 py-4">
                          <div className="flex items-start gap-3">
                            <div className="w-8 h-8 rounded-lg bg-gray-100 dark:bg-gray-700 flex items-center justify-center flex-shrink-0 mt-0.5">
                              <Ticket size={14} className="text-gray-400" />
                            </div>
                            <div>
                              <button
                                type="button"
                                onClick={() => setSelectedTicketId(ticket.id)}
                                className="font-medium text-gray-900 dark:text-white text-sm text-right hover:text-primary transition-colors"
                              >
                                {ticket.title}
                              </button>
                              <div className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">{ticket.customer_address || '-'}</div>
                              {ticket.description && (
                                <div className="text-xs text-gray-400 dark:text-gray-500 mt-0.5 max-w-xs truncate" title={ticket.description}>{ticket.description}</div>
                              )}
                              {ticket.site_name && (
                                <div className="mt-1">
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-indigo-50 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300">
                                    <Network size={10} />
                                    {ticket.site_name}
                                  </span>
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-5 py-4">
                          <span className="text-sm text-gray-700 dark:text-gray-300">{ticket.customer_name}</span>
                        </td>
                        <td className="px-5 py-4">
                          <StatusBadge tone={toneForStatus(ticket.status)}>
                            {statusLabels[ticket.status] || ticket.status}
                          </StatusBadge>
                        </td>
                        <td className="px-5 py-4">
                          {priorityBadge(ticket)}
                        </td>
                        <td className="px-5 py-4">
                          {ticket.technician_name ? (
                            <div className="flex items-center gap-2">
                              <div className="w-6 h-6 rounded-full gradient-primary text-white flex items-center justify-center text-[10px] font-bold">
                                {ticket.technician_name[0]}
                              </div>
                              <span className="text-sm text-gray-700 dark:text-gray-300">{ticket.technician_name}</span>
                            </div>
                          ) : canManage ? (
                            renderAssignSelect(ticket)
                          ) : isTechnician && ticket.status === 'pending' ? (
                            <span className="text-xs text-amber-600 dark:text-amber-400 inline-flex items-center gap-1 font-medium">
                              <UserCheck size={12} />
                              متاح للتبني
                            </span>
                          ) : (
                            <span className="text-xs text-gray-400 dark:text-gray-500 inline-flex items-center gap-1">
                              <AlertCircle size={12} />
                              غير معيَّن
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-4">
                          <div className="flex items-center gap-2">
                            {actions}
                            {detailsButton(ticket)}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {/* بطاقات الجوال — بديل الجدول الأفقي الضيق */}
            <div className="md:hidden divide-y divide-gray-100 dark:divide-gray-700/40">
              {tickets.map((ticket) => {
                const actions = ticketActions(ticket)
                return (
                  <div key={ticket.id} className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setSelectedTicketId(ticket.id)}
                        className="text-right flex-1 min-w-0"
                      >
                        <div className="font-semibold text-gray-900 dark:text-white text-sm">{ticket.title}</div>
                        <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                          {ticket.customer_name}{ticket.customer_phone ? ` · ${ticket.customer_phone}` : ''}
                        </div>
                        {ticket.customer_address && (
                          <div className="text-xs text-gray-400 dark:text-gray-500 mt-0.5 truncate">{ticket.customer_address}</div>
                        )}
                      </button>
                      <StatusBadge tone={toneForStatus(ticket.status)}>
                        {statusLabels[ticket.status] || ticket.status}
                      </StatusBadge>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {priorityBadge(ticket)}
                      {ticket.site_name && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold bg-indigo-50 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300">
                          <Network size={10} />
                          {ticket.site_name}
                        </span>
                      )}
                      {ticket.technician_name ? (
                        <span className="text-xs text-gray-600 dark:text-gray-300 inline-flex items-center gap-1.5">
                          <span className="w-5 h-5 rounded-full gradient-primary text-white flex items-center justify-center text-[9px] font-bold">
                            {ticket.technician_name[0]}
                          </span>
                          {ticket.technician_name}
                        </span>
                      ) : canManage ? (
                        renderAssignSelect(ticket)
                      ) : isTechnician && ticket.status === 'pending' ? (
                        <span className="text-xs text-amber-600 dark:text-amber-400 inline-flex items-center gap-1 font-medium">
                          <UserCheck size={12} />
                          متاح للتبني
                        </span>
                      ) : (
                        <span className="text-xs text-gray-400 dark:text-gray-500 inline-flex items-center gap-1">
                          <AlertCircle size={12} />
                          غير معيَّن
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {actions}
                      {detailsButton(ticket, true)}
                    </div>
                  </div>
                )
              })}
            </div>

            {/* الترقيم — يظهر عند وجود أكثر من صفحة */}
            {pagination.pages > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-t border-gray-100 dark:border-gray-700/50">
                <span className="text-xs text-gray-500 dark:text-gray-400">
                  صفحة {pagination.page} من {pagination.pages} — إجمالي {pagination.total} بلاغ
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    disabled={pagination.page <= 1}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <ChevronRight size={14} />
                    السابق
                  </button>
                  <button
                    type="button"
                    onClick={() => setPage((p) => Math.min(pagination.pages, p + 1))}
                    disabled={pagination.page >= pagination.pages}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    التالي
                    <ChevronLeft size={14} />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* نافذة إضافة بلاغ */}
      {showNewModal && <NewTicketModal technicians={technicians} defaultSiteId={selectedSiteId} onClose={() => setShowNewModal(false)} />}

      {/* نافذة تفاصيل/تعديل البلاغ */}
      {selectedTicketId && (
        <TicketDetailModal
          ticketId={selectedTicketId}
          canManage={canManage}
          isAdmin={isAdmin}
          onClose={() => setSelectedTicketId(null)}
        />
      )}

      {/* نافذة ملاحظات الإكمال */}
      {completingTicket && (
        <CompleteTicketModal
          ticket={completingTicket}
          isPending={completeMutation.isPending}
          onClose={() => setCompletingTicket(null)}
          onSubmit={(notes) => completeMutation.mutate({ id: completingTicket.id, notes })}
        />
      )}
    </div>
  )
}
