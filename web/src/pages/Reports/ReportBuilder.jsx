import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import api from '../../services/api'
import { networkRoutesApi } from '../../services/network-routes.service'
import { sitesApi } from '../../services/sites.service'
import { useAuthStore } from '../../hooks/useAuth'
import { FileDown, Printer, Save, Trash2, Play, Sparkles, RefreshCw, Router, Ticket, Network, GitBranch, Workflow, Users, MapPin, Unplug, ScrollText, Navigation, Wifi, Radar } from 'lucide-react'
import toast from 'react-hot-toast'
import { SECTION_OPTIONS, SUMMARY_LABELS, STATUS_TEXT, columnLabel, sectionColumns, formatCell, formatCount } from './reportFormat'

const SECTION_ICONS = {
  devices: Router, tickets: Ticket, disconnects: Unplug, network_snapshot: Radar, sites: Network, routes: GitBranch,
  branches: Workflow, users: Users, map_points: MapPin, audit_logs: ScrollText,
  discovery: RefreshCw, tracking: Navigation, signal: Wifi,
}

// لون مميز لكل قسم — قالب خاص به في الشاشة والطباعة معاً
const SECTION_ACCENT = {
  devices: '#1976D2', tickets: '#7C3AED', disconnects: '#DC2626', network_snapshot: '#0F766E', sites: '#0891B2',
  routes: '#4F46E5', branches: '#059669', users: '#475569', map_points: '#D97706',
  audit_logs: '#475569', discovery: '#2563EB', tracking: '#65A30D', signal: '#9333EA',
}

