import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useAuthStore } from '../../hooks/useAuth'
import { useSiteStore } from '../../hooks/useSiteStore'
import { networkRoutesApi } from '../../services/network-routes.service'
import { sitesApi } from '../../services/sites.service'
import { devicesApi } from '../../services/devices.service'
import ConfirmDialog from '../../components/ConfirmDialog'
import toast from 'react-hot-toast'
import {
  GitBranch, Plus, Loader2, Pencil, Trash2, Activity, Bell, RefreshCw,
  Inbox, MapPin, Router, Clock, CheckCircle2, AlertTriangle, X,
} from 'lucide-react'

const EMPTY_FORM = {
  name: '',
  site_id: '',
  anchor_device_id: '',
  outage_threshold_pct: 70,
  confirm_cycles: 2,
  confirm_seconds: 60,
  notes: '',
}

const STATUS_META = {
  healthy: {
    label: 'صحيح',
    cls: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/20',
  },
  partial_outage: {
    label: 'انقطاع جزئي',
    cls: 'bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/20',
  },
  full_outage: {
    label: 'سقوط كامل',
    cls: 'bg-red-50 text-red-700 ring-red-600/20 dark:bg-red-500/10 dark:text-red-400 dark:ring-red-500/20',
  },
}

const EVENT_LABEL = { full_outage: 'سقوط كامل', partial_outage: 'انقطاع جزئي', recovered: 'عودة المسار' }

function fmtTime(value) {
  if (!value) return '—'
  try {
    return new Date(value).toLocaleString('ar-SA', {
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    })
  } catch {
    return String(value)
  }
}

// الهاتف أولاً: حجم أصغر لتبقى كل البيانات ظاهرة دون تمرير أفقي
const inputCls = 'w-full px-2.5 py-1.5 sm:px-3 sm:py-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-xs sm:text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-primary/30 outline-none'

