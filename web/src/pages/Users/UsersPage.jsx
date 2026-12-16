import { useState, useEffect } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useLocation } from 'react-router-dom'
import { usersApi } from '../../services/users.service'
import { warehousesApi } from '../../services/warehouses.service'
import StatusBadge from '../../components/StatusBadge'
import { TableSkeleton } from '../../components/Skeleton'
import { useAuthStore } from '../../hooks/useAuth'
import {
  Search, Edit, ToggleLeft, ToggleRight, X, UserPlus,
  Shield, ShieldCheck, Wrench, Loader2, Users, Inbox, KeyRound, Trash2
} from 'lucide-react'
import ConfirmDialog from '../../components/ConfirmDialog'
import EmptyState from '../../components/EmptyState'
import toast from 'react-hot-toast'

const roleIcons = { admin: Shield, support: ShieldCheck, technician: Wrench }
const roleLabels = { admin: 'مدير', support: 'دعم فني', technician: 'فني' }
const roleColors = {
  admin: 'bg-red-50 text-red-700 ring-1 ring-red-600/20 dark:bg-red-500/10 dark:text-red-400 dark:ring-red-500/20',
  support: 'bg-blue-50 text-blue-700 ring-1 ring-blue-600/20 dark:bg-blue-500/10 dark:text-blue-400 dark:ring-blue-500/20',
  technician: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/20',
}

// إبطال موحد — مزامنة التبويبات: المستخدمون + الداشبورد + التذاكر (المكلفون/المعيّنون)
const invalidateUsersSync = (queryClient) => {
  queryClient.invalidateQueries({ queryKey: ['users'] })
  queryClient.invalidateQueries({ queryKey: ['dashboard'] })
  queryClient.invalidateQueries({ queryKey: ['tickets'] })
  // تعطيل/تغيير دور فني يغيّر بطاقاته وبادج «غير مفعّل» في لوحة المهام
  queryClient.invalidateQueries({ queryKey: ['technician-workload'] })
}