// خلايا مخصصة لكل قسم فوق التنسيق العام (شارات شدة/أولوية/إشارة/بطارية وحالة مزامنة)
function renderCell(section, key, value) {
  const text = formatCell(section, key, value)
  const chip = (cls, txt) => (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold ${cls}`}>{txt}</span>
  )
  if (section === 'disconnects' && key === 'offline_count') {
    const n = Number(value) || 0
    const cls = n >= 5
      ? 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300'
      : n >= 3
        ? 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300'
        : 'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-200'
    return chip(cls, text)
  }
  if ((section === 'disconnects' || section === 'devices') && key === 'status') {
    const dot = value === 'online'
      ? 'bg-emerald-500'
      : 'bg-red-500'
    return (
      <span className="inline-flex items-center gap-1.5 font-semibold">
        <span className={`w-2 h-2 rounded-full ${dot}`} aria-hidden="true" />
        {text}
      </span>
    )
  }
  if (section === 'tickets' && key === 'priority') {
    const cls = {
      urgent: 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300',
      high: 'bg-orange-50 text-orange-700 dark:bg-orange-500/10 dark:text-orange-300',
      medium: 'bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300',
      low: 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300',
    }[value] || 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300'
    return chip(cls, text)
  }
  if (section === 'signal' && (key === 'avg_dbm' || key === 'weakest_dbm')) {
    const n = Number(value)
    const cls = Number.isFinite(n) && n >= -60
      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'
      : Number.isFinite(n) && n >= -70
        ? 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300'
        : 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300'
    return chip(cls, text)
  }
  if (section === 'tracking' && key === 'last_battery' && value != null) {
    const n = Number(value)
    const cls = n >= 50
      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'
      : n >= 20
        ? 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300'
        : 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300'
    return chip(cls, `${value}%`)
  }
  if (section === 'discovery' && key === 'status') {
    const cls = {
      success: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300',
      failed: 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300',
      partial: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300',
      running: 'bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300',
    }[value] || 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300'
    return chip(cls, text)
  }
  if (section === 'map_points' && key === 'status') {
    const cls = {
      approved: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300',
      rejected: 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300',
      pending: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300',
    }[value] || 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300'
    return chip(cls, text)
  }
  return text
}

const PERIOD_OPTIONS = [
  { key: 'now', label: 'الحالي (أونلاين)' },
  { key: '24h', label: 'آخر 24 ساعة' },
  { key: '7d', label: 'آخر 7 أيام' },
  { key: '30d', label: 'آخر شهر' },
]

const PAGE_SIZE_OPTIONS = [
  { value: '20', label: '20' },
  { value: '50', label: '50' },
  { value: '100', label: '100' },
  { value: 'all', label: 'الكل' },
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
  const { user } = useAuthStore()
  // NOTE: سقف المواقع في API هو 500 — طلب واحد يجلب كل المواقع لمنشئ التقارير (كان السقف 100)
  const { data: sitesData } = useQuery({ queryKey: ['sites-for-reports'], queryFn: () => sitesApi.getAll({ page:1, limit:500 }).then(r=>r.data) })
  const sites = Array.isArray(sitesData?.items) ? sitesData.items : (Array.isArray(sitesData) ? sitesData : (sitesData?.data?.items || sitesData?.data || []))
  const [sections, setSections] = useState(['devices', 'tickets', 'disconnects'])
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
  const [periodPreset, setPeriodPreset] = useState('now')
  const [pageBySection, setPageBySection] = useState({})
  const [pageSizeBySection, setPageSizeBySection] = useState({})

  useEffect(() => {
    setPageBySection({})
    setPageSizeBySection({})
  }, [result?.generated_at])

  const toLocalInput = (d) => {
    const p = (n) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`
  }
  const applyPeriod = (key) => {
    setPeriodPreset(key)
    if (key === 'now') { setFrom(''); setTo(''); return }
    const hours = { '24h': 24, '7d': 168, '30d': 720 }[key]
    const end = new Date()
    setFrom(toLocalInput(new Date(end.getTime() - hours * 3600 * 1000)))
    setTo(toLocalInput(end))
  }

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
      const cols = sectionColumns(key, rows, 999)
      lines.push(cols.map((c) => toCsvValue(columnLabel(key, c))).join(','))
      for (const row of rows) lines.push(cols.map(c => toCsvValue(formatCell(key, c, row[c]))).join(','))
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
    const f = result.filters || {}
    const preparedBy = user?.full_name || user?.username || ''
    const fmtDate = (v) => { if (!v) return ''; const d = new Date(v); return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleString('ar-EG') }
    const nameOf = (list, id) => list.find((x) => String(x.id) === String(id))?.name || id
    const filterParts = [
      `الشبكة: ${esc(f.site_id ? nameOf(sites, f.site_id) : 'كل الشبكات')}`,
      f.route_id ? `المسار: ${esc(nameOf(routes, f.route_id))}` : null,
      f.branch_id ? `الفرع: ${esc(nameOf(branches, f.branch_id))}` : null,
      f.status ? `الحالة: ${esc(STATUS_TEXT[f.status] || f.status)}` : null,
      (f.from || f.to) ? `الفترة: من ${esc(fmtDate(f.from) || 'الأزل')} إلى ${esc(fmtDate(f.to) || 'الآن')}` : null,
    ].filter(Boolean).join(' • ')
    const notesBlock = adminNotes.trim() ? `<section><h2>إجراءات الإدارة / ملاحظات</h2><div class="notes">${esc(adminNotes)}</div></section>` : ''
    const body = notesBlock + Object.entries(result.sections || {}).map(([key, val]) => {
      const label = SECTION_OPTIONS.find(s => s.key === key)?.label || key
      const accent = SECTION_ACCENT[key] || '#1976D2'
      const rows = val.rows || []
      const cols = sectionColumns(key, rows, 10)
      const summary = val.summary ? `<div class="summary">${Object.entries(val.summary).map(([k, v]) => `<div class="sum-box"><span>${esc(SUMMARY_LABELS[k] || k)}</span><b>${esc(formatCount(v))}</b></div>`).join('')}</div>` : ''
      const narrativesHtml = (key === 'network_snapshot' && val.narratives?.length)
        ? `<div class="narr">${val.narratives.map((n) => `<p>${esc(n)}</p>`).join('')}</div>` : ''
      const table = rows.length ? `<table><thead><tr><th>#</th>${cols.map(c => `<th style="background:${accent}">${esc(columnLabel(key, c))}</th>`).join('')}</tr></thead><tbody>${rows.map((r, i) => `<tr><td>${i + 1}</td>${cols.map(c => `<td>${esc(formatCell(key, c, r[c]))}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<div class="empty">لا توجد بيانات في هذا القسم</div>'
      return `<section><h2 style="border-bottom-color:${accent}">${esc(label)} <span class="count" style="color:${accent};background:${accent}1A">${formatCount(rows.length)} سجل</span></h2>${summary}${narrativesHtml}${table}</section>`
    }).join('')
    const secsList = Object.entries(result.sections || {})
    const kpiParts = [
      ['أقسام التقرير', formatCount(secsList.length)],
      ['إجمالي السجلات', formatCount(secsList.reduce((a, [, v]) => a + (v.rows || []).length, 0))],
    ]
    const dsec = result.sections?.disconnects?.summary
    if (dsec) kpiParts.push(['منقطع حالياً', formatCount(dsec.currently_offline)], ['إجمالي الانقطاعات', formatCount(dsec.total_offline_events)])
    const devSum = result.sections?.devices?.summary
    if (devSum) kpiParts.push(['إجمالي الأجهزة', formatCount(devSum.total)], ['متصل', formatCount(devSum.online)])
    const kpiHtml = `<div class="kpis">${kpiParts.map(([l, v]) => `<div class="kpi"><span>${esc(l)}</span><b>${esc(v)}</b></div>`).join('')}</div>`
    const css = `@page{size:A4 landscape;margin:12mm}.head{display:flex;align-items:center;gap:12px}.head img{width:46px;height:46px}body{font-family:Tahoma,Arial,sans-serif;padding:8px;color:#1e293b}h1{font-size:20px;margin:0 0 4px}.meta{color:#64748b;font-size:12px}.kpis{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 16px}.kpi{border:1px solid #bfdbfe;background:#eff6ff;border-radius:10px;padding:10px 16px;text-align:center;min-width:120px}.kpi span{display:block;color:#475569;font-size:11px}.kpi b{font-size:18px;color:#1d4ed8}.tools{margin:0 0 14px;display:flex;gap:8px;align-items:center;flex-wrap:wrap}.tools button{padding:8px 16px;border:1px solid #1d4ed8;background:#1d4ed8;color:#fff;cursor:pointer;border-radius:8px;font-size:12px;font-weight:bold}.tools button:last-of-type{background:#fff;color:#1d4ed8}.tools span{font-size:12px;color:#555}@media print{.tools{display:none!important}*{print-color-adjust:exact;-webkit-print-color-adjust:exact}}.sign{display:flex;justify-content:space-between;margin-top:36px;font-size:12px;color:#334155}.narr{background:#f0fdfa;border:1px solid #ccfbf1;border-radius:10px;padding:10px 14px;margin:0 0 12px}.narr p{margin:0 0 6px;font-size:12px;line-height:1.9}.narr p:last-child{margin-bottom:0}.filters{font-size:12px;color:#334155;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:8px 12px;margin:10px 0 20px}h2{font-size:15px;margin:0 0 8px;border-bottom:2px solid #1976D2;padding-bottom:6px}.count{font-size:11px;color:#1976D2;background:#e3f2fd;border-radius:999px;padding:2px 8px}.summary{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0 12px}.sum-box{border:1px solid #e2e8f0;border-radius:8px;padding:8px 12px;background:#f8fafc;font-size:12px}.sum-box span{display:block;color:#64748b;font-size:11px}.sum-box b{font-size:15px}table{width:100%;border-collapse:collapse;font-size:12px;margin-bottom:8px}th{background:#1976D2;color:#fff;padding:8px;text-align:right}td{border:1px solid #e2e8f0;padding:6px 8px}tbody tr:nth-child(even) td{background:#f8fafc}.empty{color:#94a3b8;font-size:12px;padding:12px;border:1px dashed #cbd5e1;border-radius:8px;text-align:center}.notes{white-space:pre-wrap;border:1px solid #e2e8f0;background:#fffbeb;padding:10px 12px;border-radius:8px;font-size:12px}section{margin-bottom:24px}footer{margin-top:28px;color:#94a3b8;font-size:11px;border-top:1px solid #e2e8f0;padding-top:8px;text-align:center}`
    win.document.write(`<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"/><title>تقرير النظام</title><style>${css}</style></head><body><div class="tools"><button onclick="window.print()">حفظ كـ PDF / طباعة</button><button onclick="window.close()">إغلاق</button><span>اختر «Save as PDF» من نافذة الطباعة لحفظ الملف أو مشاركته.</span></div><div class="head"><img src="/logo.svg" alt=""/><div><h1>تقرير النظام</h1><div class="meta">نظام إدارة شبكات WiFi — تاريخ الإنشاء: ${esc(new Date().toLocaleString('ar-EG'))}${preparedBy ? ` — أعدّه: ${esc(preparedBy)}` : ''}</div></div></div>${filterParts ? `<div class="filters">${filterParts}</div>` : ''}${kpiHtml}${body}<div class="sign"><span>توقيع المُعدّ: ____________________</span><span>التاريخ: ____________________</span></div><footer>تم إنشاء هذا التقرير آلياً من نظام إدارة شبكات WiFi — ${esc(new Date().toLocaleDateString('ar-EG'))}</footer></body></html>`)
    win.document.close(); win.focus(); win.print()
  }

  const summaries = useMemo(() => result?.sections ? Object.entries(result.sections) : [], [result])

  const filterChips = useMemo(() => {
    const f = result?.filters || {}
    const nameOf = (list, id) => (list || []).find((x) => String(x.id) === String(id))?.name || id
    const fmtDate = (v) => { if (!v) return null; const d = new Date(v); return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString('ar-EG') }
    return [
      ['الشبكة', f.site_id ? nameOf(sites, f.site_id) : 'كل الشبكات'],
      f.route_id ? ['المسار', nameOf(routes, f.route_id)] : null,
      f.branch_id ? ['الفرع', nameOf(branches, f.branch_id)] : null,
      f.status ? ['الحالة', STATUS_TEXT[f.status] || f.status] : null,
      (f.from || f.to) ? ['الفترة', `من ${fmtDate(f.from) || 'الأزل'} إلى ${fmtDate(f.to) || 'الآن'}`] : null,
    ].filter(Boolean)
  }, [result, sites, routes, branches])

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

      <p className="text-xs font-black text-gray-800 dark:text-gray-100"><span className="text-indigo-600 dark:text-indigo-400">1)</span> أقسام التقرير</p>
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

      <p className="text-xs font-black text-gray-800 dark:text-gray-100"><span className="text-indigo-600 dark:text-indigo-400">2)</span> الفلاتر والفترة الزمنية</p>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-bold text-gray-600 dark:text-gray-300">الفترة الزمنية:</span>
        {PERIOD_OPTIONS.map((p) => (
          <button
            key={p.key}
            type="button"
            onClick={() => applyPeriod(p.key)}
            aria-pressed={periodPreset === p.key}
            className={periodPreset === p.key
              ? 'px-3 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 text-white'
              : 'px-3 py-1.5 rounded-lg text-xs font-bold border border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'}
          >
            {p.label}
          </button>
        ))}
        {periodPreset === 'custom' && <span className="text-[11px] text-gray-400 dark:text-gray-500">فترة مخصصة من حقلي التاريخ أدناه</span>}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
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
          <span className="block text-[10px] text-gray-400 dark:text-gray-500 mt-1">تنطبق على الأجهزة أو البلاغات حسب قيمتها</span>
        </label>
        <label className="text-xs"><span className="block mb-1 text-gray-600 dark:text-gray-300">من تاريخ</span>
          <input type="datetime-local" value={from} onChange={e=>{setFrom(e.target.value); setPeriodPreset('custom')}} className="w-full px-2 py-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-sm" />
        </label>
        <label className="text-xs"><span className="block mb-1 text-gray-600 dark:text-gray-300">إلى تاريخ</span>
          <input type="datetime-local" value={to} onChange={e=>{setTo(e.target.value); setPeriodPreset('custom')}} className="w-full px-2 py-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-sm" />
        </label>
      </div>

      <p className="text-xs font-black text-gray-800 dark:text-gray-100"><span className="text-indigo-600 dark:text-indigo-400">3)</span> القوالب والملاحظات</p>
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
          <div className="flex flex-wrap items-center gap-2">
            <img src="/logo.svg" alt="" className="w-9 h-9" aria-hidden="true" />
            <span className="text-xs text-gray-500 dark:text-gray-400">تم الإنشاء: {new Date(result.generated_at).toLocaleString('ar-EG')}</span>
            {filterChips.map(([label, value]) => (
              <span key={label} className="inline-flex items-center px-2.5 py-1 rounded-full bg-indigo-50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold">{label}: {value}</span>
            ))}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
            {summaries.map(([key,val]) => {
              const label = SECTION_OPTIONS.find(s=>s.key===key)?.label || key
              const summary = val.summary || {}
              const Icon = SECTION_ICONS[key] || Sparkles
              return (
                <div key={key} style={{ borderTop: `3px solid ${SECTION_ACCENT[key] || '#1976D2'}` }} className="rounded-xl border border-gray-200 dark:border-gray-700 p-4 bg-gray-50/60 dark:bg-gray-800/40">
                  <div className="flex items-center gap-2 font-bold text-sm text-gray-900 dark:text-white mb-3">
                    <span className="p-1.5 rounded-lg" style={{ color: SECTION_ACCENT[key] || '#1976D2', backgroundColor: `${SECTION_ACCENT[key] || '#1976D2'}1A` }} aria-hidden="true"><Icon size={15} /></span>
                    {label}
                  </div>
                  <div className="text-xs text-gray-600 dark:text-gray-300 space-y-1.5">
                    {Object.entries(summary).map(([k, v]) => <div key={k} className="flex justify-between gap-2"><span>{SUMMARY_LABELS[k] || k}</span><span className="font-bold tnum">{formatCount(v)}</span></div>)}
                    <div className="flex justify-between gap-2 pt-1.5 mt-1.5 border-t border-gray-200 dark:border-gray-700"><span>عدد السجلات</span><span className="font-bold tnum">{formatCount((val.rows || []).length)}</span></div>
                  </div>
                </div>
              )
            })}
          </div>

          {summaries.map(([key,val]) => {
            const label = SECTION_OPTIONS.find(s=>s.key===key)?.label || key
            const allRows = val.rows || []
            const pageSize = pageSizeBySection[key] || 20
            const effectiveSize = pageSize === 'all' ? Math.max(allRows.length, 1) : pageSize
            const totalPages = Math.max(1, Math.ceil(allRows.length / effectiveSize))
            const page = Math.min(pageBySection[key] || 1, totalPages)
            const rows = allRows.slice((page - 1) * effectiveSize, page * effectiveSize)
            const cols = sectionColumns(key, allRows, 8)
            return (
              <div key={key} className="rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden">
                <div className="px-3 py-2 bg-gray-50 dark:bg-gray-800/60 text-sm font-bold flex items-center justify-between">
                  <span>{label}</span>
                  <span className="text-xs text-gray-500">{formatCount(allRows.length)} سجل{allRows.length > 0 ? ` • صفحة ${formatCount(page)} من ${formatCount(totalPages)}` : ''}</span>
                </div>
                {key === 'network_snapshot' && val.narratives?.length > 0 && (
                  <div className="px-4 py-3 space-y-1.5 bg-teal-50/60 dark:bg-teal-500/5 border-b border-gray-100 dark:border-gray-700/50">
                    {val.narratives.map((n, i) => (
                      <p key={i} className="text-xs leading-relaxed text-gray-700 dark:text-gray-200">{n}</p>
                    ))}
                  </div>
                )}
                {rows.length === 0 ? <div className="p-4 text-sm text-gray-500">لا توجد بيانات</div> : (
                  <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
                    <table className="w-full text-xs text-right min-w-[700px]">
                      <thead><tr className="border-b border-gray-100 dark:border-gray-700"><th className="px-2 py-2 text-gray-500">#</th>{cols.map(c=><th key={c} className="px-2 py-2 text-gray-500 whitespace-nowrap sticky top-0 bg-gray-50 dark:bg-gray-800 z-10">{columnLabel(key, c)}</th>)}</tr></thead>
                      <tbody>{rows.map((r,i)=><tr key={i} className="border-b border-gray-50 dark:border-gray-800/60 hover:bg-gray-50 dark:hover:bg-gray-700/30"><td className="px-2 py-2 text-gray-400 tnum">{(page - 1) * effectiveSize + i + 1}</td>{cols.map(c=><td key={c} className="px-2 py-2 text-gray-700 dark:text-gray-300">{renderCell(key, c, r[c])}</td>)}</tr>)}</tbody>
                    </table>
                  </div>
                )}
                {allRows.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-t border-gray-100 dark:border-gray-700/50 bg-gray-50/60 dark:bg-gray-800/40">
                    <span className="text-[11px] text-gray-500 dark:text-gray-400">
                      عرض {formatCount(rows.length)} من {formatCount(allRows.length)} سجل
                    </span>
                    <div className="flex items-center gap-2">
                      <label className="text-[11px] text-gray-500 dark:text-gray-400">حجم الصفحة:
                        <select
                          value={String(pageSize)}
                          onChange={(e) => {
                            const v = e.target.value
                            setPageSizeBySection((m) => ({ ...m, [key]: v === 'all' ? 'all' : Number(v) }))
                            setPageBySection((m) => ({ ...m, [key]: 1 }))
                          }}
                          className="mr-1 px-1.5 py-1 rounded-md border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 text-[11px] font-bold"
                          aria-label="حجم صفحة الجدول"
                        >
                          {PAGE_SIZE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                        </select>
                      </label>
                      <button type="button" disabled={page <= 1} onClick={() => setPageBySection((m) => ({ ...m, [key]: Math.max(1, page - 1) }))} className="px-2.5 py-1 rounded-lg border border-gray-200 dark:border-gray-600 text-[11px] font-bold disabled:opacity-40 hover:bg-gray-50 dark:hover:bg-gray-700">السابق</button>
                      <span className="text-[11px] font-bold tnum text-gray-600 dark:text-gray-300">{formatCount(page)} / {formatCount(totalPages)}</span>
                      <button type="button" disabled={page >= totalPages} onClick={() => setPageBySection((m) => ({ ...m, [key]: Math.min(totalPages, page + 1) }))} className="px-2.5 py-1 rounded-lg border border-gray-200 dark:border-gray-600 text-[11px] font-bold disabled:opacity-40 hover:bg-gray-50 dark:hover:bg-gray-700">التالي</button>
                    </div>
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
