import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import api from '../../services/api'
import { networkRoutesApi } from '../../services/network-routes.service'
import { sitesApi } from '../../services/sites.service'
import { FileDown, Printer, Save, Trash2, Play, Sparkles, RefreshCw } from 'lucide-react'
import toast from 'react-hot-toast'

const SECTION_OPTIONS = [
  { key: 'devices', label: 'الأجهزة' },
  { key: 'tickets', label: 'التذاكر' },
  { key: 'sites', label: 'الشبكات/المواقع' },
  { key: 'routes', label: 'المسارات' },
  { key: 'branches', label: 'الفروع' },
  
  { key: 'users', label: 'المستخدمون' },
  { key: 'map_points', label: 'نقاط الخريطة' },
]

const PRESETS_KEY = 'report_builder_presets_v1'

function loadPresets() {
  try { return JSON.parse(localStorage.getItem(PRESETS_KEY) || '[]') } catch { return [] }
}
function savePresets(list) { localStorage.setItem(PRESETS_KEY, JSON.stringify(list.slice(0, 30))) }

function toCsvValue(v) {
  const s = v == null ? '' : String(v)
  if (/[",\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"'
  return s
}

export default function ReportBuilder({ currentSiteId }) {
  // NOTE: سقف المواقع في API هو 500 — طلب واحد يجلب كل المواقع لمنشئ التقارير (كان السقف 100)
  const { data: sitesData } = useQuery({ queryKey: ['sites-for-reports'], queryFn: () => sitesApi.getAll({ page:1, limit:500 }).then(r=>r.data) })
  const sites = Array.isArray(sitesData?.items) ? sitesData.items : (Array.isArray(sitesData) ? sitesData : (sitesData?.data?.items || sitesData?.data || []))
  const [sections, setSections] = useState(['devices', 'tickets', 'routes', 'branches'])
  const [siteId, setSiteId] = useState(currentSiteId || '')
  const [routeId, setRouteId] = useState('')
  const [branchId, setBranchId] = useState('')
  const [status, setStatus] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [presetName, setPresetName] = useState('')
  const [presets, setPresets] = useState(loadPresets)
  const [autoRunOnOpen, setAutoRunOnOpen] = useState(false)
  const [adminNotes, setAdminNotes] = useState('')
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)

  const { data: routesData } = useQuery({
    queryKey: ['routes-for-report', siteId],
    queryFn: () => networkRoutesApi.getAll(siteId ? { site_id: siteId } : {}).then((r) => r.data),
  })
  const routes = Array.isArray(routesData) ? routesData : (routesData?.data || [])

  const { data: branchesData } = useQuery({
    queryKey: ['branches-for-report', routeId, siteId],
    queryFn: () => networkRoutesApi.listBranches(routeId ? { route_id: routeId } : (siteId ? { site_id: siteId } : {})).then((r) => r.data),
    enabled: !!routeId || !!siteId || sections.includes('branches'),
  })
  const branches = Array.isArray(branchesData) ? branchesData : (branchesData?.data || [])

  useEffect(() => { if (currentSiteId && !siteId) setSiteId(String(currentSiteId)) }, [currentSiteId, siteId])

  const canGenerate = sections.length > 0

  const buildParams = () => {
    const p = { sections: sections.join(',') }
    if (siteId) p.site_id = siteId
    if (routeId) p.route_id = routeId
    if (branchId) p.branch_id = branchId
    if (status) p.status = status
    if (from) p.from = from
    if (to) p.to = to
    return p
  }

  const generate = async (silent = false) => {
    if (!canGenerate) return
    setLoading(true)
    try {
      const res = await api.get('/reports/builder', { params: buildParams() })
      setResult(res.data)
      if (!silent) toast.success('تم إنشاء التقرير')
    } catch (e) {
      toast.error(e.response?.data?.error || 'فشل إنشاء التقرير')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    // Auto-generate if a preset marked auto exists
    const auto = presets.find(p => p.auto)
    if (auto) {
      applyPreset(auto, true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const toggleSection = (key) => {
    setSections((prev) => prev.includes(key) ? prev.filter(x => x !== key) : [...prev, key])
  }

  const applyPreset = (p, runNow = false) => {
    setSections(p.sections || [])
    setSiteId(p.siteId || '')
    setRouteId(p.routeId || '')
    setBranchId(p.branchId || '')
    setStatus(p.status || '')
    setFrom(p.from || '')
    setTo(p.to || '')
    setPresetName(p.name || '')
    setAutoRunOnOpen(!!p.auto)
    setAdminNotes(p.adminNotes || '')
    if (runNow) {
      setTimeout(async () => {
        setLoading(true)
        try {
          const res = await api.get('/reports/builder', { params: {
            sections: (p.sections || []).join(','),
            ...(p.siteId ? { site_id: p.siteId } : {}),
            ...(p.routeId ? { route_id: p.routeId } : {}),
            ...(p.branchId ? { branch_id: p.branchId } : {}),
            ...(p.status ? { status: p.status } : {}),
            ...(p.from ? { from: p.from } : {}),
            ...(p.to ? { to: p.to } : {}),
          }})
          setResult(res.data)
        } catch { /* silent */ } finally { setLoading(false) }
      }, 0)
    }
  }

  const savePreset = () => {
    const name = presetName.trim() || `تقرير ${new Date().toLocaleString('ar-EG')}`
    const next = [{ id: Date.now(), name, sections, siteId, routeId, branchId, status, from, to, auto: autoRunOnOpen, adminNotes }, ...presets.filter(p => p.name !== name)]
    setPresets(next); savePresets(next); toast.success('تم حفظ القالب')
  }
  const deletePreset = (id) => {
    const next = presets.filter(p => p.id !== id); setPresets(next); savePresets(next)
  }

  const exportCsv = () => {
    if (!result?.sections) return
    const lines = []
    if (adminNotes.trim()) { lines.push('إجراءات الإدارة / ملاحظات'); lines.push(toCsvValue(adminNotes.trim())); lines.push('') }
    for (const [key, val] of Object.entries(result.sections)) {
      const label = SECTION_OPTIONS.find(s => s.key === key)?.label || key
      lines.push(`قسم: ${label}`)
      const rows = val.rows || []
      if (rows.length === 0) { lines.push('لا توجد بيانات'); lines.push(''); continue }
      const cols = Object.keys(rows[0])
      lines.push(cols.map(toCsvValue).join(','))
      for (const row of rows) lines.push(cols.map(c => toCsvValue(row[c])).join(','))
      lines.push('')
    }
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = `report-${new Date().toISOString().slice(0,19).replace(/[:T]/g,'-')}.csv`
    a.click(); URL.revokeObjectURL(url)
  }

  const printReport = () => {
    if (!result) return
    const win = window.open('', '_blank')
    if (!win) { toast.error('تعذّر فتح نافذة الطباعة — تحقق من مانع النوافذ المنبثقة'); return }
    const esc = (v) => String(v ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    const notesBlock = adminNotes.trim() ? `<section style="margin-bottom:24px"><h2 style="margin:0 0 8px">إجراءات الإدارة / ملاحظات</h2><div style="white-space:pre-wrap;border:1px solid #ddd;padding:10px;border-radius:8px">${esc(adminNotes)}</div></section>` : ''
    const body = notesBlock + Object.entries(result.sections || {}).map(([key, val]) => {
      const label = SECTION_OPTIONS.find(s => s.key === key)?.label || key
      const rows = val.rows || []
      const cols = rows[0] ? Object.keys(rows[0]) : []
      const summary = val.summary ? `<div style="margin:8px 0;color:#444">الملخص: ${esc(JSON.stringify(val.summary))}</div>` : ''
      const table = rows.length ? `<table border="1" cellspacing="0" cellpadding="6" style="border-collapse:collapse;width:100%;font-size:12px"><thead><tr>${cols.map(c=>`<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows.slice(0,500).map(r=>`<tr>${cols.map(c=>`<td>${esc(r[c])}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<div>لا توجد بيانات</div>'
      return `<section style="margin-bottom:24px"><h2 style="margin:0 0 8px">${esc(label)}</h2>${summary}${table}</section>`
    }).join('')
    win.document.write(`<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"/><title>تقرير</title></head><body style="font-family:Tahoma,Arial,sans-serif;padding:20px"><h1>تقرير النظام</h1><div style="color:#666;margin-bottom:16px">تاريخ الإنشاء: ${esc(new Date().toLocaleString('ar-EG'))}</div>${body}</body></html>`)
    win.document.close(); win.focus(); win.print()
  }

  const summaries = useMemo(() => result?.sections ? Object.entries(result.sections) : [], [result])

  return (
    <div className="card p-5 space-y-4 border border-indigo-100 dark:border-indigo-500/20">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-base font-bold text-gray-900 dark:text-white flex items-center gap-2"><Sparkles size={18} className="text-indigo-500" />منشئ التقارير (يدوي / تلقائي عند الفتح)</h2>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">اختر الأقسام والفلاتر ثم أنشئ تقريراً فردياً أو جماعياً. يمكنك حفظ قالب وإعادة تشغيله تلقائياً عند فتح التقارير.</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <button type="button" onClick={() => generate(false)} disabled={loading || !canGenerate} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-bold disabled:opacity-50"><Play size={14} />{loading ? 'جاري الإنشاء...' : 'إنشاء تقرير'}</button>
          <button type="button" onClick={exportCsv} disabled={!result} className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-sm disabled:opacity-50"><FileDown size={14} />CSV</button>
          <button type="button" onClick={printReport} disabled={!result} className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-sm disabled:opacity-50"><Printer size={14} />طباعة/PDF</button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {SECTION_OPTIONS.map(s => (
          <button key={s.key} type="button" onClick={() => toggleSection(s.key)}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${sections.includes(s.key) ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-700'}`}>
            {s.label}
          </button>
        ))}
        <button type="button" onClick={() => setSections(SECTION_OPTIONS.map(s=>s.key))} className="px-3 py-1.5 rounded-lg text-xs border text-gray-500">تحديد الكل</button>
        <button type="button" onClick={() => setSections([])} className="px-3 py-1.5 rounded-lg text-xs border text-gray-500">مسح</button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <label className="text-xs"><span className="block mb-1 text-gray-600 dark:text-gray-300">الشبكة</span>
          <select value={siteId} onChange={e=>{setSiteId(e.target.value); setRouteId(''); setBranchId('')}} className="w-full px-2 py-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-sm">
            <option value="">كل الشبكات</option>
            {(sites||[]).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label className="text-xs"><span className="block mb-1 text-gray-600 dark:text-gray-300">المسار</span>
          <select value={routeId} onChange={e=>{setRouteId(e.target.value); setBranchId('')}} className="w-full px-2 py-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-sm">
            <option value="">كل المسارات</option>
            {routes.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </label>
        <label className="text-xs"><span className="block mb-1 text-gray-600 dark:text-gray-300">الفرع</span>
          <select value={branchId} onChange={e=>setBranchId(e.target.value)} className="w-full px-2 py-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-sm">
            <option value="">كل الفروع</option>
            {branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
        <label className="text-xs"><span className="block mb-1 text-gray-600 dark:text-gray-300">الحالة (اختياري)</span>
          <select value={status} onChange={e=>setStatus(e.target.value)} className="w-full px-2 py-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-sm">
            <option value="">كل الحالات</option>
            <optgroup label="الأجهزة">
              <option value="online">متصل</option>
              <option value="offline">غير متصل</option>
            </optgroup>
            <optgroup label="البلاغات">
              <option value="pending">قيد الانتظار</option>
              <option value="assigned">مُسندة</option>
              <option value="in_progress">قيد التنفيذ</option>
              <option value="completed">مكتملة</option>
              <option value="cancelled">ملغية</option>
            </optgroup>
          </select>
        </label>
        <label className="text-xs"><span className="block mb-1 text-gray-600 dark:text-gray-300">من تاريخ</span>
          <input type="datetime-local" value={from} onChange={e=>setFrom(e.target.value)} className="w-full px-2 py-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-sm" />
        </label>
        <label className="text-xs"><span className="block mb-1 text-gray-600 dark:text-gray-300">إلى تاريخ</span>
          <input type="datetime-local" value={to} onChange={e=>setTo(e.target.value)} className="w-full px-2 py-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-sm" />
        </label>
      </div>

      <div className="flex flex-wrap gap-2 items-end border-t border-gray-100 dark:border-gray-800 pt-3">
        <label className="text-xs flex-1 min-w-[220px]"><span className="block mb-1 text-gray-600 dark:text-gray-300">اسم القالب</span>
          <input value={presetName} onChange={e=>setPresetName(e.target.value)} placeholder="مثال: تقرير يومي للأجهزة" className="w-full px-2 py-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-sm" />
        </label>
        <label className="inline-flex items-center gap-2 text-xs text-gray-700 dark:text-gray-300 pb-2">
          <input type="checkbox" checked={autoRunOnOpen} onChange={e=>setAutoRunOnOpen(e.target.checked)} />
          تشغيل تلقائي عند فتح التقارير
        </label>
        <button type="button" onClick={savePreset} className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-sm"><Save size={14} />حفظ قالب</button>
      </div>

      <label className="text-xs block">
        <span className="block mb-1 text-gray-600 dark:text-gray-300">إجراءات الإدارة / ملاحظات (تظهر في التقرير والطباعة)</span>
        <textarea value={adminNotes} onChange={e=>setAdminNotes(e.target.value)} rows={4} placeholder="اكتب إجراءات الإدارة، الملاحظات، التوصيات..." className="w-full px-3 py-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-sm" />
      </label>

      {presets.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {presets.map(p => (
            <div key={p.id} className="inline-flex items-center gap-2 px-2 py-1.5 rounded-lg bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs">
              <button type="button" onClick={()=>applyPreset(p,true)} className="font-medium text-gray-700 dark:text-gray-200 hover:text-indigo-600">{p.name}{p.auto ? ' (تلقائي)' : ''}</button>
              <button type="button" onClick={()=>deletePreset(p.id)} className="text-red-500 hover:text-red-700"><Trash2 size={12} /></button>
            </div>
          ))}
        </div>
      )}

      {result && (
        <div className="space-y-4 border-t border-gray-100 dark:border-gray-800 pt-4">
          <div className="text-xs text-gray-500">تم الإنشاء: {new Date(result.generated_at).toLocaleString('ar-EG')}</div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
            {summaries.map(([key,val]) => {
              const label = SECTION_OPTIONS.find(s=>s.key===key)?.label || key
              const summary = val.summary || {}
              return (
                <div key={key} className="rounded-xl border border-gray-200 dark:border-gray-700 p-3 bg-gray-50/60 dark:bg-gray-800/40">
                  <div className="font-bold text-sm text-gray-900 dark:text-white mb-2">{label}</div>
                  <div className="text-xs text-gray-600 dark:text-gray-300 space-y-1">
                    {Object.entries(summary).map(([k,v]) => <div key={k} className="flex justify-between gap-2"><span>{k}</span><span className="font-semibold">{String(v)}</span></div>)}
                    <div className="flex justify-between gap-2"><span>rows</span><span className="font-semibold">{(val.rows||[]).length}</span></div>
                  </div>
                </div>
              )
            })}
          </div>

          {summaries.map(([key,val]) => {
            const label = SECTION_OPTIONS.find(s=>s.key===key)?.label || key
            const rows = (val.rows || []).slice(0, 20)
            const cols = rows[0] ? Object.keys(rows[0]).slice(0, 8) : []
            return (
              <div key={key} className="rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden">
                <div className="px-3 py-2 bg-gray-50 dark:bg-gray-800/60 text-sm font-bold flex items-center justify-between">
                  <span>{label}</span>
                  <span className="text-xs text-gray-500">{(val.rows||[]).length} سجل (عرض أول 20)</span>
                </div>
                {rows.length === 0 ? <div className="p-4 text-sm text-gray-500">لا توجد بيانات</div> : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-right min-w-[700px]">
                      <thead><tr className="border-b border-gray-100 dark:border-gray-700">{cols.map(c=><th key={c} className="px-2 py-2 text-gray-500">{c}</th>)}</tr></thead>
                      <tbody>{rows.map((r,i)=><tr key={i} className="border-b border-gray-50 dark:border-gray-800/60">{cols.map(c=><td key={c} className="px-2 py-2 text-gray-700 dark:text-gray-300">{String(r[c] ?? '—')}</td>)}</tr>)}</tbody>
                    </table>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
