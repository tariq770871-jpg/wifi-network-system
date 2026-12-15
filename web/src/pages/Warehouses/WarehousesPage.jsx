import { useEffect, useMemo, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { warehousesApi } from '../../services/warehouses.service'
import { sitesApi } from '../../services/sites.service'
import { usersApi } from '../../services/users.service'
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

// اختيار متسلسل موحّد: التصنيف الرئيسي (أجهزة/أسلاك...) ← الفرع (مودم/سويتش...)
function CascadeSelects({ categories = [], rootId, subId, onRootChange, onSubChange, idPrefix }) {
  const roots = categories.filter((c) => c.parent_id == null)
  const subs = rootId ? categories.filter((c) => String(c.parent_id) === String(rootId)) : []
  return (
    <>
      <div>
        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5" htmlFor={`${idPrefix}-root`}>التصنيف الرئيسي *</label>
        <select id={`${idPrefix}-root`} className={inputCls} value={rootId} onChange={(e) => onRootChange(e.target.value)}>
          <option value="">اختر التصنيف الرئيسي…</option>
          {roots.map((r) => <option key={r.id} value={String(r.id)}>{r.name}</option>)}
        </select>
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5" htmlFor={`${idPrefix}-sub`}>الفرع</label>
        <select id={`${idPrefix}-sub`} className={inputCls} value={subId} onChange={(e) => onSubChange(e.target.value)} disabled={!rootId}>
          <option value="">{rootId ? 'اختر الفرع…' : 'اختر التصنيف الرئيسي أولًا'}</option>
          {subs.map((s) => <option key={s.id} value={String(s.id)}>{s.name}</option>)}
        </select>
      </div>
    </>
  )
}

function ItemFormModal({ item = null, categories = [], units = [], presetCategoryId = '', onClose }) {
  const isEdit = !!item
  const queryClient = useQueryClient()
  const defaultUnit = units.find((u) => u.name === 'قطعة') || units[0]
  const [form, setForm] = useState({
    name: item?.name || '',
    unit_id: item?.unit_id ? String(item.unit_id) : (defaultUnit ? String(defaultUnit.id) : ''),
    category_id: item?.category_id ? String(item.category_id) : (presetCategoryId ? String(presetCategoryId) : ''),
    min_quantity: item?.min_quantity != null ? String(item.min_quantity) : '',
    is_active: item ? item.is_active !== false : true,
    notes: item?.notes || '',
  })
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))
  const roots = categories.filter((c) => c.parent_id == null)
  const presetSub = (form.category_id ? categories.find((c) => String(c.id) === String(form.category_id)) : null)
    || (presetCategoryId ? categories.find((c) => String(c.id) === String(presetCategoryId)) : null)
  const [rootId, setRootId] = useState(presetSub?.parent_id ? String(presetSub.parent_id) : '')
  const onRootChange = (v) => { setRootId(v); setForm((f) => ({ ...f, category_id: '' })) }
  const onSubChange = (v) => setForm((f) => ({ ...f, category_id: v }))
  const mutation = useMutation({
    mutationFn: (data) => (isEdit ? warehousesApi.updateItem(item.id, data) : warehousesApi.createItem(data)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['warehouse-items'] })
      queryClient.invalidateQueries({ queryKey: ['warehouses'] })
      queryClient.invalidateQueries({ queryKey: ['warehouse'] })
      toast.success(isEdit ? 'تم تحديث الصنف' : 'تمت إضافة الصنف إلى الكتالوج')
      onClose()
    },
    onError: (err) => toast.error(err.response?.data?.error || 'حدث خطأ أثناء الحفظ'),
  })
  const submit = (e) => {
    e.preventDefault()
    if (roots.length > 0 && !form.category_id) return toast.error('اختر التصنيف الرئيسي والفرع أولًا')
    if (!form.name.trim()) return toast.error('اسم النوع / الموديل مطلوب')
    mutation.mutate({
      name: form.name.trim(),
      unit_id: form.unit_id ? Number(form.unit_id) : null,
      category_id: form.category_id ? Number(form.category_id) : null,
      min_quantity: String(form.min_quantity).trim() === '' ? 0 : Number(form.min_quantity),
      ...(isEdit ? { is_active: form.is_active } : {}),
      notes: form.notes.trim() || null,
    })
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50 modal-backdrop" onClick={onClose} />
      <div className="relative card w-full max-w-md animate-fade-in-scale" role="dialog" aria-modal="true" aria-label="إضافة صنف">
        <div className="flex items-center justify-between p-5 border-b border-gray-100 dark:border-gray-700/50">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl gradient-primary flex items-center justify-center"><Package size={18} className="text-white" /></div>
            <h2 className="text-lg font-bold text-gray-900 dark:text-white">{isEdit ? 'تعديل الصنف' : 'صنف جديد'}</h2>
          </div>
          <button onClick={onClose} className="p-2 text-gray-400 hover:text-gray-600 rounded-lg" aria-label="إغلاق"><X size={18} /></button>
        </div>
        <form onSubmit={submit} className="p-5 space-y-4">
          <CascadeSelects
            categories={categories}
            rootId={rootId}
            subId={form.category_id}
            onRootChange={onRootChange}
            onSubChange={onSubChange}
            idPrefix="item"
          />
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5" htmlFor="item-name">النوع / الموديل *</label>
            <input id="item-name" className={inputCls} value={form.name} onChange={set('name')} placeholder="مثال: NanoStation M5 / راوتر RB4011 / شاحن 12V" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5" htmlFor="item-unit">الوحدة *</label>
            <select id="item-unit" className={inputCls} value={form.unit_id} onChange={set('unit_id')}>
              {units.length === 0 && <option value="">لا توجد وحدات — أضف وحدة أولًا</option>}
              {units.map((u) => <option key={u.id} value={String(u.id)}>{u.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5" htmlFor="item-min">الحد الأدنى للتنبيه (0 = بلا تنبيه)</label>
            <input id="item-min" type="number" min="0" step="any" inputMode="decimal" dir="ltr" className={inputCls} value={form.min_quantity} onChange={set('min_quantity')} placeholder="مثال: 5" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">ملاحظات</label>
            <input className={inputCls} value={form.notes} onChange={set('notes')} placeholder="أي تفاصيل إضافية عن الصنف…" />
          </div>
          {isEdit && (
            <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300 cursor-pointer">
              <input type="checkbox" checked={form.is_active} onChange={(e) => setForm((f) => ({ ...f, is_active: e.target.checked }))} className="w-4 h-4 accent-emerald-600" />
              الصنف نشط
            </label>
          )}
          <div className="flex items-center justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl text-sm font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700">إلغاء</button>
            <button type="submit" disabled={mutation.isPending} className="btn btn-success flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium disabled:opacity-60">
              {mutation.isPending && <Loader2 size={14} className="animate-spin" />}
              {isEdit ? 'حفظ التعديلات' : 'إضافة الصنف'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function CategoryFormModal({ category, parent, onClose }) {
  const isEdit = !!category
  const queryClient = useQueryClient()
  const [form, setForm] = useState({ name: category?.name || '', is_active: category ? category.is_active !== false : true })
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))
  const mutation = useMutation({
    mutationFn: (data) => (isEdit ? warehousesApi.updateCategory(category.id, data) : warehousesApi.createCategory(data)),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['warehouse-categories'] })
      queryClient.invalidateQueries({ queryKey: ['warehouses'] })
      toast.success(isEdit ? 'تم تحديث التصنيف' : 'تمت إضافة التصنيف')
      onClose()
    },
    onError: (err) => toast.error(err.response?.data?.error || 'حدث خطأ أثناء الحفظ'),
  })
  const submit = (e) => {
    e.preventDefault()
    if (!form.name.trim()) return toast.error('اسم التصنيف مطلوب')
    mutation.mutate(isEdit
      ? { name: form.name.trim(), is_active: form.is_active }
      : { name: form.name.trim(), parent_id: parent?.id || null })
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50 modal-backdrop" onClick={onClose} />
      <div className="relative card w-full max-w-md animate-fade-in-scale" role="dialog" aria-modal="true" aria-label={isEdit ? 'تعديل تصنيف' : 'إضافة تصنيف'}>
        <div className="flex items-center justify-between p-5 border-b border-gray-100 dark:border-gray-700/50">
          <h2 className="text-lg font-bold text-gray-900 dark:text-white">
            {isEdit ? 'تعديل التصنيف' : parent ? `فرع جديد تحت «${parent.name}»` : 'تصنيف رئيسي جديد'}
          </h2>
          <button onClick={onClose} className="p-2 text-gray-400 hover:text-gray-600 rounded-lg" aria-label="إغلاق"><X size={18} /></button>
        </div>
        <form onSubmit={submit} className="p-5 space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5" htmlFor="cat-name">اسم التصنيف *</label>
            <input id="cat-name" className={inputCls} value={form.name} onChange={set('name')} placeholder="مثال: هوائيات / شواحن ومحولات" />
          </div>
          {isEdit && (
            <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300 cursor-pointer">
              <input type="checkbox" checked={form.is_active} onChange={(e) => setForm((f) => ({ ...f, is_active: e.target.checked }))} className="w-4 h-4 accent-emerald-600" />
              التصنيف نشط
            </label>
          )}
          <div className="flex items-center justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl text-sm font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700">إلغاء</button>
            <button type="submit" disabled={mutation.isPending} className="btn btn-success flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium disabled:opacity-60">
              {mutation.isPending && <Loader2 size={14} className="animate-spin" />}
              {isEdit ? 'حفظ التعديلات' : 'إضافة التصنيف'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function CustodyIssueModal({ technicians, warehouses, items, categories = [], defaultWarehouseId, onClose }) {
  const queryClient = useQueryClient()
  const firstCat = items[0]?.category_id ? categories.find((c) => String(c.id) === String(items[0].category_id)) : null
  const [cascadeRootId, setCascadeRootId] = useState(firstCat?.parent_id ? String(firstCat.parent_id) : '')
  const [cascadeSubId, setCascadeSubId] = useState(firstCat ? String(firstCat.id) : '')
  const filteredItems = useMemo(() => {
    if (cascadeSubId) return items.filter((i) => String(i.category_id) === String(cascadeSubId))
    if (cascadeRootId) {
      const subIds = new Set(categories.filter((c) => String(c.parent_id) === String(cascadeRootId)).map((c) => String(c.id)))
      return items.filter((i) => subIds.has(String(i.category_id)))
    }
    return items
  }, [items, categories, cascadeRootId, cascadeSubId])
  const onCascadeRoot = (v) => {
    setCascadeRootId(v)
    setCascadeSubId('')
    const subIds = new Set(categories.filter((c) => String(c.parent_id) === String(v)).map((c) => String(c.id)))
    const first = items.find((i) => subIds.has(String(i.category_id)))
    setForm((f) => ({ ...f, item_id: first ? String(first.id) : '' }))
  }
  const onCascadeSub = (v) => {
    setCascadeSubId(v)
    const first = v ? items.find((i) => String(i.category_id) === String(v)) : items[0]
    setForm((f) => ({ ...f, item_id: first ? String(first.id) : '' }))
  }
  const [form, setForm] = useState({
    technician_id: technicians[0] ? String(technicians[0].id) : '',
    warehouse_id: defaultWarehouseId ? String(defaultWarehouseId) : (warehouses[0] ? String(warehouses[0].id) : ''),
    item_id: items[0] ? String(items[0].id) : '',
    quantity: '',
    notes: '',
  })
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))
  const selectedItem = items.find((i) => String(i.id) === String(form.item_id))
  const mutation = useMutation({
    mutationFn: (data) => warehousesApi.issueCustody(data),
    onSuccess: (resp) => {
      queryClient.invalidateQueries({ queryKey: ['warehouses'] })
      queryClient.invalidateQueries({ queryKey: ['warehouse'] })
      queryClient.invalidateQueries({ queryKey: ['warehouse-custody'] })
      toast.success(`تم تسليم العهدة — المتبقي بالمخزن ${fmtQty(resp.data?.quantity_after)}`)
      onClose()
    },
    onError: (err) => toast.error(err.response?.data?.error || 'حدث خطأ أثناء تسليم العهدة'),
  })
  const submit = (e) => {
    e.preventDefault()
    if (!form.technician_id) return toast.error('اختر الفني')
    if (!form.warehouse_id || !form.item_id) return toast.error('اختر المخزن والصنف')
    const q = Number(form.quantity)
    if (!Number.isFinite(q) || q <= 0) return toast.error('أدخل كمية عهدة صحيحة أكبر من صفر')
    mutation.mutate({
      technician_id: Number(form.technician_id),
      warehouse_id: Number(form.warehouse_id),
      item_id: Number(form.item_id),
      quantity: q,
      notes: form.notes.trim() || null,
    })
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50 modal-backdrop" onClick={onClose} />
      <div className="relative card w-full max-w-md animate-fade-in-scale" role="dialog" aria-modal="true" aria-label="تسليم عهدة لفني">
        <div className="flex items-center justify-between p-5 border-b border-gray-100 dark:border-gray-700/50">
          <h2 className="text-lg font-bold text-gray-900 dark:text-white">تسليم عهدة لفني</h2>
          <button onClick={onClose} className="p-2 text-gray-400 hover:text-gray-600 rounded-lg" aria-label="إغلاق"><X size={18} /></button>
        </div>
        <form onSubmit={submit} className="p-5 space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5" htmlFor="cust-tech">الفني</label>
            <select id="cust-tech" className={inputCls} value={form.technician_id} onChange={set('technician_id')}>
              {technicians.length === 0 && <option value="">لا يوجد فنيون مسجلون</option>}
              {technicians.map((t) => <option key={t.id} value={String(t.id)}>{t.full_name || t.username}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5" htmlFor="cust-wh">المخزن</label>
            <select id="cust-wh" className={inputCls} value={form.warehouse_id} onChange={set('warehouse_id')}>
              {warehouses.map((w) => <option key={w.id} value={String(w.id)}>{w.name}</option>)}
            </select>
          </div>
          <CascadeSelects
            categories={categories}
            rootId={cascadeRootId}
            subId={cascadeSubId}
            onRootChange={onCascadeRoot}
            onSubChange={onCascadeSub}
            idPrefix="cust"
          />
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5" htmlFor="cust-item">النوع / الموديل</label>
            <select id="cust-item" className={inputCls} value={form.item_id} onChange={set('item_id')}>
              {filteredItems.length === 0 && <option value="">لا توجد أنواع في هذا الفرع</option>}
              {filteredItems.map((i) => <option key={i.id} value={String(i.id)}>{i.name} ({i.unit_name || i.unit})</option>)}
            </select>
            {selectedItem && (
              <p className="text-[11px] text-gray-400 mt-1">الوحدة: <b>{selectedItem.unit_name || selectedItem.unit}</b>{selectedItem.category_path ? ` — ${selectedItem.category_path}` : ''}</p>
            )}
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5" htmlFor="cust-qty">الكمية المسلمة *</label>
            <input id="cust-qty" type="number" min="0" step="any" inputMode="decimal" dir="ltr" className={inputCls} value={form.quantity} onChange={set('quantity')} placeholder="مثال: 2" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">ملاحظة</label>
            <input className={inputCls} value={form.notes} onChange={set('notes')} placeholder="مثال: عهدة أول تركيب هذا الشهر" />
          </div>
          <div className="flex items-center justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl text-sm font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700">إلغاء</button>
            <button type="submit" disabled={mutation.isPending || items.length === 0} className="btn btn-success flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium disabled:opacity-60">
              {mutation.isPending && <Loader2 size={14} className="animate-spin" />}
              تسليم العهدة
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function TransferModal({ sourceWarehouse, warehouses, stock, onClose }) {
  const queryClient = useQueryClient()
  const destinations = warehouses.filter((w) => String(w.id) !== String(sourceWarehouse.id) && w.is_active !== false)
  const stockItems = (stock || []).filter((r) => Number(r.quantity) > 0)
  const [form, setForm] = useState({
    item_id: stockItems[0] ? String(stockItems[0].item_id) : '',
    to_warehouse_id: destinations[0] ? String(destinations[0].id) : '',
    quantity: '',
    note: '',
  })
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))
  const sourceQty = Number(stockItems.find((r) => String(r.item_id) === String(form.item_id))?.quantity || 0)
  const mutation = useMutation({
    mutationFn: (data) => warehousesApi.transferStock(sourceWarehouse.id, data),
    onSuccess: (resp) => {
      queryClient.invalidateQueries({ queryKey: ['warehouses'] })
      queryClient.invalidateQueries({ queryKey: ['warehouse'] })
      toast.success(`تم التحويل — المصدر الآن ${fmtQty(resp.data?.source_quantity_after)} والوجهة ${fmtQty(resp.data?.dest_quantity_after)}`)
      onClose()
    },
    onError: (err) => toast.error(err.response?.data?.error || 'حدث خطأ أثناء التحويل'),
  })
  const submit = (e) => {
    e.preventDefault()
    if (!form.item_id) return toast.error('اختر الصنف أولًا')
    if (!form.to_warehouse_id) return toast.error('اختر مخزن الوجهة')
    const q = Number(form.quantity)
    if (!Number.isFinite(q) || q <= 0) return toast.error('أدخل كمية تحويل صحيحة أكبر من صفر')
    if (q > sourceQty) return toast.error(`الكمية المتاحة بالمصدر ${fmtQty(sourceQty)} فقط`)
    mutation.mutate({ item_id: Number(form.item_id), to_warehouse_id: Number(form.to_warehouse_id), quantity: q, note: form.note.trim() || null })
  }
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50 modal-backdrop" onClick={onClose} />
      <div className="relative card w-full max-w-md animate-fade-in-scale" role="dialog" aria-modal="true" aria-label="تحويل بين مخازن">
        <div className="flex items-center justify-between p-5 border-b border-gray-100 dark:border-gray-700/50">
          <div>
            <h2 className="text-lg font-bold text-gray-900 dark:text-white">تحويل لمخزن آخر</h2>
            <p className="text-xs text-gray-500 dark:text-gray-400">من: {sourceWarehouse.name}</p>
          </div>
          <button onClick={onClose} className="p-2 text-gray-400 hover:text-gray-600 rounded-lg" aria-label="إغلاق"><X size={18} /></button>
        </div>
        <form onSubmit={submit} className="p-5 space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5" htmlFor="tr-item">الصنف (من مخزون المصدر)</label>
            <select id="tr-item" className={inputCls} value={form.item_id} onChange={set('item_id')}>
              {stockItems.length === 0 && <option value="">لا توجد كميات بالمصدر</option>}
              {stockItems.map((r) => <option key={r.item_id} value={String(r.item_id)}>{r.name} ({r.unit}) — متاح {fmtQty(r.quantity)}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5" htmlFor="tr-dest">مخزن الوجهة</label>
            <select id="tr-dest" className={inputCls} value={form.to_warehouse_id} onChange={set('to_warehouse_id')}>
              {destinations.length === 0 && <option value="">لا توجد مخازن وجهة أخرى</option>}
              {destinations.map((w) => <option key={w.id} value={String(w.id)}>{w.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5" htmlFor="tr-qty">الكمية المحوّلة *</label>
            <input id="tr-qty" type="number" min="0" step="any" inputMode="decimal" dir="ltr" className={inputCls} value={form.quantity} onChange={set('quantity')} placeholder={`المتاح بالمصدر ${fmtQty(sourceQty)}`} />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">ملاحظة</label>
            <input className={inputCls} value={form.note} onChange={set('note')} placeholder="مثال: نقل فائض لمخزن الفرع" />
          </div>
          <div className="flex items-center justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="px-4 py-2.5 rounded-xl text-sm font-medium text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700">إلغاء</button>
            <button type="submit" disabled={mutation.isPending || stockItems.length === 0 || destinations.length === 0} className="btn btn-success flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium disabled:opacity-60">
              {mutation.isPending && <Loader2 size={14} className="animate-spin" />}
              تنفيذ التحويل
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
  { value: 'damage', label: 'إتلاف', hint: 'صنف تالف أو مستهلك خارج الخدمة' },
  { value: 'adjust', label: 'تسوية', hint: 'تصحيح الكمية بعد جرد فعلي' },
]

function MovementModal({ warehouse, items, stock, categories = [], presetItemId = '', presetType = 'in', onClose }) {
  const queryClient = useQueryClient()
  const initialItem = items.find((i) => String(i.id) === String(presetItemId)) || items[0]
  const [form, setForm] = useState({ item_id: initialItem ? String(initialItem.id) : '', type: presetType || 'in', quantity: '', note: '' })
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))
  const firstCat = initialItem?.category_id ? categories.find((c) => String(c.id) === String(initialItem.category_id)) : null
  const [cascadeRootId, setCascadeRootId] = useState(firstCat?.parent_id ? String(firstCat.parent_id) : '')
  const [cascadeSubId, setCascadeSubId] = useState(firstCat ? String(firstCat.id) : '')
  const filteredItems = useMemo(() => {
    if (cascadeSubId) return items.filter((i) => String(i.category_id) === String(cascadeSubId))
    if (cascadeRootId) {
      const subIds = new Set(categories.filter((c) => String(c.parent_id) === String(cascadeRootId)).map((c) => String(c.id)))
      return items.filter((i) => subIds.has(String(i.category_id)))
    }
    return items
  }, [items, categories, cascadeRootId, cascadeSubId])
  const onCascadeRoot = (v) => {
    setCascadeRootId(v)
    setCascadeSubId('')
    const subIds = new Set(categories.filter((c) => String(c.parent_id) === String(v)).map((c) => String(c.id)))
    const first = items.find((i) => subIds.has(String(i.category_id)))
    setForm((f) => ({ ...f, item_id: first ? String(first.id) : '' }))
  }
  const onCascadeSub = (v) => {
    setCascadeSubId(v)
    const first = v ? items.find((i) => String(i.category_id) === String(v)) : items[0]
    setForm((f) => ({ ...f, item_id: first ? String(first.id) : '' }))
  }
  const selectedItem = items.find((i) => String(i.id) === String(form.item_id))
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
    if ((form.type === 'out' || form.type === 'damage') && q > currentQty) return toast.error(`الكمية المتاحة ${fmtQty(currentQty)} فقط`)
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
          <CascadeSelects
            categories={categories}
            rootId={cascadeRootId}
            subId={cascadeSubId}
            onRootChange={onCascadeRoot}
            onSubChange={onCascadeSub}
            idPrefix="mv"
          />
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5" htmlFor="mv-item">النوع / الموديل</label>
            <select id="mv-item" className={inputCls} value={form.item_id} onChange={set('item_id')}>
              {filteredItems.length === 0 && <option value="">لا توجد أنواع في هذا الفرع</option>}
              {filteredItems.map((i) => <option key={i.id} value={String(i.id)}>{i.name} ({i.unit_name || i.unit})</option>)}
            </select>
            <p className="text-[11px] text-gray-400 mt-1">
              الوحدة: <b>{selectedItem?.unit_name || selectedItem?.unit || '—'}</b> · المتاح حاليًا: <b>{fmtQty(currentQty)}</b>
            </p>
          </div>
          <div>
            <span className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">نوع الحركة</span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2" role="radiogroup" aria-label="نوع الحركة">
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
  const [itemForm, setItemForm] = useState(false) // false | {item, preset}
  const [movementState, setMovementState] = useState(false) // false | {itemId, type}
  const [transferOpen, setTransferOpen] = useState(false)
  const [confirmDialog, setConfirmDialog] = useState(null)

  const { data: warehousesData, isLoading } = useQuery({
    queryKey: ['warehouses', search, showInactive],
    queryFn: () => warehousesApi.getAll({ search: search || undefined, include_inactive: showInactive ? 'true' : undefined }).then((r) => r.data),
  })
  const warehouses = warehousesData || []

  // FIX UX: اختر أول مخزن تلقائيًا عند فتح التبويب حتى يكون قسم «المخزون الحالي» ظاهرًا فورًا دون بحث عن الزر
  useEffect(() => {
    if (!selectedId && warehouses.length > 0) setSelectedId(warehouses[0].id)
  }, [warehouses, selectedId])
  const selectWarehouse = (id) => {
    setSelectedId(id)
    setTimeout(() => {
      document.getElementById('warehouse-stock-detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 120)
  }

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

  const { data: categoriesData } = useQuery({
    queryKey: ['warehouse-categories'],
    queryFn: () => warehousesApi.getCategories({ include_inactive: 'true' }).then((r) => r.data),
  })
  const categories = categoriesData || []
  const categoryRoots = categories.filter((c) => c.parent_id == null)
  const subsOf = (pid) => categories.filter((c) => String(c.parent_id) === String(pid))

  const { data: unitsData } = useQuery({
    queryKey: ['warehouse-units'],
    queryFn: () => warehousesApi.getUnits({ include_inactive: 'true' }).then((r) => r.data),
  })
  const units = unitsData || []
  const activeUnits = units.filter((u) => u.is_active !== false)
  const inactiveUnits = units.filter((u) => u.is_active === false)

  const { data: custodyData } = useQuery({
    queryKey: ['warehouse-custody'],
    queryFn: () => warehousesApi.getCustody({ active: 'true' }).then((r) => r.data),
  })
  const custodies = custodyData || []

  const { data: techsData } = useQuery({
    queryKey: ['custody-technicians'],
    queryFn: () => usersApi.getAll({ limit: 200 }).then((r) => r.data?.items ?? r.data ?? []),
  })
  const technicians = (Array.isArray(techsData) ? techsData : []).filter((u) => u.role === 'technician')

  const [categoryForm, setCategoryForm] = useState(false) // false | {category,parent}
  const [custodyOpen, setCustodyOpen] = useState(false)
  const [newUnitName, setNewUnitName] = useState('')

  const archiveCategoryMutation = useMutation({
    mutationFn: (id) => warehousesApi.archiveCategory(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['warehouse-categories'] })
      queryClient.invalidateQueries({ queryKey: ['warehouse-items'] })
      toast.success('تمت أرشفة التصنيف')
    },
    onError: (err) => toast.error(err.response?.data?.error || 'حدث خطأ أثناء الأرشفة'),
  })
  const createUnitMutation = useMutation({
    mutationFn: (name) => warehousesApi.createUnit({ name }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['warehouse-units'] })
      setNewUnitName('')
      toast.success('تمت إضافة الوحدة')
    },
    onError: (err) => toast.error(err.response?.data?.error || 'حدث خطأ أثناء إضافة الوحدة'),
  })
  const archiveUnitMutation = useMutation({
    mutationFn: (id) => warehousesApi.archiveUnit(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['warehouse-units'] })
      toast.success('تمت أرشفة الوحدة')
    },
    onError: (err) => toast.error(err.response?.data?.error || 'حدث خطأ أثناء الأرشفة'),
  })
  const restoreUnitMutation = useMutation({
    mutationFn: (id) => warehousesApi.updateUnit(id, { is_active: true }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['warehouse-units'] })
      toast.success('تم تفعيل الوحدة من جديد')
    },
    onError: (err) => toast.error(err.response?.data?.error || 'حدث خطأ أثناء التفعيل'),
  })
  const restoreCategoryMutation = useMutation({
    mutationFn: (id) => warehousesApi.updateCategory(id, { is_active: true }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['warehouse-categories'] })
      toast.success('تم تفعيل التصنيف من جديد')
    },
    onError: (err) => toast.error(err.response?.data?.error || 'حدث خطأ أثناء التفعيل'),
  })
  const returnCustodyMutation = useMutation({
    mutationFn: (id) => warehousesApi.returnCustody(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['warehouses'] })
      queryClient.invalidateQueries({ queryKey: ['warehouse'] })
      queryClient.invalidateQueries({ queryKey: ['warehouse-custody'] })
      toast.success('تم إرجاع العهدة للمخزن')
    },
    onError: (err) => toast.error(err.response?.data?.error || 'حدث خطأ أثناء الإرجاع'),
  })

  const voidMutation = useMutation({
    mutationFn: (id) => warehousesApi.voidMovement(id, { reason: 'أُلغيت من واجهة المخازن' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['warehouses'] })
      queryClient.invalidateQueries({ queryKey: ['warehouse'] })
      toast.success('تم إلغاء الحركة وتصحيح الكميات')
    },
    onError: (err) => toast.error(err.response?.data?.error || 'حدث خطأ أثناء إلغاء الحركة'),
  })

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
            <button onClick={() => setItemForm({ item: null, preset: '' })} className="px-4 py-2.5 rounded-xl text-sm font-semibold border border-gray-200 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700/50 flex items-center gap-2">
              <Package size={16} /> صنف جديد
            </button>
            <button onClick={() => setWarehouseForm('new')} className="gradient-primary text-white px-4 py-2.5 rounded-xl text-sm font-semibold shadow-md shadow-primary/20 hover:opacity-90 transition-opacity flex items-center gap-2">
              <Plus size={17} /> إضافة مخزن
            </button>
          </div>
        )}
      </div>

      {/* إحصائيات سريعة */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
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
        <div className="card p-4 flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-400"><Package size={20} /></div>
          <div>
            <p className="text-xs text-gray-500 dark:text-gray-400">أصناف تحت الحد الأدنى</p>
            <p className="text-lg font-bold text-gray-900 dark:text-white">{warehouses.reduce((a, w) => a + Number(w.low_items_count || 0), 0)}</p>
          </div>
        </div>
      </div>

      {/* شجرة التصنيفات + الوحدات */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <section className="card p-4 sm:p-5 lg:col-span-2" aria-label="شجرة التصنيفات">
          <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
            <h2 className="font-bold text-gray-900 dark:text-white flex items-center gap-2"><Boxes size={17} className="text-primary" /> شجرة التصنيفات</h2>
            {isAdmin && (
              <button onClick={() => setCategoryForm({ category: null, parent: null })} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-primary hover:bg-blue-50 dark:hover:bg-blue-500/10">
                <Plus size={12} /> تصنيف رئيسي جديد
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            {categoryRoots.map((root) => (
              <div key={root.id} className={`rounded-xl border border-gray-100 dark:border-gray-700/60 p-3 ${root.is_active === false ? 'opacity-60' : ''}`}>
                <div className="flex items-center justify-between gap-1">
                  <h3 className="font-bold text-sm text-gray-900 dark:text-white">{root.name}</h3>
                  {isAdmin && (
                    <span className="flex items-center gap-0.5">
                      {root.is_active === false && (
                        <button onClick={() => restoreCategoryMutation.mutate(root.id)} className="px-1.5 py-1 rounded-lg text-[10px] font-bold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/10" title="تفعيل التصنيف">تفعيل</button>
                      )}
                      <button onClick={() => setCategoryForm({ category: null, parent: root })} className="p-1.5 rounded-lg text-primary hover:bg-blue-50 dark:hover:bg-blue-500/10" title="إضافة فرع" aria-label={`إضافة فرع تحت ${root.name}`}><Plus size={13} /></button>
                      <button onClick={() => setCategoryForm({ category: root, parent: null })} className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700" title="تعديل" aria-label={`تعديل ${root.name}`}><Pencil size={12} /></button>
                    </span>
                  )}
                </div>
                <ul className="mt-2 space-y-1">
                  {subsOf(root.id).length === 0 && <li className="text-[11px] text-gray-400">لا فروع بعد</li>}
                  {subsOf(root.id).map((sub) => (
                    <li key={sub.id} className={`flex items-center gap-1 rounded-lg bg-gray-50 dark:bg-gray-800/60 px-2 py-1.5 ${sub.is_active === false ? 'opacity-60' : ''}`}>
                      <span className={`text-xs font-medium text-gray-800 dark:text-gray-100 flex-1 truncate ${sub.is_active === false ? 'line-through' : ''}`}>{sub.name}</span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-white dark:bg-gray-700 text-gray-500 dark:text-gray-300 ring-1 ring-gray-200 dark:ring-gray-600">{sub.items_count ?? 0}</span>
                      {isAdmin && (
                        <>
                          <button onClick={() => setItemForm({ item: null, preset: String(sub.id) })} className="p-1 rounded-lg text-primary hover:bg-blue-50 dark:hover:bg-blue-500/10" title="إضافة نوع تحت هذا الفرع" aria-label={`إضافة نوع تحت ${sub.name}`}><Plus size={12} /></button>
                          <button onClick={() => setCategoryForm({ category: sub, parent: null })} className="p-1 rounded-lg text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700" title="تعديل" aria-label={`تعديل ${sub.name}`}><Pencil size={11} /></button>
                          {sub.is_active === false && (
                            <button onClick={() => restoreCategoryMutation.mutate(sub.id)} className="px-1 py-0.5 rounded-lg text-[10px] font-bold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/10" title="تفعيل الفرع">تفعيل</button>
                          )}
                          <button
                            onClick={() => setConfirmDialog({ title: 'أرشفة التصنيف؟', message: `سيُؤرشَف الفرع «${sub.name}» ويختفي من قوائم الاختيار. الأنواع المرتبطة تبقى بسجلها.`, confirmLabel: 'نعم، أرشِف', tone: 'danger', run: () => archiveCategoryMutation.mutate(sub.id) })}
                            className="p-1 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10" title="أرشفة" aria-label={`أرشفة ${sub.name}`}
                          ><Trash2 size={11} /></button>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>

        <section className="card p-4 sm:p-5" aria-label="وحدات القياس">
          <h2 className="font-bold text-gray-900 dark:text-white flex items-center gap-2 mb-3"><Package size={17} className="text-primary" /> وحدات القياس</h2>
          <div className="flex flex-wrap gap-1.5">
            {activeUnits.map((u) => (
              <span key={u.id} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-gray-50 dark:bg-gray-800 text-gray-700 dark:text-gray-200 ring-1 ring-gray-200 dark:ring-gray-600">
                {u.name}
                {isAdmin && (
                  <button
                    onClick={() => setConfirmDialog({ title: 'أرشفة الوحدة؟', message: `ستُؤرشَف وحدة «${u.name}» وتختفي من قوائم الاختيار. الأصناف المرتبطة بها تبقى بوحدتها المسجلة.`, confirmLabel: 'نعم، أرشِف', tone: 'danger', run: () => archiveUnitMutation.mutate(u.id) })}
                    className="text-red-500 hover:text-red-600"
                    aria-label={`أرشفة وحدة ${u.name}`}
                  ><X size={11} /></button>
                )}
              </span>
            ))}
            {activeUnits.length === 0 && <span className="text-xs text-gray-400">لا توجد وحدات نشطة بعد</span>}
            {inactiveUnits.length > 0 && (
              <>
                <span className="w-full text-[11px] text-gray-400 mt-1">مؤرشفة (يمكن للمدير تفعيلها):</span>
                {inactiveUnits.map((u) => (
                  <span key={u.id} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-gray-50 dark:bg-gray-800 text-gray-400 ring-1 ring-gray-200 dark:ring-gray-600 line-through">
                    {u.name}
                    {isAdmin && (
                      <button
                        onClick={() => restoreUnitMutation.mutate(u.id)}
                        className="text-emerald-600 dark:text-emerald-400 font-bold no-underline hover:underline"
                        aria-label={`تفعيل وحدة ${u.name}`}
                      >تفعيل</button>
                    )}
                  </span>
                ))}
              </>
            )}
          </div>
          {isAdmin && (
            <form
              className="flex items-center gap-2 mt-3"
              onSubmit={(e) => { e.preventDefault(); if (newUnitName.trim()) createUnitMutation.mutate(newUnitName.trim()) }}
            >
              <input value={newUnitName} onChange={(e) => setNewUnitName(e.target.value)} className={inputCls} placeholder="وحدة جديدة: مثال حبة / لفة" aria-label="اسم الوحدة الجديدة" />
              <button type="submit" disabled={createUnitMutation.isPending || !newUnitName.trim()} className="btn btn-success px-3 py-2.5 rounded-xl text-sm font-medium disabled:opacity-60 flex items-center gap-1 whitespace-nowrap">
                <Plus size={14} /> إضافة
              </button>
            </form>
          )}
        </section>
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
              onClick={() => selectWarehouse(w.id)}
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
                {Number(w.low_items_count) > 0 && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-400">
                    <Package size={12} /> {w.low_items_count} تحت الحد
                  </span>
                )}
              </div>
              <div className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-700/50 flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                <button onClick={() => selectWarehouse(w.id)} className="btn btn-primary flex items-center gap-1 px-3 py-1.5 rounded-lg text-[11px] font-bold">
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
        <section id="warehouse-stock-detail" className="card p-4 sm:p-5 space-y-4" aria-label="تفاصيل المخزن المختار">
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
              <>
                <button onClick={() => setMovementState({ itemId: '', type: 'in' })} className="btn btn-success flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium">
                  <Plus size={16} /> حركة مخزون جديدة
                </button>
                <button onClick={() => setTransferOpen(true)} className="px-4 py-2.5 rounded-xl text-sm font-semibold border border-gray-200 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700/50 flex items-center gap-2">
                  تحويل لمخزن آخر
                </button>
              </>
            )}
          </div>
          {detailFetching && !warehouseDetail ? (
            <ListSkeleton rows={3} />
          ) : !warehouseDetail ? (
            <p className="text-sm text-gray-400">تعذر جلب تفاصيل المخزن</p>
          ) : (
            <>
              <h3 className="text-sm font-bold text-gray-800 dark:text-gray-100">المخزون الحالي</h3>
              <div className="overflow-x-auto rounded-xl border border-gray-100 dark:border-gray-700/60">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-gray-50 dark:bg-gray-800/60 text-gray-500 dark:text-gray-400 text-xs">
                      <th className="px-3 py-2 text-right font-bold">الصنف</th>
                      <th className="px-3 py-2 text-right font-bold">التصنيف</th>
                      <th className="px-3 py-2 text-right font-bold">الوحدة</th>
                      <th className="px-3 py-2 text-right font-bold">الكمية الحالية</th>
                      <th className="px-3 py-2 text-right font-bold">آخر حركة</th>
                      {isAdmin && <th className="px-3 py-2 text-right font-bold">إجراءات</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {(warehouseDetail.stock || []).length === 0 && (
                      <tr><td colSpan={isAdmin ? 6 : 5} className="px-3 py-4 text-center text-gray-400">لا توجد أصناف مخزنة بعد — أضف حركة دخول لأول صنف</td></tr>
                    )}
                    {(warehouseDetail.stock || []).map((row) => (
                      <tr key={row.item_id} className="border-t border-gray-100 dark:border-gray-700/50">
                        <td className="px-3 py-2 font-medium text-gray-800 dark:text-gray-100">{row.name}</td>
                        <td className="px-3 py-2 text-gray-500 dark:text-gray-400">{row.category_path || 'بدون تصنيف'}</td>
                        <td className="px-3 py-2 text-gray-500 dark:text-gray-400">{row.unit}</td>
                        <td className="px-3 py-2 font-bold text-gray-900 dark:text-white">
                          {fmtQty(row.quantity)}
                          {row.low_stock && <span className="mr-2 px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-50 text-red-600 ring-1 ring-red-500/25 dark:bg-red-500/10 dark:text-red-400">منخفض</span>}
                        </td>
                        <td className="px-3 py-2 text-gray-500 dark:text-gray-400">{row.last_movement_at ? String(row.last_movement_at).slice(0, 16).replace('T', ' ') : '—'}</td>
                        {isAdmin && (
                          <td className="px-3 py-2">
                            <div className="flex items-center gap-1">
                              <button onClick={() => setMovementState({ itemId: String(row.item_id), type: 'adjust' })} className="px-2 py-1 rounded-lg text-[11px] font-bold text-primary hover:bg-blue-50 dark:hover:bg-blue-500/10">تعديل الكمية</button>
                              <button onClick={() => setItemForm({ item: items.find((i) => String(i.id) === String(row.item_id)) || { id: row.item_id, name: row.name, min_quantity: row.min_quantity, is_active: true }, preset: '' })} className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700" title="تعديل الصنف" aria-label="تعديل الصنف"><Pencil size={12} /></button>
                            </div>
                          </td>
                        )}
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
                      <li key={m.id} className={`flex items-center gap-2 flex-wrap rounded-lg bg-gray-50 dark:bg-gray-800/60 px-3 py-2 ${m.voided_at ? 'opacity-55' : ''}`}>
                        <span className={`font-bold ${m.type === 'in' ? 'text-emerald-600 dark:text-emerald-400' : m.type === 'out' || m.type === 'damage' ? 'text-red-500' : 'text-amber-600 dark:text-amber-400'} ${m.voided_at ? 'line-through' : ''}`}>
                          {m.type === 'in' ? `دخول +${fmtQty(m.quantity)}` : m.type === 'out' ? `صرف −${fmtQty(m.quantity)}` : m.type === 'damage' ? `إتلاف −${fmtQty(m.quantity)}` : `تسوية ${Number(m.quantity) > 0 ? '+' : ''}${fmtQty(m.quantity)}`}
                        </span>
                        <span className="font-medium text-gray-800 dark:text-gray-100">{m.item_name}</span>
                        <span>({m.unit})</span>
                        {m.note && <span className="text-gray-400">— {m.note}</span>}
                        {m.voided_at && <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-red-50 text-red-600 ring-1 ring-red-500/25 dark:bg-red-500/10 dark:text-red-400">ملغاة</span>}
                        <span className="mr-auto text-gray-400">{String(m.created_at || '').slice(0, 16).replace('T', ' ')}{m.created_by_name ? ` — ${m.created_by_name}` : ''}</span>
                        {isAdmin && !m.voided_at && !m.custody_id && (
                          <button
                            onClick={() => setConfirmDialog({
                              title: 'إلغاء هذه الحركة؟',
                              message: `ستُلغى حركة «${m.item_name}» وتُصحَّح الكميات فورًا. ستبقى الحركة ظاهرة موسومة «ملغاة» في السجل.`,
                              confirmLabel: 'نعم، ألغِ الحركة',
                              tone: 'danger',
                              run: () => voidMutation.mutate(m.id),
                            })}
                            className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10"
                          >
                            <X size={11} /> إلغاء
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* كتالوج الأصناف (الأنواع/الموديلات) */}
      <section className="card p-4 sm:p-5 space-y-3" aria-label="كتالوج الأصناف">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="font-bold text-gray-900 dark:text-white flex items-center gap-2"><Package size={17} className="text-primary" /> كتالوج الأصناف</h2>
          {isAdmin && (
            <button onClick={() => setItemForm({ item: null, preset: '' })} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-primary hover:bg-blue-50 dark:hover:bg-blue-500/10">
              <Plus size={12} /> صنف جديد
            </button>
          )}
        </div>
        {items.length === 0 ? (
          <p className="text-sm text-gray-400">لا توجد أصناف بعد — أضف أول صنف من زر «صنف جديد» (اختر فيه التصنيف الرئيسي ثم الفرع ثم النوع/الموديل والوحدة).</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-gray-100 dark:border-gray-700/60">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-gray-50 dark:bg-gray-800/60 text-gray-500 dark:text-gray-400 text-xs">
                  <th className="px-3 py-2 text-right font-bold">النوع / الموديل</th>
                  <th className="px-3 py-2 text-right font-bold">التصنيف</th>
                  <th className="px-3 py-2 text-right font-bold">الوحدة</th>
                  <th className="px-3 py-2 text-right font-bold">الحد الأدنى</th>
                  <th className="px-3 py-2 text-right font-bold">الحالة</th>
                  {isAdmin && <th className="px-3 py-2 text-right font-bold">إجراءات</th>}
                </tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.id} className="border-t border-gray-100 dark:border-gray-700/50">
                    <td className="px-3 py-2 font-medium text-gray-800 dark:text-gray-100">{i.name}</td>
                    <td className="px-3 py-2 text-gray-500 dark:text-gray-400">{i.category_path || 'بدون تصنيف'}</td>
                    <td className="px-3 py-2 text-gray-500 dark:text-gray-400">{i.unit_name || i.unit}</td>
                    <td className="px-3 py-2 text-gray-500 dark:text-gray-400">{Number(i.min_quantity) > 0 ? fmtQty(i.min_quantity) : '—'}</td>
                    <td className="px-3 py-2">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${i.is_active !== false ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400' : 'bg-gray-100 text-gray-500 ring-1 ring-gray-400/20 dark:bg-gray-700/50 dark:text-gray-400'}`}>
                        {i.is_active !== false ? 'نشط' : 'مؤرشف'}
                      </span>
                    </td>
                    {isAdmin && (
                      <td className="px-3 py-2">
                        <button onClick={() => setItemForm({ item: i, preset: '' })} className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700">
                          <Pencil size={12} /> تعديل
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* العهد المسلمة للفنيين (نشطة) */}
      <section className="card p-4 sm:p-5 space-y-3" aria-label="عهد الفنيين">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="font-bold text-gray-900 dark:text-white flex items-center gap-2"><Package size={17} className="text-primary" /> العهد المسلمة للفنيين</h2>
          {isAdmin && (
            <button onClick={() => setCustodyOpen(true)} className="btn btn-success flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium">
              <Plus size={16} /> تسليم عهدة جديدة
            </button>
          )}
        </div>
        {custodies.length === 0 ? (
          <p className="text-sm text-gray-400">لا توجد عهد نشطة حاليًا — تُسجَّل العهدات عند إضافة فني جديد أو من زر «تسليم عهدة جديدة» هنا.</p>
        ) : (
          <ul className="space-y-1.5 text-sm">
            {custodies.map((c) => (
              <li key={c.id} className="flex items-center gap-2 flex-wrap rounded-lg bg-gray-50 dark:bg-gray-800/60 px-3 py-2">
                <span className="font-bold text-gray-900 dark:text-white">{c.technician_name}</span>
                <span className="text-gray-600 dark:text-gray-300">{c.item_name} ({c.unit}) × {fmtQty(c.quantity)}</span>
                <span className="text-gray-400 text-xs">{c.warehouse_name} — منذ {String(c.issued_at || '').slice(0, 16).replace('T', ' ')}</span>
                {c.notes && <span className="text-gray-400 text-xs">— {c.notes}</span>}
                {isAdmin && (
                  <button
                    onClick={() => setConfirmDialog({
                      title: 'إرجاع العهدة للمخزن؟',
                      message: `ستُعاد ${fmtQty(c.quantity)} من «${c.item_name}» إلى مخزن «${c.warehouse_name}» وتُغلق عهدة ${c.technician_name}.`,
                      confirmLabel: 'نعم، إرجاع',
                      tone: 'success',
                      run: () => returnCustodyMutation.mutate(c.id),
                    })}
                    className="mr-auto flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/10"
                  >
                    إرجاع للمخزن
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {warehouseForm && (
        <WarehouseFormModal
          warehouse={warehouseForm === 'new' ? null : warehouseForm}
          sites={sites}
          onClose={() => setWarehouseForm(false)}
        />
      )}
      {itemForm && (
        <ItemFormModal
          item={itemForm.item || null}
          categories={categories.filter((c) => c.is_active !== false)}
          units={activeUnits}
          presetCategoryId={itemForm.preset || ''}
          onClose={() => setItemForm(false)}
        />
      )}
      {categoryForm && (
        <CategoryFormModal
          category={categoryForm.category}
          parent={categoryForm.parent}
          onClose={() => setCategoryForm(false)}
        />
      )}
      {custodyOpen && (
        <CustodyIssueModal
          technicians={technicians}
          warehouses={warehouses}
          items={items}
          categories={categories.filter((c) => c.is_active !== false)}
          defaultWarehouseId={selectedId}
          onClose={() => setCustodyOpen(false)}
        />
      )}
      {movementState && warehouseDetail && (
        <MovementModal
          warehouse={warehouseDetail}
          items={items}
          stock={warehouseDetail.stock || []}
          categories={categories.filter((c) => c.is_active !== false)}
          presetItemId={movementState.itemId || ''}
          presetType={movementState.type || 'in'}
          onClose={() => setMovementState(false)}
        />
      )}
      {transferOpen && warehouseDetail && (
        <TransferModal
          sourceWarehouse={warehouseDetail}
          warehouses={warehouses}
          stock={warehouseDetail.stock || []}
          onClose={() => setTransferOpen(false)}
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