export default function UsersPage() {
  const [search, setSearch] = useState('')
  const [editingUser, setEditingUser] = useState(null)
  const [editForm, setEditForm] = useState({})
  const [showAdd, setShowAdd] = useState(false)
  const [addForm, setAddForm] = useState({
    username: '', password: '', full_name: '', role: 'technician', phone: '', email: ''
  })
  const [deletingUser, setDeletingUser] = useState(null)
  const [resetTarget, setResetTarget] = useState(null)
  const [resetPassword, setResetPassword] = useState('')
  // FEATURE: عهدة الفني عند الإضافة — صفوف (مخزن/صنف/كمية) تُسلَّم بعد إنشاء الحساب بنجاح
  const [custodyRows, setCustodyRows] = useState([{ warehouse_id: '', item_id: '', quantity: '', notes: '' }])
  const queryClient = useQueryClient()
  const currentUser = useAuthStore((s) => s.user)
  const location = useLocation()

  // FEATURE: البحث العام في الهيدر يفتح صفحة المستخدمين والكلمة جاهزة في حقل البحث
  useEffect(() => {
    const fromUrl = new URLSearchParams(location.search).get('search')
    if (fromUrl != null) setSearch(fromUrl)
  }, [location.search])

  // الشكل الصحيح لاستجابة GET /users: { data: { items: [...], pagination } }
  // البحث يذهب للخادم (يعمل عبر كل الصفحات) — debounce بسيط عبر queryKey
  const { data: usersData, isLoading } = useQuery({
    queryKey: ['users', search],
    queryFn: () => usersApi.getAll(search.trim() ? { search: search.trim() } : {}),
  })
  const users = Array.isArray(usersData?.data?.items) ? usersData.data.items : []

  // قوائم المخازن/الأصناف لصفوف العهدة — تُجلب فقط عند فتح نموذج إضافة فني
  const custodyEnabled = showAdd && addForm.role === 'technician'
  const { data: custodyWarehousesData } = useQuery({
    queryKey: ['custody-warehouses'],
    queryFn: () => warehousesApi.getAll().then((r) => r.data),
    enabled: custodyEnabled,
  })
  const custodyWarehouses = Array.isArray(custodyWarehousesData) ? custodyWarehousesData : []
  const { data: custodyItemsData } = useQuery({
    queryKey: ['custody-items'],
    queryFn: () => warehousesApi.getItems().then((r) => r.data),
    enabled: custodyEnabled,
  })
  const custodyItems = Array.isArray(custodyItemsData) ? custodyItemsData : []
  const setCustodyRow = (idx, key, value) =>
    setCustodyRows((rows) => rows.map((r, i) => (i === idx ? { ...r, [key]: value } : r)))

  const updateMutation = useMutation({
    mutationFn: ({ id, data }) => usersApi.update(id, data),
    onSuccess: () => {
      invalidateUsersSync(queryClient)
      setEditingUser(null)
      toast.success('تم تحديث المستخدم بنجاح')
    },
    onError: (err) => toast.error(err.response?.data?.error || 'حدث خطأ'),
  })

  const trackingMutation = useMutation({
    mutationFn: ({ id, enabled }) => usersApi.controlTracking(id, enabled),
    onSuccess: (_, variables) => {
      invalidateUsersSync(queryClient)
      toast.success(variables.enabled ? 'تم تفعيل التتبع' : 'تم إيقاف التتبع')
    },
    onError: (err) => toast.error(err.response?.data?.error || 'حدث خطأ'),
  })

  const createMutation = useMutation({
    mutationFn: async (payload) => {
      const { __custodyRows, ...userData } = payload
      const resp = await usersApi.create(userData)
      const newUserId = resp?.data?.id
      const rows = (userData.role === 'technician' && newUserId)
        ? (__custodyRows || []).filter((r) => r.warehouse_id && r.item_id && Number(r.quantity) > 0)
        : []
      let failed = 0
      for (const row of rows) {
        try {
          await warehousesApi.issueCustody({
            technician_id: newUserId,
            warehouse_id: Number(row.warehouse_id),
            item_id: Number(row.item_id),
            quantity: Number(row.quantity),
            notes: row.notes || null,
          })
        } catch { failed += 1 }
      }
      return { failed, issued: rows.length - failed }
    },
    onSuccess: (result) => {
      invalidateUsersSync(queryClient)
      queryClient.invalidateQueries({ queryKey: ['warehouses'] })
      queryClient.invalidateQueries({ queryKey: ['warehouse'] })
      queryClient.invalidateQueries({ queryKey: ['warehouse-custody'] })
      setShowAdd(false)
      setAddForm({ username: '', password: '', full_name: '', role: 'technician', phone: '', email: '' })
      setCustodyRows([{ warehouse_id: '', item_id: '', quantity: '', notes: '' }])
      toast.success('تم إنشاء المستخدم بنجاح — ظهر في القائمة الآن')
      if (result?.issued > 0) toast.success(`تم تسليم ${result.issued} عهدة للفني الجديد`)
      if (result?.failed > 0) toast.error(`تم إنشاء المستخدم لكن فشل تسليم ${result.failed} عهدة — سلّمها لاحقًا من تبويب المخازن`, { duration: 8000 })
    },
    onError: (err) => toast.error(err.response?.data?.error || 'حدث خطأ'),
  })

  const deleteMutation = useMutation({
    mutationFn: (id) => usersApi.remove(id),
    onSuccess: () => {
      invalidateUsersSync(queryClient)
      setDeletingUser(null)
      toast.success('تم حذف المستخدم نهائياً')
    },
    onError: (err) => {
      setDeletingUser(null)
      toast.error(err.response?.data?.error || 'حدث خطأ أثناء الحذف')
    },
  })

  const resetMutation = useMutation({
    mutationFn: ({ id, password }) => usersApi.resetPassword(id, password),
    onSuccess: () => {
      setResetTarget(null)
      setResetPassword('')
      toast.success('تم إعادة تعيين كلمة المرور — أبلغ المستخدم بكلمة المرور الجديدة')
    },
    onError: (err) => toast.error(err.response?.data?.error || 'حدث خطأ'),
  })

  const startEdit = (user) => {
    setEditingUser(user.id)
    setEditForm({
      full_name: user.full_name,
      phone: user.phone || '',
      email: user.email || '',
      role: user.role,
      is_active: user.is_active !== false,
    })
  }

  const handleEditSubmit = (e) => {
    e.preventDefault()
    updateMutation.mutate({ id: editingUser, data: editForm })
  }

  const handleAddSubmit = (e) => {
    e.preventDefault()
    createMutation.mutate({ ...addForm, __custodyRows: custodyRows })
  }

  const handleDeleteConfirm = () => {
    if (deletingUser) deleteMutation.mutate(deletingUser.id)
  }

  const handleResetSubmit = (e) => {
    e.preventDefault()
    if (resetTarget) resetMutation.mutate({ id: resetTarget, password: resetPassword })
  }

  const resetAddForm = () => {
    setShowAdd(false)
    setAddForm({ username: '', password: '', full_name: '', role: 'technician', phone: '', email: '' })
    setCustodyRows([{ warehouse_id: '', item_id: '', quantity: '', notes: '' }])
  }

  const inputClass = "ui-input"

  const isSelf = (u) => currentUser?.id != null && Number(u.id) === Number(currentUser.id)

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">إدارة المستخدمين</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">إدارة الصلاحيات والحسابات</p>
        </div>
        <button
          onClick={() => setShowAdd(true)}
          className="btn-primary flex items-center gap-2 text-white px-5 py-2.5 rounded-xl text-sm font-medium"
        >
          <UserPlus size={17} />
          مستخدم جديد
        </button>
      </div>

      {/* Search */}
      <div className="relative max-w-sm">
        <Search className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" size={17} />
        <input
          type="text"
          placeholder="بحث بالاسم أو اسم المستخدم..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className={inputClass + " pr-10"}
        />
      </div>

      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 stagger-children">
        <div className="card p-4">
          <div className="flex items-center gap-3">
            <div className="gradient-blue p-2 rounded-lg text-white"><Users size={16} /></div>
            <div>
              <div className="text-xs text-gray-500 dark:text-gray-400">إجمالي المستخدمين</div>
              <div className="text-xl font-bold text-gray-900 dark:text-white">{users.length}</div>
            </div>
          </div>
        </div>
        <div className="card p-4">
          <div className="flex items-center gap-3">
            <div className="gradient-green p-2 rounded-lg text-white"><ShieldCheck size={16} /></div>
            <div>
              <div className="text-xs text-gray-500 dark:text-gray-400">نشطين</div>
              <div className="text-xl font-bold text-emerald-600 dark:text-emerald-400">{users.filter(u => u.is_active !== false).length}</div>
            </div>
          </div>
        </div>
        <div className="card p-4">
          <div className="flex items-center gap-3">
            <div className="gradient-purple p-2 rounded-lg text-white"><Wrench size={16} /></div>
            <div>
              <div className="text-xs text-gray-500 dark:text-gray-400">التتبع مفعل</div>
              <div className="text-xl font-bold text-purple-600 dark:text-purple-400">{users.filter(u => u.tracking_enabled && !u.tracking_veto).length}</div>
            </div>
          </div>
        </div>
      </div>

      {/* Users Table */}
      <div className="card overflow-hidden">
        {isLoading ? (
          <TableSkeleton rows={6} />
        ) : users.length === 0 ? (
          <EmptyState
            icon={Inbox}
            title="لا يوجد مستخدمين"
            description="أضف مستخدم جديد للبدء"
          />
        ) : (
          <>
          {/* بطاقات الموبايل (<md) — نفس البيانات والإجراءات */}
          <div className="md:hidden divide-y divide-gray-50 dark:divide-gray-700/30">
            {users.map((u) => {
              const RoleIcon = roleIcons[u.role] || Wrench
              const self = isSelf(u)
              return (
                <div key={u.id} className="p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl gradient-primary text-white flex items-center justify-center text-sm font-bold shadow-sm shrink-0">
                        {u.full_name?.[0] || 'U'}
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-sm text-gray-900 dark:text-white truncate">
                          {u.full_name}
                          {self && <span className="text-xs text-gray-400 font-normal"> (أنت)</span>}
                        </div>
                        <div className="text-xs text-gray-400 dark:text-gray-500 truncate text-right" dir="ltr">@{u.username}</div>
                      </div>
                    </div>
                    <StatusBadge tone={u.is_active !== false ? 'success' : 'neutral'}>
                      {u.is_active !== false ? 'نشط' : 'معطل'}
                    </StatusBadge>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-2">
                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium ${roleColors[u.role] || ''}`}>
                      <RoleIcon size={12} />
                      {roleLabels[u.role] || u.role}
                    </span>
                    {u.phone && <span className="text-xs text-gray-500 dark:text-gray-400 tnum" dir="ltr">{u.phone}</span>}
                  </div>
                  <div className="mt-2 flex items-center gap-1">
                    <button
                      onClick={() => startEdit(u)}
                      className="p-2 hover:bg-blue-50 dark:hover:bg-blue-500/10 rounded-xl transition-colors group"
                      title="تعديل"
                    >
                      <Edit size={16} className="text-gray-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors" />
                    </button>
                    <button
                      onClick={() => { setResetTarget(u.id); setResetPassword('') }}
                      className="p-2 hover:bg-amber-50 dark:hover:bg-amber-500/10 rounded-xl transition-colors group"
                      title="إعادة تعيين كلمة المرور"
                    >
                      <KeyRound size={16} className="text-gray-400 group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors" />
                    </button>
                    <button
                      onClick={() => setDeletingUser(u)}
                      disabled={self}
                      className="p-2 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-xl transition-colors group disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                      title={self ? 'لا يمكنك حذف حسابك الخاص' : 'حذف المستخدم نهائياً'}
                    >
                      <Trash2 size={16} className="text-gray-400 group-hover:text-red-600 dark:group-hover:text-red-400 transition-colors" />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
          <div className="overflow-x-auto hidden md:block">
            <table className="w-full min-w-[860px]">
              <thead>
                <tr className="border-b border-gray-100 dark:border-gray-700/50">
                  <th className="px-5 py-3.5 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">المستخدم</th>
                  <th className="px-5 py-3.5 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">الصلاحية</th>
                  <th className="px-5 py-3.5 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">الهاتف</th>
                  <th className="px-5 py-3.5 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">التتبع</th>
                  <th className="px-5 py-3.5 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">الحالة</th>
                  <th className="px-5 py-3.5 text-right text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50 dark:divide-gray-700/30">
                {users.map((u, idx) => {
                  const RoleIcon = roleIcons[u.role] || Wrench
                  const self = isSelf(u)
                  return (
                    <tr key={u.id} className="table-row-hover hover:bg-gray-50/80 dark:hover:bg-gray-700/20 animate-fade-in" style={{ animationDelay: `${idx * 0.03}s` }}>
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-3">
                          <div className="w-9 h-9 rounded-xl gradient-primary text-white flex items-center justify-center text-sm font-bold shadow-sm">
                            {u.full_name?.[0] || 'U'}
                          </div>
                          <div>
                            <div className="font-medium text-sm text-gray-900 dark:text-white">
                              {u.full_name}
                              {self && <span className="text-xs text-gray-400 font-normal"> (أنت)</span>}
                            </div>
                            <div className="text-xs text-gray-400 dark:text-gray-500">@{u.username}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-4">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium ${roleColors[u.role] || ''}`}>
                          <RoleIcon size={12} />
                          {roleLabels[u.role] || u.role}
                        </span>
                      </td>
                      <td className="px-5 py-4 text-sm text-gray-600 dark:text-gray-400">{u.phone || '-'}</td>
                      <td className="px-5 py-4">
                        <button
                          onClick={() => trackingMutation.mutate({ id: u.id, enabled: !u.tracking_enabled })}
                          disabled={trackingMutation.isPending}
                          title={u.tracking_enabled ? 'إيقاف التتبع' : 'تفعيل التتبع'}
                          className="transition-transform hover:scale-110"
                        >
                          {u.tracking_veto ? (
                            <span className="text-xs text-red-500 dark:text-red-400 font-medium bg-red-50 dark:bg-red-500/10 px-2 py-1 rounded-md">Veto</span>
                          ) : u.tracking_enabled ? (
                            <ToggleRight size={32} className="text-emerald-500 dark:text-emerald-400" />
                          ) : (
                            <ToggleLeft size={32} className="text-gray-300 dark:text-gray-600" />
                          )}
                        </button>
                      </td>
                      <td className="px-5 py-4">
                        <StatusBadge tone={u.is_active !== false ? 'success' : 'neutral'}>
                          {u.is_active !== false ? 'نشط' : 'معطل'}
                        </StatusBadge>
                      </td>
                      <td className="px-5 py-4">
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => startEdit(u)}
                            className="p-2 hover:bg-blue-50 dark:hover:bg-blue-500/10 rounded-xl transition-colors group"
                            title="تعديل"
                          >
                            <Edit size={16} className="text-gray-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors" />
                          </button>
                          <button
                            onClick={() => { setResetTarget(u.id); setResetPassword('') }}
                            className="p-2 hover:bg-amber-50 dark:hover:bg-amber-500/10 rounded-xl transition-colors group"
                            title="إعادة تعيين كلمة المرور"
                          >
                            <KeyRound size={16} className="text-gray-400 group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors" />
                          </button>
                          <button
                            onClick={() => setDeletingUser(u)}
                            disabled={self}
                            className="p-2 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-xl transition-colors group disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-transparent"
                            title={self ? 'لا يمكنك حذف حسابك الخاص' : 'حذف المستخدم نهائياً'}
                          >
                            <Trash2 size={16} className="text-gray-400 group-hover:text-red-600 dark:group-hover:text-red-400 transition-colors" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          </>
        )}
      </div>

      {/* Add User Modal */}
      {showAdd && (
        <div className="fixed inset-0 bg-black/40 dark:bg-black/60 modal-backdrop flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto border border-gray-200 dark:border-gray-700 animate-fade-in-scale">
            <div className="flex items-center justify-between p-5 border-b border-gray-100 dark:border-gray-700/50">
              <div className="flex items-center gap-3">
                <div className="gradient-primary p-2 rounded-lg text-white"><UserPlus size={18} /></div>
                <h2 className="text-lg font-bold text-gray-900 dark:text-white">إضافة مستخدم جديد</h2>
              </div>
              <button onClick={resetAddForm} className="p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors">
                <X size={18} className="text-gray-400" />
              </button>
            </div>
            <form onSubmit={handleAddSubmit} className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor="add-username" className="block text-sm font-medium mb-1.5 text-gray-700 dark:text-gray-300">اسم المستخدم *</label>
                  <input id="add-username" type="text" required minLength={3} value={addForm.username} onChange={(e) => setAddForm({ ...addForm, username: e.target.value })} className={inputClass} placeholder="username" />
                </div>
                <div>
                  <label htmlFor="add-password" className="block text-sm font-medium mb-1.5 text-gray-700 dark:text-gray-300">كلمة المرور *</label>
                  <input id="add-password" type="password" required minLength={6} value={addForm.password} onChange={(e) => setAddForm({ ...addForm, password: e.target.value })} className={inputClass} placeholder="6 أحرف على الأقل" />
                </div>
              </div>
              <div>
                <label htmlFor="add-fullname" className="block text-sm font-medium mb-1.5 text-gray-700 dark:text-gray-300">الاسم الكامل *</label>
                <input id="add-fullname" type="text" required value={addForm.full_name} onChange={(e) => setAddForm({ ...addForm, full_name: e.target.value })} className={inputClass} placeholder="الاسم الكامل" />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor="add-role" className="block text-sm font-medium mb-1.5 text-gray-700 dark:text-gray-300">الصلاحية *</label>
                  <select id="add-role" value={addForm.role} onChange={(e) => setAddForm({ ...addForm, role: e.target.value })} className={inputClass}>
                    <option value="technician">فني</option>
                    <option value="support">دعم فني</option>
                    <option value="admin">مدير النظام</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="add-phone" className="block text-sm font-medium mb-1.5 text-gray-700 dark:text-gray-300">الهاتف</label>
                  <input id="add-phone" type="text" value={addForm.phone} onChange={(e) => setAddForm({ ...addForm, phone: e.target.value })} className={inputClass} placeholder="05xxxxxxxx" />
                </div>
              </div>
              <div>
                <label htmlFor="add-email" className="block text-sm font-medium mb-1.5 text-gray-700 dark:text-gray-300">البريد الإلكتروني</label>
                <input id="add-email" type="email" value={addForm.email} onChange={(e) => setAddForm({ ...addForm, email: e.target.value })} className={inputClass} placeholder="email@example.com" />
              </div>
              {addForm.role === 'technician' && (
                <div className="rounded-xl border border-gray-200 dark:border-gray-700 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold text-gray-800 dark:text-gray-100">العهدة عند الاستلام (اختياري)</span>
                    <button
                      type="button"
                      onClick={() => setCustodyRows((rows) => [...rows, { warehouse_id: '', item_id: '', quantity: '', notes: '' }])}
                      className="text-xs font-bold text-primary hover:underline"
                    >+ إضافة عهدة</button>
                  </div>
                  <p className="text-[11px] text-gray-400">تُخصم من مخزون المخزن المختار وتُسجَّل عهدة باسم الفني الجديد بعد إنشاء حسابه مباشرة.</p>
                  {custodyRows.map((row, idx) => (
                    <div key={idx} className="grid grid-cols-2 gap-2">
                      <select value={row.warehouse_id} onChange={(e) => setCustodyRow(idx, 'warehouse_id', e.target.value)} className={inputClass} aria-label="مخزن العهدة">
                        <option value="">المخزن…</option>
                        {custodyWarehouses.map((w) => <option key={w.id} value={String(w.id)}>{w.name}</option>)}
                      </select>
                      <select value={row.item_id} onChange={(e) => setCustodyRow(idx, 'item_id', e.target.value)} className={inputClass} aria-label="صنف العهدة">
                        <option value="">الصنف…</option>
                        {(() => {
                          const groups = new Map()
                          custodyItems.forEach((i) => {
                            const key = i.category_path || 'بدون تصنيف'
                            if (!groups.has(key)) groups.set(key, [])
                            groups.get(key).push(i)
                          })
                          return [...groups.entries()].map(([path, list]) => (
                            <optgroup key={path} label={path}>
                              {list.map((i) => <option key={i.id} value={String(i.id)}>{i.name} ({i.unit_name || i.unit})</option>)}
                            </optgroup>
                          ))
                        })()}
                      </select>
                      <input type="number" min="0" step="any" inputMode="decimal" dir="ltr" value={row.quantity} onChange={(e) => setCustodyRow(idx, 'quantity', e.target.value)} className={inputClass} placeholder="الكمية" aria-label="كمية العهدة" />
                      <div className="flex items-center gap-1.5">
                        <input value={row.notes} onChange={(e) => setCustodyRow(idx, 'notes', e.target.value)} className={inputClass} placeholder="ملاحظة (اختياري)" aria-label="ملاحظة العهدة" />
                        {custodyRows.length > 1 && (
                          <button type="button" onClick={() => setCustodyRows((rows) => rows.filter((_, i) => i !== idx))} className="p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-lg flex-shrink-0" aria-label="حذف سطر العهدة">
                            <Trash2 size={15} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <div className="flex gap-3 pt-2">
                <button type="submit" disabled={createMutation.isPending} className="btn-primary flex-1 text-white py-2.5 rounded-xl text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2">
                  {createMutation.isPending ? <><Loader2 size={16} className="animate-spin" /> جاري الإنشاء...</> : 'إنشاء المستخدم'}
                </button>
                <button type="button" onClick={resetAddForm} className="px-6 py-2.5 border border-gray-200 dark:border-gray-600 rounded-xl text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 text-sm font-medium transition-colors">
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit User Modal */}
      {editingUser && (
        <div className="fixed inset-0 bg-black/40 dark:bg-black/60 modal-backdrop flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl w-full max-w-lg border border-gray-200 dark:border-gray-700 animate-fade-in-scale">
            <div className="flex items-center justify-between p-5 border-b border-gray-100 dark:border-gray-700/50">
              <div className="flex items-center gap-3">
                <div className="gradient-blue p-2 rounded-lg text-white"><Edit size={18} /></div>
                <h2 className="text-lg font-bold text-gray-900 dark:text-white">تعديل المستخدم</h2>
              </div>
              <button onClick={() => setEditingUser(null)} className="p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors">
                <X size={18} className="text-gray-400" />
              </button>
            </div>
            <form onSubmit={handleEditSubmit} className="p-5 space-y-4">
              <div>
                <label htmlFor="edit-fullname" className="block text-sm font-medium mb-1.5 text-gray-700 dark:text-gray-300">الاسم الكامل</label>
                <input id="edit-fullname" type="text" required value={editForm.full_name} onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })} className={inputClass} />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor="edit-phone" className="block text-sm font-medium mb-1.5 text-gray-700 dark:text-gray-300">الهاتف</label>
                  <input id="edit-phone" type="text" value={editForm.phone} onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })} className={inputClass} />
                </div>
                <div>
                  <label htmlFor="edit-email" className="block text-sm font-medium mb-1.5 text-gray-700 dark:text-gray-300">البريد الإلكتروني</label>
                  <input id="edit-email" type="email" value={editForm.email} onChange={(e) => setEditForm({ ...editForm, email: e.target.value })} className={inputClass} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label htmlFor="edit-role" className="block text-sm font-medium mb-1.5 text-gray-700 dark:text-gray-300">الصلاحية</label>
                  <select id="edit-role" value={editForm.role} onChange={(e) => setEditForm({ ...editForm, role: e.target.value })} className={inputClass}>
                    <option value="admin">مدير النظام</option>
                    <option value="support">دعم فني</option>
                    <option value="technician">فني</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="edit-active" className="block text-sm font-medium mb-1.5 text-gray-700 dark:text-gray-300">الحالة</label>
                  <select id="edit-active" value={editForm.is_active ? 'true' : 'false'} onChange={(e) => setEditForm({ ...editForm, is_active: e.target.value === 'true' })} className={inputClass}>
                    <option value="true">نشط</option>
                    <option value="false">معطل</option>
                  </select>
                </div>
              </div>
              <div className="flex gap-3 pt-2">
                <button type="submit" disabled={updateMutation.isPending} className="btn-primary flex-1 text-white py-2.5 rounded-xl text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2">
                  {updateMutation.isPending ? <><Loader2 size={16} className="animate-spin" /> جاري الحفظ...</> : 'حفظ التغييرات'}
                </button>
                <button type="button" onClick={() => setEditingUser(null)} className="px-6 py-2.5 border border-gray-200 dark:border-gray-600 rounded-xl text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 text-sm font-medium transition-colors">
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal — النافذة الموحّدة نفسها المستخدمة في باقي الصفحات */}
      <ConfirmDialog
        open={!!deletingUser}
        title="حذف المستخدم نهائياً؟"
        message={`أنت على وشك حذف حساب ${deletingUser?.full_name || ''} (@${deletingUser?.username || ''}) نهائياً. لا يمكن التراجع.`}
        details={[
          'لن يستطيع المستخدم تسجيل الدخول بعد الآن',
          'سجلات تتبعه السابقة تُحذف نهائياً',
          'تذاكره ونقاطه تبقى في النظام دون ربط بحسابه',
          'حساب آخر مدير نشط في النظام محمي من الحذف',
        ]}
        confirmLabel="نعم، احذف نهائياً"
        tone="danger"
        busy={deleteMutation.isPending}
        onClose={() => setDeletingUser(null)}
        onConfirm={handleDeleteConfirm}
      />

      {/* Reset Password Modal */}
      {resetTarget && (
        <div className="fixed inset-0 bg-black/40 dark:bg-black/60 modal-backdrop flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl w-full max-w-md border border-gray-200 dark:border-gray-700 animate-fade-in-scale">
            <div className="flex items-center justify-between p-5 border-b border-gray-100 dark:border-gray-700/50">
              <div className="flex items-center gap-3">
                <div className="gradient-purple p-2 rounded-lg text-white"><KeyRound size={18} /></div>
                <h2 className="text-lg font-bold text-gray-900 dark:text-white">إعادة تعيين كلمة المرور</h2>
              </div>
              <button onClick={() => setResetTarget(null)} className="p-1.5 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors">
                <X size={18} className="text-gray-400" />
              </button>
            </div>
            <form onSubmit={handleResetSubmit} className="p-5 space-y-4">
              <p className="text-sm text-gray-500 dark:text-gray-400">
                أدخل كلمة مرور جديدة للمستخدم. كلمة المرور الحالية ستصبح غير صالحة فوراً.
              </p>
              <div>
                <label htmlFor="reset-password" className="block text-sm font-medium mb-1.5 text-gray-700 dark:text-gray-300">كلمة المرور الجديدة *</label>
                <input
                  id="reset-password"
                  type="text"
                  required
                  minLength={6}
                  value={resetPassword}
                  onChange={(e) => setResetPassword(e.target.value)}
                  className={inputClass}
                  placeholder="6 أحرف على الأقل"
                  autoComplete="off"
                />
              </div>
              <div className="flex gap-3 pt-2">
                <button type="submit" disabled={resetMutation.isPending} className="btn-primary flex-1 text-white py-2.5 rounded-xl text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2">
                  {resetMutation.isPending ? <><Loader2 size={16} className="animate-spin" /> جاري التعيين...</> : 'تعيين كلمة المرور'}
                </button>
                <button type="button" onClick={() => setResetTarget(null)} className="px-6 py-2.5 border border-gray-200 dark:border-gray-600 rounded-xl text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 text-sm font-medium transition-colors">
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