function RouteFormModal({ route, defaultSiteId, sites, devices, onClose, onSaved }) {
  const [form, setForm] = useState(() => ({
    ...EMPTY_FORM,
    ...(route || {}),
    // المسار الجديد يرث شبكة المبدّل/فلتر الصفحة، والتعديل يحتفظ بشبكته الأصلية
    site_id: route ? (route.site_id || '') : (defaultSiteId || ''),
    anchor_device_id: route?.anchor_device_id || '',
  }))
  const [saving, setSaving] = useState(false)
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }))

  const submit = async (e) => {
    e.preventDefault()
    if (!form.name.trim()) return toast.error('اسم المسار مطلوب')
    if (Number(form.confirm_cycles) < 2) return toast.error('التأكيد يحتاج دورتين متتاليتين على الأقل')
    setSaving(true)
    try {
      const payload = {
        name: form.name.trim(),
        site_id: form.site_id ? Number(form.site_id) : null,
        anchor_device_id: form.anchor_device_id ? Number(form.anchor_device_id) : null,
        outage_threshold_pct: Number(form.outage_threshold_pct),
        confirm_cycles: Number(form.confirm_cycles),
        confirm_seconds: Number(form.confirm_seconds),
        notes: form.notes?.trim() || null,
      }
      if (route) await networkRoutesApi.update(route.id, payload)
      else await networkRoutesApi.create(payload)
      toast.success(route ? 'تم تعديل المسار' : 'تم إنشاء المسار')
      onSaved()
    } catch (err) {
      toast.error(err.response?.data?.error || 'تعذر حفظ المسار', { duration: 6000 })
    } finally {
      setSaving(false)
    }
  }

  const siteDevices = devices.filter((d) => !form.site_id || d.site_id === Number(form.site_id))

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50" onMouseDown={onClose}>
      <div
        className="card w-full max-w-lg max-h-[92vh] overflow-y-auto p-3.5 sm:p-5 animate-fade-in-scale"
        role="dialog"
        aria-modal="true"
        aria-label={route ? 'تعديل المسار' : 'إضافة مسار'}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-base sm:text-lg font-bold text-gray-900 dark:text-white">{route ? 'تعديل المسار' : 'إضافة مسار'}</h2>
          <button onClick={onClose} className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700" aria-label="إغلاق">
            <X size={18} />
          </button>
        </div>
        <form onSubmit={submit} className="space-y-3">
          <div>
            <label className="block text-[10px] sm:text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1 sm:mb-1.5">اسم المسار</label>
            <input className={inputCls} value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="مثال: المسار الرئيسي" />
          </div>
          <div>
            <label className="block text-[10px] sm:text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1 sm:mb-1.5">الشبكة / الموقع</label>
            <select className={inputCls} value={form.site_id} onChange={(e) => { set('site_id', e.target.value); set('anchor_device_id', '') }}>
              <option value="">كل الشبكات</option>
              {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-[10px] sm:text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1 sm:mb-1.5">جهاز الارتكاز (اختياري)</label>
            <select className={inputCls} value={form.anchor_device_id} onChange={(e) => set('anchor_device_id', e.target.value)}>
              <option value="">لا يوجد</option>
              {siteDevices.map((d) => <option key={d.id} value={d.id}>{d.name}{d.ip_address ? ` — ${d.ip_address}` : ''}</option>)}
            </select>
            <p className="text-[10px] text-gray-400 mt-1">انقطاع هذا الجهاز وحده يُعتبر سقوطاً كاملاً للمسار</p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[10px] sm:text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1 sm:mb-1.5">عتبة السقوط %</label>
              <input type="number" min="1" max="100" step="0.5" className={inputCls} value={form.outage_threshold_pct} onChange={(e) => set('outage_threshold_pct', e.target.value)} />
            </div>
            <div>
              <label className="block text-[10px] sm:text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1 sm:mb-1.5">دورات التأكيد</label>
              <input type="number" min="2" max="50" className={inputCls} value={form.confirm_cycles} onChange={(e) => set('confirm_cycles', e.target.value)} />
            </div>
            <div>
              <label className="block text-[10px] sm:text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1 sm:mb-1.5">مهلة التأكيد (ثانية)</label>
              <input type="number" min="0" max="3600" className={inputCls} value={form.confirm_seconds} onChange={(e) => set('confirm_seconds', e.target.value)} />
            </div>
          </div>
          <p className="text-[10px] sm:text-[11px] text-gray-500 dark:text-gray-400">
            لا يُعتمد تغيير الحالة ولا يُرسل تنبيه إلا بعد تكرار الحالة في كل الدورات وانقضاء المهلة — هذا يمنع التنبيهات اللحظية الكاذبة.
          </p>
          <div>
            <label className="block text-[10px] sm:text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1 sm:mb-1.5">ملاحظات</label>
            <textarea rows="2" className={inputCls} value={form.notes || ''} onChange={(e) => set('notes', e.target.value)} />
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-lg text-sm text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700">إلغاء</button>
            <button type="submit" disabled={saving} className="gradient-primary text-white px-5 py-2 rounded-lg text-sm font-semibold disabled:opacity-60 flex items-center gap-2">
              {saving && <Loader2 size={15} className="animate-spin" />}
              حفظ
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

function AlertsModal({ route, onClose }) {
  const { data, isLoading } = useQuery({
    queryKey: ['network-route-alerts', route.id],
    queryFn: () => networkRoutesApi.getAlerts(route.id, 50),
    refetchInterval: 15000,
    refetchIntervalInBackground: false,
  })
  const alerts = Array.isArray(data?.data) ? data.data : []

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/50" onMouseDown={onClose}>
      <div
        className="card w-full max-w-2xl max-h-[88vh] overflow-y-auto p-3.5 sm:p-5 animate-fade-in-scale"
        role="dialog"
        aria-modal="true"
        aria-label="سجل تنبيهات المسار"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-base sm:text-lg font-bold text-gray-900 dark:text-white">سجل تنبيهات المسار</h2>
            <p className="text-xs text-gray-500 mt-0.5">{route.name} — {route.site_name || 'كل الشبكات'}</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700" aria-label="إغلاق">
            <X size={18} />
          </button>
        </div>
        {isLoading ? (
          <div className="flex justify-center py-10"><Loader2 size={24} className="animate-spin text-primary" /></div>
        ) : alerts.length === 0 ? (
          <p className="text-sm text-gray-500 text-center py-10">لا توجد تنبيهات مسجلة لهذا المسار</p>
        ) : (
          <div className="space-y-2">
            {alerts.map((a) => (
              <div key={a.id} className="p-2.5 sm:p-3 rounded-xl border border-gray-100 dark:border-gray-700/50 bg-gray-50/50 dark:bg-gray-800/30">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ring-1 ${STATUS_META[a.status]?.cls || STATUS_META.healthy.cls}`}>
                    {EVENT_LABEL[a.event_type] || a.event_type}
                  </span>
                  <span className="text-[11px] text-gray-400 flex items-center gap-1"><Clock size={11} /> {fmtTime(a.created_at)}</span>
                </div>
                <p className="text-[11px] sm:text-xs text-gray-700 dark:text-gray-200 mt-2 leading-relaxed break-words">{a.message}</p>
                <p className="text-[10px] sm:text-[11px] text-gray-400 mt-1 break-words">
                  الأجهزة المنقطعة: {a.offline_count} / {a.total_devices}
                  {Array.isArray(a.offline_devices) && a.offline_devices.length > 0
                    ? ` — ${a.offline_devices.map((d) => `${d.name}${d.ip ? ` (${d.ip})` : ''}`).join('، ')}`
                    : ''}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}


function BranchManager({ routes, canEdit }) {
  const qc = useQueryClient()
  const [routeId, setRouteId] = useState('')
  const [name, setName] = useState('')
  const [editing, setEditing] = useState(null)
  const { data, isLoading } = useQuery({
    queryKey: ['network-branches', routeId],
    queryFn: () => networkRoutesApi.listBranches(routeId ? { route_id: routeId } : {}).then((r) => r.data),
  })
  const branches = Array.isArray(data) ? data : (data?.data || [])
  const saveMut = useMutation({
    mutationFn: () => editing
      ? networkRoutesApi.updateBranch(editing.id, { name, route_id: routeId || editing.route_id })
      : networkRoutesApi.createBranch({ name, route_id: Number(routeId) }),
    onSuccess: () => {
      toast.success(editing ? 'تم تحديث الفرع' : 'تم إضافة الفرع')
      setName(''); setEditing(null)
      qc.invalidateQueries({ queryKey: ['network-branches'] })
      qc.invalidateQueries({ queryKey: ['devices'] })
    },
    onError: (err) => toast.error(err.response?.data?.error || 'فشل حفظ الفرع')
  })
  const delMut = useMutation({
    mutationFn: (id) => networkRoutesApi.deleteBranch(id),
    onSuccess: () => { toast.success('تم حذف الفرع'); qc.invalidateQueries({ queryKey: ['network-branches'] }); qc.invalidateQueries({ queryKey: ['devices'] }) },
    onError: (err) => toast.error(err.response?.data?.error || 'فشل حذف الفرع')
  })

  return (
    <div className="card p-4 space-y-3">
      <div>
        <h2 className="text-base font-bold text-gray-900 dark:text-white">الفروع (مسار → فرع)</h2>
        <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">إدارة الفروع تحت المسارات. التسلسل: شبكة → مسار → فرع.</p>
      </div>
      <div className="flex flex-wrap gap-2 items-end">
        <label className="text-xs">
          <span className="block mb-1 text-gray-600 dark:text-gray-300">المسار</span>
          <select value={routeId} onChange={(e)=>setRouteId(e.target.value)} className="px-3 py-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-sm min-w-[220px]">
            <option value="">كل المسارات</option>
            {routes.map(r => <option key={r.id} value={r.id}>{r.site_name ? r.site_name + ' / ' : ''}{r.name}</option>)}
          </select>
        </label>
        {canEdit && (
          <>
            <label className="text-xs flex-1 min-w-[200px]">
              <span className="block mb-1 text-gray-600 dark:text-gray-300">{editing ? 'تعديل اسم الفرع' : 'اسم فرع جديد'}</span>
              <input value={name} onChange={(e)=>setName(e.target.value)} className="w-full px-3 py-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-sm" placeholder="مثال: فرع الوادي" />
            </label>
            <button type="button" disabled={saveMut.isPending || !name.trim() || (!editing && !routeId)} onClick={()=>saveMut.mutate()} className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-bold disabled:opacity-50">
              {editing ? 'حفظ' : 'إضافة فرع'}
            </button>
            {editing && <button type="button" onClick={()=>{setEditing(null); setName('')}} className="px-3 py-2 rounded-lg border text-sm">إلغاء</button>}
          </>
        )}
      </div>
      {!canEdit && <p className="text-xs text-amber-600">اختر مساراً لعرض فروعه. (الإضافة/التعديل للأدمن/الدعم)</p>}
      {isLoading ? <div className="text-sm text-gray-500">تحميل...</div> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] text-xs text-right">
            <thead className="bg-gray-50 dark:bg-gray-800/60 text-gray-600 dark:text-gray-300">
              <tr><th className="px-3 py-2">الشبكة</th><th className="px-3 py-2">المسار</th><th className="px-3 py-2">الفرع</th><th className="px-3 py-2">الأجهزة</th>{canEdit && <th className="px-3 py-2">إجراء</th>}</tr>
            </thead>
            <tbody>
              {branches.map(b => (
                <tr key={b.id} className="border-t border-gray-100 dark:border-gray-800/80">
                  <td className="px-3 py-2">{b.site_name || '—'}</td>
                  <td className="px-3 py-2">{b.route_name || '—'}</td>
                  <td className="px-3 py-2 font-medium text-gray-900 dark:text-white">{b.name}</td>
                  <td className="px-3 py-2">{b.devices_count ?? 0}</td>
                  {canEdit && (
                    <td className="px-3 py-2">
                      <div className="flex gap-2">
                        <button type="button" className="text-indigo-600 hover:underline" onClick={()=>{setEditing(b); setName(b.name); setRouteId(String(b.route_id));}}>تعديل</button>
                        <button type="button" className="text-red-600 hover:underline" onClick={()=>{ if(window.confirm('حذف الفرع؟ سيتم فك ارتباط الأجهزة منه.')) delMut.mutate(b.id); }}>حذف</button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
              {branches.length === 0 && <tr><td className="px-3 py-6 text-center text-gray-500" colSpan={canEdit?5:4}>لا توجد فروع</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
export default function NetworkRoutesPage() {
  const navigate = useNavigate()
  const { user } = useAuthStore()
  const { selectedSiteId } = useSiteStore()
  const canEdit = user?.role === 'admin' || user?.role === 'support'
  const queryClient = useQueryClient()
  const [formTarget, setFormTarget] = useState(null)
  const [alertsRoute, setAlertsRoute] = useState(null)
  // فلتر الصفحة يبدأ بالشبكة المختارة عالمياً، ويُحدَّث معها
  const [siteFilter, setSiteFilter] = useState(() => (selectedSiteId === 'all' ? '' : String(selectedSiteId)))
  useEffect(() => {
    setSiteFilter(selectedSiteId === 'all' ? '' : String(selectedSiteId))
  }, [selectedSiteId])
  const [statusFilter, setStatusFilter] = useState('')
  const [confirmDialog, setConfirmDialog] = useState(null)

  const { data, isLoading } = useQuery({
    queryKey: ['network-routes', siteFilter, statusFilter],
    queryFn: () => networkRoutesApi.getAll({
      ...(siteFilter ? { site_id: Number(siteFilter) } : {}),
      ...(statusFilter ? { status: statusFilter } : {}),
    }),
  })
  const routes = Array.isArray(data?.data) ? data.data : []

  const { data: sitesData } = useQuery({
    queryKey: ['sites', 'all'],
    queryFn: () => sitesApi.getAll({ include_inactive: 'true' }),
  })
  const sites = Array.isArray(sitesData?.data?.items) ? sitesData.data.items : []

  const { data: devicesData } = useQuery({
    queryKey: ['devices', { all: true }],
    queryFn: () => devicesApi.list({ all: true }),
    enabled: canEdit,
  })
  const devices = Array.isArray(devicesData?.data?.items) ? devicesData.data.items : []

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['network-routes'] })

  const deleteMutation = useMutation({
    mutationFn: (id) => networkRoutesApi.delete(id),
    onSuccess: () => { invalidate(); toast.success('تم حذف المسار') },
    onError: (err) => toast.error(err.response?.data?.error || 'تعذر حذف المسار', { duration: 6000 }),
  })

  const evaluateMutation = useMutation({
    mutationFn: (id) => networkRoutesApi.evaluate(id),
    onSuccess: (res) => {
      invalidate()
      const result = res?.data?.data
      if (result?.alert?.message) {
        toast(result.alert.event_type === 'recovered' ? toast.success : toast.error)(result.alert.message, { duration: 8000 })
      } else {
        toast.success('تم تقييم المسارات — لا تغيير في الحالة')
      }
    },
    onError: (err) => toast.error(err.response?.data?.error || 'تعذر تقييم المسار', { duration: 6000 }),
  })

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white">مسارات الشبكة</h1>
          <p className="text-[11px] sm:text-sm text-gray-500 dark:text-gray-400 mt-1">
            عتبة سقوط قابلة للتخصيص وجهاز ارتكاز اختياري — حالة المسار تُؤكَّد قبل إرسال أي تنبيه
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => evaluateMutation.mutate()}
            disabled={evaluateMutation.isPending}
            className="flex items-center gap-1.5 px-2.5 py-2 sm:px-3.5 sm:py-2.5 rounded-xl text-xs sm:text-sm font-semibold border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-800 disabled:opacity-60"
          >
            {evaluateMutation.isPending ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
            تقييم الآن
          </button>
          {canEdit && (
            <button
              onClick={() => setFormTarget('new')}
              className="gradient-primary text-white px-3 py-2 sm:px-4 sm:py-2.5 rounded-xl text-xs sm:text-sm font-semibold shadow-md shadow-primary/20 hover:opacity-90 flex items-center gap-1.5 whitespace-nowrap"
            >
              <Plus size={17} /> إضافة مسار
            </button>
          )}
        </div>
      </div>

      <div className="card p-3 flex flex-col sm:flex-row gap-3">
        <select className={`${inputCls} sm:max-w-xs`} value={siteFilter} onChange={(e) => setSiteFilter(e.target.value)} aria-label="فلترة حسب الشبكة">
          <option value="">كل الشبكات</option>
          {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <select className={`${inputCls} sm:max-w-xs`} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="فلترة حسب الحالة">
          <option value="">كل الحالات</option>
          <option value="healthy">صحيح</option>
          <option value="partial_outage">انقطاع جزئي</option>
          <option value="full_outage">سقوط كامل</option>
        </select>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-16"><Loader2 size={28} className="animate-spin text-primary" /></div>
      ) : routes.length === 0 ? (
        <div className="card p-12 text-center">
          <div className="w-16 h-16 rounded-2xl bg-gray-100 dark:bg-gray-700/50 flex items-center justify-center mx-auto mb-3">
            <Inbox size={28} className="text-gray-400" />
          </div>
          <p className="text-gray-600 dark:text-gray-400 font-medium">لا توجد مسارات بعد</p>
          <p className="text-sm text-gray-400 mt-1">أضف مساراً لتحديد عتبة السقوط وجهاز الارتكاز ومراقبة تنبيهاته</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {routes.map((r) => {
            const meta = STATUS_META[r.status] || STATUS_META.healthy
            const conf = r.confirmation || {}
            return (
              <div key={r.id} className="card p-3 sm:p-4 animate-fade-in">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="p-2 rounded-lg gradient-primary text-white flex-shrink-0"><GitBranch size={17} /></div>
                    <div className="min-w-0">
                      <h3 className="font-bold text-xs sm:text-sm text-gray-900 dark:text-white truncate">{r.name}</h3>
                      {r.site_name && (
                        <p className="text-[10px] sm:text-xs text-gray-400 flex items-center gap-1 mt-0.5"><MapPin size={11} /> {r.site_name}</p>
                      )}
                    </div>
                  </div>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ring-1 flex-shrink-0 ${meta.cls}`}>{meta.label}</span>
                </div>

                <div className="mt-2 sm:mt-3 grid grid-cols-2 gap-1.5 sm:gap-2 text-[10px] sm:text-xs">
                  <div className="p-1.5 sm:p-2 rounded-lg bg-gray-50 dark:bg-gray-800/50">
                    <p className="text-gray-400">عتبة السقوط</p>
                    <p className="font-bold text-gray-800 dark:text-gray-100 mt-0.5">{r.outage_threshold_pct}%</p>
                  </div>
                  <div className="p-1.5 sm:p-2 rounded-lg bg-gray-50 dark:bg-gray-800/50">
                    <p className="text-gray-400">الأجهزة المنقطعة</p>
                    <p className="font-bold text-gray-800 dark:text-gray-100 mt-0.5">{r.offline_count} / {r.total_devices} ({r.offline_pct}%)</p>
                  </div>
                  <div className="p-1.5 sm:p-2 rounded-lg bg-gray-50 dark:bg-gray-800/50 col-span-2">
                    <p className="text-gray-400">جهاز الارتكاز</p>
                    <p className="font-bold text-gray-800 dark:text-gray-100 mt-0.5 flex items-center gap-1 text-[11px] sm:text-xs">
                      <Router size={12} /> {r.anchor_device_name || 'لا يوجد'}
                    </p>
                  </div>
                </div>

                <div className={`mt-1.5 sm:mt-2 p-1.5 sm:p-2 rounded-lg text-[10px] sm:text-xs flex items-start gap-1.5 ${
                  conf.confirmed
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400'
                    : 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400'
                }`}>
                  {conf.confirmed ? <CheckCircle2 size={14} /> : <Clock size={14} />}
                  <span>
                    {conf.confirmed
                      ? 'الحالة مؤكدة'
                      : `قيد التأكيد: ${STATUS_META[conf.candidate]?.label || conf.candidate} — ${conf.hits}/${conf.required_hits} دورات، مهلة ${conf.required_seconds} ثانية`}
                  </span>
                </div>

                {r.offline_devices?.length > 0 && (
                  <div className="mt-1.5 flex items-start gap-1.5 text-[10px] sm:text-[11px] text-red-600 dark:text-red-400">
                    <AlertTriangle size={13} className="mt-0.5 flex-shrink-0" />
                    <span className="line-clamp-2">
                      {r.offline_devices.map((d) => `${d.name}${d.ip ? ` (${d.ip})` : ''}${d.mac ? ` / ${d.mac}` : ''}`).join('، ')}
                    </span>
                  </div>
                )}

                <div className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-700/50 flex flex-wrap items-center gap-1.5">
                  <button
                    onClick={() => navigate(`/devices?route_id=${r.id}`)}
                    className="flex items-center gap-1 px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-lg text-[10px] sm:text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-500/10"
                    title={`عرض أجهزة المسار ${r.name} (${r.total_devices || 0} جهاز)`}
                  >
                    <GitBranch size={12} /> أجهزة المسار ({r.total_devices || 0})
                  </button>
                  <button
                    onClick={() => setAlertsRoute(r)}
                    className="flex items-center gap-1 px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-lg text-[10px] sm:text-[11px] font-medium text-primary hover:bg-blue-50 dark:hover:bg-blue-500/10"
                  >
                    <Bell size={12} /> التنبيهات {r.alert_count > 0 && `(${r.alert_count})`}
                  </button>
                  <button
                    onClick={() => evaluateMutation.mutate(r.id)}
                    disabled={evaluateMutation.isPending}
                    className="flex items-center gap-1 px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-lg text-[10px] sm:text-[11px] font-medium text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-50"
                  >
                    <Activity size={12} /> تقييم
                  </button>
                  {canEdit && (
                    <>
                      <button
                        onClick={() => setFormTarget(r)}
                        className="flex items-center gap-1 px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-lg text-[10px] sm:text-[11px] font-medium text-gray-500 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700"
                      >
                        <Pencil size={12} /> تعديل
                      </button>
                      {user?.role === 'admin' && (
                        <button
                          onClick={() => setConfirmDialog({
                            title: 'حذف المسار نهائياً؟',
                            message: `سيُحذف المسار «${r.name}» مع سجل تنبيهاته.`,
                            details: ['الأجهزة المرتبطة به تبقى محفوظة وتظهر بلا مسار.'],
                            confirmLabel: 'نعم، احذف',
                            tone: 'danger',
                            run: () => deleteMutation.mutate(r.id),
                          })}
                          className="flex items-center gap-1 px-2 py-1 sm:px-2.5 sm:py-1.5 rounded-lg text-[10px] sm:text-[11px] font-medium text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 mr-auto"
                        >
                          <Trash2 size={12} /> حذف
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      <BranchManager routes={routes} canEdit={canEdit} />

      {formTarget && (
        <RouteFormModal
          route={formTarget === 'new' ? null : formTarget}
          defaultSiteId={siteFilter}
          sites={sites}
          devices={devices}
          onClose={() => setFormTarget(null)}
          onSaved={() => { setFormTarget(null); invalidate() }}
        />
      )}
      {alertsRoute && <AlertsModal route={alertsRoute} onClose={() => setAlertsRoute(null)} />}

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
