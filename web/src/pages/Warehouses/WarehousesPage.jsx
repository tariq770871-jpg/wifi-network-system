import { useMemo, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { warehousesApi } from '../../services/warehouses.service'
import { sitesApi } from '../../services/sites.service'
import { useAuthStore } from '../../hooks/useAuth'
import ConfirmDialog from '../../components/ConfirmDialog'
import EmptyState from '../../components/EmptyState'
import { ListSkeleton } from '../../components/Skeleton'
import toast from 'react-hot-toast'
import { Warehouse, Plus, Pencil, Trash2, X, Loader2, Package, MapPin, Search, Eye, Boxes } from 'lucide-react'

const inputCls = 'w-full px-4 py-2.5 border border-gray-200 dark:border-gray-600 rounded-xl bg-white dark:bg-gray-800 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-primary focus:border-transparent placeholder:text-gray-400'

// FEATURE: المخازن والجرد — مخازن (مواضع حفظ المعدات) + كتالوج أصناف + حركات دخول/صرف/تسوية
// القراءة للجميع، والإضافة/التعديل/الحركات للمدير فقط (مفروضة في الخلفية أيضًا)

function fmtQty(n) {
  const num = Number(n)
  if (!Number.isFinite(num)) return '0'
  return num.toLocaleString('en-US', { maximumFractionDigits: 3 })
}

function WarehouseFormModal({ warehouse, sites, onClose }) {
  const isEdit = !!warehouse
  const queryClient = useQueryClient()
  const [form, setForm] = useState({
    name: warehouse?.name || '',
    site_id: warehouse?.site_id ? String(warehouse.site_id) : '',
    location_address: warehouse?.location_address || '',
    manager_name: warehouse?.manager_name || '',
    manager_phone: warehouse?.manager_phone || '',
    notes: warehouse?.notes || '',
    is_active: warehouse ? warehouse.is_active !== false : true,
  })
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))
  const mutation = useMutation({
    mutationFn: (data) => (isEdit ? warehousesApi.update(warehouse.id, data) : warehousesApi.create(data)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['warehouses'] })
      queryClient.invalidateQueries({ queryKey: ['warehouse'] })
      toast.success(isEdit ? 'تم تحديث المخزن' : 'تم إنشاء المخزن')
      onClose()
    },
    onError: (err) => toast.error(err.response?.data?.error || 'حدث خطأ أثناء الحفظ'),
  })
  const submit = (e) => {
    e.preventDefault()
    if (!form.name.trim()) return toast.error('اسم المخزن مطلوب')
    mutation.mutate({
      name: form.name.trim(),
      site_id: form.site_id ? Number(form.site_id) : null,
      location_address: form.location_address.trim() || null,
      manager_name: form.manager_name.trim() || null,
      manager_phone: form.manager_phone.trim() || null,
      notes: form.notes.trim() || null,
      is_active: form.is_active,
    })
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50 modal-backdrop" onClick={onClose} />
      <div className="relative card w-full max-w-md animate-fade-in-scale max-h-[90vh] overflow-y-auto" role="dialog" aria-modal="true" aria-label={isEdit ? 'تعديل مخزن' : 'إضافة مخزن'}>
        <div className="flex items-center justify-between p-5 border-b border-gray-100 dark:border-gray-700/50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl gradient-primary flex items-center justify-center"><Warehouse size={18} className="text-white" /></div>
            <h2 className="text-lg font-bold text-gray-900 dark:text-white">{isEdit ? 'تعديل المخزن' : 'مخزن جديد'}</h2>
          </div>
          <button onClick={onClose} className="p-2 text-gray-400 hover:text-gray-600 rounded-lg" aria-label="إغلاق"><X size={18} /></button>
        </div>
        <form onSubmit={submit} className="p-5 space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5" htmlFor="wh-name">اسم المخزن *</label>
            <input id="wh-name" className={inputCls} value={form.name} onChange={set('name')} placeholder="مثال: مخزن الورشة الرئيسي" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5" htmlFor="wh-site">الشبكة</label>
            <select id="wh-site" className={inputCls} value={form.site_id} onChange={set('site_id')}>
              <option value="">بدون شبكة</option>
              {sites.map((s) => <option key={s.id} value={String(s.id)}>{s.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">العنوان / الموقع</label>
            <input className={inputCls} value={form.location_address} onChange={set('location_address')} placeholder="الحي / الشارع / أقرب معلم" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">المسؤول</label>
              <input className={inputCls} value={form.manager_name} onChange={set('manager_name')} placeholder="اسم أمين المخزن" />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">هاتف المسؤول</label>
              <input className={inputCls} value={form.manager_phone} onChange={set('manager_phone')} placeholder="05xxxxxxxx" dir="ltr" />
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">ملاحظات</label>
            <textarea className={inputCls} rows={2} value={form.notes} onChange={set('notes')} placeholder="أي تفاصيل إضافية عن المخزن…" />
          </div>
          <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300 cursor-pointer">
            <input type="checkbox" checked={form.is_active} onChange={(e) => setForm((f) => ({ ...f, is_active: e.target.checked }))} className="w-4 h-4 accent-emerald-600" />
            المخزن نشط
          </label>
          <div className="flex items-center justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl text-sm font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700">إلغاء</button>
            <button type="submit" disabled={mutation.isPending} className="btn btn-success flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium disabled:opacity-60">
              {mutation.isPending && <Loader2 size={14} className="animate-spin" />}
              {isEdit ? 'حفظ التعديلات' : 'إضافة المخزن'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function ItemFormModal({ onClose }) {
  const queryClient = useQueryClient()
  const [form, setForm] = useState({ name: '', unit: 'قطعة', notes: '' })
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))
  const mutation = useMutation({
    mutationFn: (data) => warehousesApi.createItem(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['warehouse-items'] })
      toast.success('تمت إضافة الصنف إلى الكتالوج')
      onClose()
    },
    onError: (err) => toast.error(err.response?.data?.error || 'حدث خطأ أثناء الحفظ'),
  })
  const submit = (e) => {
    e.preventDefault()
    if (!form.name.trim()) return toast.error('اسم الصنف مطلوب')
    mutation.mutate({ name: form.name.trim(), unit: form.unit.trim() || 'قطعة', notes: form.notes.trim() || null })
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50 modal-backdrop" onClick={onClose} />
      <div className="relative card w-full max-w-md animate-fade-in-scale" role="dialog" aria-modal="true" aria-label="إضافة صنف">
        <div className="flex items-center justify-between p-5 border-b border-gray-100 dark:border-gray-700/50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl gradient-primary flex items-center justify-center"><Package size={18} className="text-white" /></div>
            <h2 className="text-lg font-bold text-gray-900 dark:text-white">صنف جديد</h2>
          </div>
          <button onClick={onClose} className="p-2 text-gray-400 hover:text-gray-600 rounded-lg" aria-label="إغلاق"><X size={18} /></button>
        </div>
        <form onSubmit={submit} className="p-5 space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5" htmlFor="item-name">اسم الصنف *</label>
            <input id="item-name" className={inputCls} value={form.name} onChange={set('name')} placeholder="مثال: راوتر MikroTik / هوائي نانو / شاحن 12V / كيبل شبكة" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5" htmlFor="item-unit">الوحدة</label>
            <input id="item-unit" className={inputCls} value={form.unit} onChange={set('unit')} placeholder="قطعة / متر / علبة" list="item-units" />
            <datalist id="item-units">
              <option value="قطعة" />
              <option value="متر" />
              <option value="علبة" />
              <option value="كرتون" />
            </datalist>
          </div>
          <div className="flex items-center justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl text-sm font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700">إلغاء</button>
            <button type="submit" disabled={mutation.isPending} className="btn btn-success flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium disabled:opacity-60">
              {mutation.isPending && <Loader2 size={14} className="animate-spin" />}
              إضافة الصنف
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

const MOVEMENT_TYPES = [
  { value: 'in', label: 'دخول (+)', hint: 'توريد جديد للمخزن' },
  { value: 'out', label: 'صرف (−)', hint: 'خروج لتركيب أو استخدام' },
  { value: 'adjust', label: 'تسوية', hint: 'تصحيح الكمية بعد جرد فعلي' },
]

function MovementModal({ warehouse, items, stock, onClose }) {
  const queryClient = useQueryClient()
  const [form, setForm] = useState({ item_id: items[0] ? String(items[0].id) : '', type: 'in', quantity: '', note: '' })
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))
  const currentQty = useMemo(() => {
    const row = (stock || []).find((s) => String(s.item_id) === String(form.item_id))
    return row ? Number(row.quantity) : 0
  }, [stock, form.item_id])
  const mutation = useMutation({
    mutationFn: (data) => warehousesApi.createMovement(warehouse.id, data),
    onSuccess: (resp) => {
      queryClient.invalidateQueries({ queryKey: ['warehouses'] })
      queryClient.invalidateQueries({ queryKey: ['warehouse', warehouse.id] })
      toast.success(`تم تسجيل الحركة — الكمية الآن ${fmtQty(resp.data?.quantity_after)}`)
      onClose()
    },
    onError: (err) => toast.error(err.response?.data?.error || 'حدث خطأ أثناء تسجيل الحركة'),
  })
  const submit = (e) => {
    e.preventDefault()
    if (!form.item_id) return toast.error('اختر الصنف أولاً')
    const q = Number(form.quantity)
    if (!Number.isFinite(q) || q < 0 || (form.type !== 'adjust' && q === 0)) return toast.error('أدخل كمية صحيحة أكبر من صفر')
    if (form.type === 'out' && q > currentQty) return toast.error(`الكمية المتاحة ${fmtQty(currentQty)} فقط`)
    mutation.mutate({ item_id: Number(form.item_id), type: form.type, quantity: q, note: form.note.trim() || null })
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50 modal-backdrop" onClick={onClose} />
      <div className="relative card w-full max-w-md animate-fade-in-scale" role="dialog" aria-modal="true" aria-label="حركة مخزون جديدة">
        <div className="flex items-center justify-between p-5 border-b border-gray-100 dark:border-gray-700/50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl gradient-primary flex items-center justify-center"><Boxes size={18} className="text-white" /></div>
            <div>
              <h2 className="text-lg font-bold text-gray-900 dark:text-white">حركة مخزون</h2>
              <p className="text-xs text-gray-500 dark:text-gray-400">{warehouse.name}</p>
            </div>
          </div>
          <button onClick={onClose} className="p-2 text-gray-400 hover:text-gray-600 rounded-lg" aria-label="إغلاق"><X size={18} /></button>
        </div>
        <form onSubmit={submit} className="p-5 space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5" htmlFor="mv-item">الصنف</label>
            <select id="mv-item" className={inputCls} value={form.item_id} onChange={set('item_id')}>
              {items.length === 0 && <option value="">لا توجد أصناف — أضف صنفًا أولًا</option>}
              {items.map((i) => <option key={i.id} value={String(i.id)}>{i.name} ({i.unit})</option>)}
            </select>
            <p className="text-[11px] text-gray-400 mt-1">المتاح حاليًا من الصنف المختار: <b>{fmtQty(currentQty)}</b></p>
          </div>
          <div>
            <span className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">نوع الحركة</span>
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="نوع الحركة">
              {MOVEMENT_TYPES.map((t) => (
                <button
                  key={t.value}
                  type="button"
                  role="radio"
                  aria-checked={form.type === t.value}
                  onClick={() => setForm((f) => ({ ...f, type: t.value }))}
                  className={`min-h-[44px] px-2 rounded-xl border text-sm font-bold transition-all ${form.type === t.value ? 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300 ring-2 ring-emerald-500/20' : 'border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-900/40 text-gray-600 dark:text-gray-300'}`}
                  title={t.hint}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5" htmlFor="mv-qty">
              {form.type === 'adjust' ? 'الكمية المستهدفة (بعد التسوية)' : 'الكمية'}
            </label>
            <input id="mv-qty" type="number" min="0" step="any" inputMode="decimal" dir="ltr" className={inputCls} value={form.quantity} onChange={set('quantity')} placeholder={form.type === 'adjust' ? `المتاح الآن ${fmtQty(currentQty)}` : 'مثال: 10'} />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">ملاحظة / سبب الحركة</label>
            <input className={inputCls} value={form.note} onChange={set('note')} placeholder="مثال: صرف لتركيب عميل / توريد من المورد / تلف" />
          </div>
          <div className="flex items-center justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl text-sm font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700">إلغاء</button>
            <button type="submit" disabled={mutation.isPending || items.length === 0} className="btn btn-success flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium disabled:opacity-60">
              {mutation.isPending && <Loader2 size={14} className="animate-spin" />}
              تسجيل الحركة
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default function WarehousesPage() {
  const queryClient = useQueryClient()
  const user = useAuthStore((s) => s.user)
  const isAdmin = user?.role === 'admin'
  const [search, setSearch] = useState('')
  const [showInactive, setShowInactive] = useState(false)
  const [selectedId, setSelectedId] = useState(null)
  const [warehouseForm, setWarehouseForm] = useState(false) // false | 'new' | warehouse
  const [itemFormOpen, setItemFormOpen] = useState(false)
  const [movementOpen, setMovementOpen] = useState(false)
  const [confirmDialog, setConfirmDialog] = useState(null)

  const { data: warehousesData, isLoading } = useQuery({
    queryKey: ['warehouses', search, showInactive],
    queryFn: () => warehousesApi.getAll({ search: search || undefined, include_inactive: showInactive ? 'true' : undefined }).then((r) => r.data),
  })
  const warehouses = warehousesData || []

  const { data: itemsData } = useQuery({
    queryKey: ['warehouse-items'],
    queryFn: () => warehousesApi.getItems().then((r) => r.data),
  })
  const items = itemsData || []

  const { data: sitesData } = useQuery({
    queryKey: ['sites', 'warehouse-form'],
    queryFn: () => sitesApi.getAll({ include_inactive: 'true', limit: 200 }).then((r) => r.data?.items ?? r.data ?? []),
  })
  const sites = Array.isArray(sitesData) ? sitesData : []

  const { data: warehouseDetail, isFetching: detailFetching } = useQuery({
    queryKey: ['warehouse', selectedId],
    queryFn: () => warehousesApi.getById(selectedId).then((r) => r.data),
    enabled: !!selectedId,
  })

  const deleteMutation = useMutation({
    mutationFn: (id) => warehousesApi.delete(id),
    onSuccess: (resp) => {
      queryClient.invalidateQueries({ queryKey: ['warehouses'] })
      queryClient.invalidateQueries({ queryKey: ['warehouse'] })
      toast.success(resp?.data?.archived ? 'تمت أرشفة المخزن (له حركات سابقة)' : 'تم حذف المخزن')
      if (resp?.data?.archived) setShowInactive(true)
      if (String(selectedId) === String(resp?.data?.id)) setSelectedId(null)
    },
    onError: (err) => toast.error(err.response?.data?.error || 'حدث خطأ أثناء الحذف'),
  })

  const totalQty = useMemo(
    () => warehouses.reduce((a, w) => a + Number(w.total_quantity || 0), 0),
    [warehouses]
  )

  return (
    <div className="p-4 sm:p-6 space-y-5">
      {/* الترويسة */}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <Warehouse size={24} className="text-primary" /> المخازن
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">مخازن المعدات والمواد — أصناف وكميات بحركات دخول وصرف وتسوية (التعديل للمدير فقط)</p>
        </div>
        {isAdmin && (
          <div className="flex items-center gap-2 flex-wrap">
            <button onClick={() => setItemFormOpen(true)} className="px-4 py-2.5 rounded-xl text-sm font-semibold border border-gray-200 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700/50 flex items-center gap-2">
              <Package size={16} /> صنف جديد
            </button>
            <button onClick={() => setWarehouseForm('new')} className="gradient-primary text-white px-4 py-2.5 rounded-xl text-sm font-semibold shadow-md shadow-primary/20 hover:opacity-90 transition-opacity flex items-center gap-2">
              <Plus size={17} /> إضافة مخزن
            </button>
          </div>
        )}
      </div>

      {/* إحصائيات سريعة */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="card p-4 flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-400"><Warehouse size={20} /></div>
          <div>
            <p className="text-xs text-gray-500 dark:text-gray-400">مخازن معروضة</p>
            <p className="text-lg font-bold text-gray-900 dark:text-white">{warehouses.length}</p>
          </div>
        </div>
        <div className="card p-4 flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-purple-50 text-purple-600 dark:bg-purple-500/10 dark:text-purple-400"><Package size={20} /></div>
          <div>
            <p className="text-xs text-gray-500 dark:text-gray-400">أصناف بالكتالوج</p>
            <p className="text-lg font-bold text-gray-900 dark:text-white">{items.length}</p>
          </div>
        </div>
        <div className="card p-4 flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400"><Boxes size={20} /></div>
          <div>
            <p className="text-xs text-gray-500 dark:text-gray-400">إجمالي الكميات بالمخازن المعروضة</p>
            <p className="text-lg font-bold text-gray-900 dark:text-white">{fmtQty(totalQty)}</p>
          </div>
        </div>
      </div>

      {/* البحث وإظهار المؤرشفة */}
      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative flex-1 min-w-[220px]">
          <Search size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ابحث باسم المخزن أو العنوان أو المسؤول…"
            className={`${inputCls} pr-9`}
            aria-label="بحث في المخازن"
          />
        </div>
        <label className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300 cursor-pointer px-2">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} className="w-4 h-4 accent-emerald-600" />
          إظهار المؤرشفة
        </label>
      </div>

      {/* قائمة المخازن */}
      {isLoading ? (
        <ListSkeleton rows={4} />
      ) : warehouses.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={Warehouse}
            title="لا توجد مخازن بعد"
            description={isAdmin ? 'أضف أول مخزن لتتبع المعدات والمواد المخزنة فيه' : 'لم ينشئ المدير أي مخازن بعد'}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {warehouses.map((w, idx) => (
            <div
              key={w.id}
              onClick={() => setSelectedId(w.id)}
              className={`card p-4 hover:shadow-lg transition-all duration-200 animate-fade-in cursor-pointer ${String(selectedId) === String(w.id) ? 'ring-2 ring-primary/40' : ''}`}
              style={{ animationDelay: `${idx * 0.03}s` }}
              title="انقر لعرض مخزون المخزن وحركاته"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className={`p-2 rounded-lg text-white shadow-sm flex-shrink-0 ${w.is_active !== false ? 'gradient-primary' : 'bg-gray-400'}`}>
                    <Warehouse size={17} />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-sm text-gray-900 dark:text-white truncate">{w.name}</h3>
                    {w.location_address && (
                      <p className="text-xs text-gray-400 dark:text-gray-500 flex items-center gap-1 mt-0.5">
                        <MapPin size={11} /> {w.location_address}
                      </p>
                    )}
                  </div>
                </div>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold flex-shrink-0 ${
                  w.is_active !== false
                    ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/20'
                    : 'bg-gray-100 text-gray-500 ring-1 ring-gray-400/20 dark:bg-gray-700/50 dark:text-gray-400 dark:ring-gray-600/20'
                }`}
                >
                  {w.is_active !== false ? 'نشط' : 'مؤرشف'}
                </span>
              </div>
              {w.site_name && <p className="text-xs text-gray-500 dark:text-gray-400 mt-2">الشبكة: {w.site_name}</p>}
              {w.manager_name && <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">المسؤول: {w.manager_name}{w.manager_phone ? ` — ${w.manager_phone}` : ''}</p>}
              <div className="mt-3 flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300">
                  <Package size={12} /> {w.items_count ?? 0} صنف
                </span>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">
                  <Boxes size={12} /> {fmtQty(w.total_quantity)} إجمالي
                </span>
              </div>
              <div className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-700/50 flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                <button onClick={() => setSelectedId(w.id)} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-primary hover:bg-blue-50 dark:hover:bg-blue-500/10 transition-colors">
                  <Eye size={12} /> عرض المخزون
                </button>
                {isAdmin && (
                  <>
                    <button onClick={() => setWarehouseForm(w)} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors">
                      <Pencil size={12} /> تعديل
                    </button>
                    <button
                      onClick={() => setConfirmDialog({
                        title: 'حذف/أرشفة المخزن؟',
                        message: `سيُحذف المخزن «${w.name}» — وإن كانت له حركات مخزون سابقة سيُؤرشَف بدل الحذف حفاظًا على سجل الجرد.`,
                        confirmLabel: 'نعم، تابع',
                        tone: 'danger',
                        run: () => deleteMutation.mutate(w.id),
                      })}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors mr-auto"
                    >
                      <Trash2 size={12} /> حذف
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* تفاصيل المخزن المختار: المخزون الحالي + آخر الحركات */}
      {selectedId && (
        <section className="card p-4 sm:p-5 space-y-4" aria-label="تفاصيل المخزن المختار">
          <div className="flex items-start justify-between gap-3 flex-wrap">
            <div>
              <h2 className="text-lg font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <Warehouse size={18} className="text-primary" />
                {warehouseDetail?.name || 'المخزن المختار'}
              </h2>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                {warehouseDetail?.site_name ? `الشبكة: ${warehouseDetail.site_name}` : 'بدون شبكة'}
                {warehouseDetail?.location_address ? ` — ${warehouseDetail.location_address}` : ''}
                {warehouseDetail?.manager_name ? ` — المسؤول: ${warehouseDetail.manager_name}` : ''}
              </p>
            </div>
            {isAdmin && warehouseDetail?.is_active !== false && (
              <button onClick={() => setMovementOpen(true)} className="btn btn-success flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium">
                <Plus size={16} /> حركة مخزون جديدة
              </button>
            )}
          </div>
          {detailFetching && !warehouseDetail ? (
            <ListSkeleton rows={3} />
          ) : !warehouseDetail ? (
            <p className="text-sm text-gray-400">تعذر جلب تفاصيل المخزن</p>
          ) : (
            <>
              <div className="overflow-x-auto rounded-xl border border-gray-100 dark:border-gray-700/60">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-gray-50 dark:bg-gray-800/60 text-gray-500 dark:text-gray-400 text-xs">
                      <th className="px-3 py-2 text-right font-bold">الصنف</th>
                      <th className="px-3 py-2 text-right font-bold">الوحدة</th>
                      <th className="px-3 py-2 text-right font-bold">الكمية الحالية</th>
                      <th className="px-3 py-2 text-right font-bold">آخر حركة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(warehouseDetail.stock || []).length === 0 && (
                      <tr><td colSpan={4} className="px-3 py-4 text-center text-gray-400">لا توجد أصناف مخزنة بعد — أضف حركة دخول لأول صنف</td></tr>
                    )}
                    {(warehouseDetail.stock || []).map((row) => (
                      <tr key={row.item_id} className="border-t border-gray-100 dark:border-gray-700/50">
                        <td className="px-3 py-2 font-medium text-gray-800 dark:text-gray-100">{row.name}</td>
                        <td className="px-3 py-2 text-gray-500 dark:text-gray-400">{row.unit}</td>
                        <td className="px-3 py-2 font-bold text-gray-900 dark:text-white">{fmtQty(row.quantity)}</td>
                        <td className="px-3 py-2 text-gray-500 dark:text-gray-400">{row.last_movement_at ? String(row.last_movement_at).slice(0, 16).replace('T', ' ') : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {(warehouseDetail.movements || []).length > 0 && (
                <div>
                  <h3 className="text-sm font-bold text-gray-800 dark:text-gray-100 mb-2">آخر الحركات</h3>
                  <ul className="space-y-1.5 text-xs text-gray-600 dark:text-gray-300">
                    {warehouseDetail.movements.map((m) => (
                      <li key={m.id} className="flex items-center gap-2 flex-wrap rounded-lg bg-gray-50 dark:bg-gray-800/60 px-3 py-2">
                        <span className={`font-bold ${m.type === 'in' ? 'text-emerald-600 dark:text-emerald-400' : m.type === 'out' ? 'text-red-500' : 'text-amber-600 dark:text-amber-400'}`}>
                          {m.type === 'in' ? `دخول +${fmtQty(m.quantity)}` : m.type === 'out' ? `صرف −${fmtQty(m.quantity)}` : `تسوية ${Number(m.quantity) > 0 ? '+' : ''}${fmtQty(m.quantity)}`}
                        </span>
                        <span className="font-medium text-gray-800 dark:text-gray-100">{m.item_name}</span>
                        <span>({m.unit})</span>
                        {m.note && <span className="text-gray-400">— {m.note}</span>}
                        <span className="mr-auto text-gray-400">{String(m.created_at || '').slice(0, 16).replace('T', ' ')}{m.created_by_name ? ` — ${m.created_by_name}` : ''}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {warehouseForm && (
        <WarehouseFormModal
          warehouse={warehouseForm === 'new' ? null : warehouseForm}
          sites={sites}
          onClose={() => setWarehouseForm(false)}
        />
      )}
      {itemFormOpen && <ItemFormModal onClose={() => setItemFormOpen(false)} />}
      {movementOpen && warehouseDetail && (
        <MovementModal
          warehouse={warehouseDetail}
          items={items}
          stock={warehouseDetail.stock || []}
          onClose={() => setMovementOpen(false)}
        />
      )}

      <ConfirmDialog
        open={!!confirmDialog}
        title={confirmDialog?.title}
        message={confirmDialog?.message}
        details={confirmDialog?.details || []}
        confirmLabel={confirmDialog?.confirmLabel}
        tone={confirmDialog?.tone}
        busy={deleteMutation.isPending}
        onClose={() => setConfirmDialog(null)}
        onConfirm={confirmDialog?.run}
      />
    </div>
  )
}
