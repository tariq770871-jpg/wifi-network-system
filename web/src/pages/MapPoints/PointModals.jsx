import { MapPin, Crosshair, Router, X, Check, Loader2, Trash2 } from 'lucide-react'
import { TYPE_LABELS } from './mapPointIcons'

export default function PointModals({ newPoint, setNewPoint, newPointDialogRef, saveKind, setSaveKind, name, setName, note, setNote, deviceType, setDeviceType, suggestDeviceId, setSuggestDeviceId, selectableDevices, canCreateDevice, saving, submitNewPoint, globalSiteId, scopedPoints, coordEditor, setCoordEditor, coordDialogRef, editorLat, setEditorLat, editorLng, setEditorLng, submitCoordEdit, saveCoordsMutation, setConfirmDialog, deleteCoordsMutation }) {
  return (
    <>
{/* Add Point / Device Modal */}
      {newPoint && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setNewPoint(null)}>
          <div ref={newPointDialogRef} tabIndex="-1" role="dialog" aria-modal="true" aria-label="إضافة نقطة أو جهاز" className="card p-6 w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto bg-white dark:bg-gray-800" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-gray-900 dark:text-white">إضافة نقطة / جهاز / اقتراح إحداثية</h3>
              <button type="button" onClick={() => setNewPoint(null)} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200" aria-label="إغلاق">
                <X size={18} />
              </button>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400 mb-4 bg-gray-50 dark:bg-gray-700/30 rounded-lg px-3 py-2">
              <MapPin size={12} className="text-red-500" />
              <span>الإحداثيات: {newPoint.lat.toFixed(5)}, {newPoint.lng.toFixed(5)}</span>
            </div>

            {/* نوع الحفظ — نقطة / جهاز فعلي / مقترح إحداثية لجهاز موجود */}
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">نوع الحفظ</label>
            <div className="grid grid-cols-3 gap-2 mb-4">
              <button
                type="button"
                onClick={() => setSaveKind('point')}
                aria-pressed={saveKind === 'point'}
                className={`px-2 py-2.5 rounded-xl text-xs font-medium border transition-all ${
                  saveKind === 'point'
                    ? 'gradient-primary text-white border-transparent shadow-md shadow-primary/20'
                    : 'bg-white dark:bg-gray-900/60 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700'
                }`}
              >
                <MapPin size={14} className="inline ml-1" /> نقطة
              </button>
              <button
                type="button"
                onClick={() => setSaveKind('suggestion')}
                aria-pressed={saveKind === 'suggestion'}
                title="اقتراح إحداثية لجهاز موجود — لا تُثبّت إلا بعد موافقة جهة مخوّلة"
                className={`px-2 py-2.5 rounded-xl text-xs font-medium border transition-all ${
                  saveKind === 'suggestion'
                    ? 'bg-blue-600 text-white border-transparent shadow-md shadow-blue-500/20'
                    : 'bg-white dark:bg-gray-900/60 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700'
                }`}
              >
                <Crosshair size={14} className="inline ml-1" /> اقتراح جهاز
              </button>
              <button
                type="button"
                onClick={() => canCreateDevice && setSaveKind('device')}
                disabled={!canCreateDevice}
                aria-pressed={saveKind === 'device'}
                title={canCreateDevice ? 'حفظ مباشر في تبويب الأجهزة' : 'الأجهزة تُضاف بواسطة المدير فقط'}
                className={`px-2 py-2.5 rounded-xl text-xs font-medium border transition-all ${
                  saveKind === 'device'
                    ? 'bg-emerald-500 text-white border-transparent shadow-md shadow-emerald-500/20'
                    : canCreateDevice
                      ? 'bg-white dark:bg-gray-900/60 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700'
                      : 'bg-gray-100 dark:bg-gray-900/40 text-gray-300 dark:text-gray-600 border-gray-100 dark:border-gray-700 cursor-not-allowed'
                }`}
              >
                <Router size={14} className="inline ml-1" /> جهاز {canCreateDevice ? '' : '(مدير)'}
              </button>
            </div>

            {saveKind === 'suggestion' && (
              <>
                <label htmlFor="suggest-device" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                  الجهاز المقترح له الإحداثية *
                </label>
                <select
                  id="suggest-device"
                  value={suggestDeviceId}
                  onChange={(e) => setSuggestDeviceId(e.target.value)}
                  className="input-field w-full px-4 py-3 border border-gray-200 dark:border-gray-600 rounded-xl bg-white/80 dark:bg-gray-700/80 text-gray-900 dark:text-white focus:ring-2 focus:ring-primary focus:border-transparent mb-4"
                >
                  <option value="">— اختر الجهاز —</option>
                  {selectableDevices.map((d) => (
                    <option key={d.id} value={d.id}>{d.name}{d.site_name ? ` — ${d.site_name}` : ''}</option>
                  ))}
                </select>
              </>
            )}

            {/* FEATURE: مبدّل الشبكة واحد فقط في أعلى الشاشة — الخريطة تستخدم اختياره مباشرة */}
            <div className="mb-3 flex items-center gap-2 rounded-xl bg-blue-50 dark:bg-blue-500/10 px-3 py-2.5 text-[11px] text-blue-800 dark:text-blue-200">
              <span className="font-bold flex-shrink-0">الشبكة الحالية:</span>
              <span className="flex-1">
                {globalSiteId === 'all'
                  ? 'كل الشبكات'
                  : (scopedPoints.find((p) => String(p.site_id) === String(globalSiteId))?.site_name
                      || selectableDevices.find((d) => String(d.site_id) === String(globalSiteId))?.site_name
                      || `رقم ${globalSiteId}`)}
              </span>
              <span className="text-blue-600 dark:text-blue-300">غيّرها من أعلى الشاشة</span>
            </div>

            <label htmlFor="map-item-name" className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
              {saveKind === 'device' ? 'اسم الجهاز *' : saveKind === 'suggestion' ? 'عنوان المقترح (اختياري)' : 'اسم النقطة *'}
            </label>
            <input
              id="map-item-name"
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && submitNewPoint()}
              placeholder={saveKind === 'device' ? 'مثال: راوتر حي النزهة' : saveKind === 'suggestion' ? 'مثال: موقع الراوتر حي النزهة' : 'مثال: موقع اشتراك جديد'}
              className="input-field w-full px-4 py-3 border border-gray-200 dark:border-gray-600 rounded-xl bg-white/80 dark:bg-gray-700/80 text-gray-900 dark:text-white focus:ring-2 focus:ring-primary focus:border-transparent placeholder:text-gray-400 mb-4"
            />

            {saveKind === 'device' && (
              <>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">نوع الجهاز</label>
                <select
                  value={deviceType}
                  onChange={(e) => setDeviceType(e.target.value)}
                  className="input-field w-full px-4 py-3 border border-gray-200 dark:border-gray-600 rounded-xl bg-white/80 dark:bg-gray-700/80 text-gray-900 dark:text-white focus:ring-2 focus:ring-primary focus:border-transparent mb-4"
                >
                  {Object.entries(TYPE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </>
            )}

            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">ملاحظات (اختياري)</label>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              placeholder={saveKind === 'device' ? 'الموديل، رقم التسلسل، حالة التركيب...' : 'وصف الموقع، حالة التغطية...'}
              className="input-field w-full px-4 py-3 border border-gray-200 dark:border-gray-600 rounded-xl bg-white/80 dark:bg-gray-700/80 text-gray-900 dark:text-white focus:ring-2 focus:ring-primary focus:border-transparent placeholder:text-gray-400 mb-3 resize-none"
            />

            {/* تنبيه سلوك الحفظ */}
            <div className={`text-xs rounded-lg px-3 py-2 mb-4 leading-relaxed ${
              saveKind === 'device'
                ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : saveKind === 'suggestion'
                  ? 'bg-blue-50 dark:bg-blue-500/10 text-blue-700 dark:text-blue-300'
                  : 'bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300'
            }`}>
              {saveKind === 'device'
                ? 'سيُحفظ كجهاز فعلي: يظهر فوراً في تبويب الأجهزة وعلى هذه الخريطة وفي عدادات الداشبورد — ويمكنك إكمال بقية البيانات (الرقم التسلسلي، MAC، الموديل) من تبويب الأجهزة.'
                : saveKind === 'suggestion'
                  ? 'سيُحفظ كاقتراح معلّق حتى لو كنت مديراً أو دعمَ؛ وبعد موافقة جهة مخوّلة تُثبَّت الإحداثية رسمياً على الجهاز ويُحفظ كاش منطقته للعمل دون إنترنت.'
                  : 'ستُحفظ كنقطة بانتظار موافقة جهة مخوّلة، وبعد الاعتماد تظهر على الخريطة وتُحسب في الداشبورد.'}
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={submitNewPoint}
                disabled={saving || (saveKind === 'suggestion' ? !suggestDeviceId : !name.trim())}
                className="flex-1 flex items-center justify-center gap-2 bg-emerald-500 text-white px-4 py-2.5 rounded-xl text-sm font-medium hover:bg-emerald-600 transition-colors shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {saving ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
                {saveKind === 'device' ? 'حفظ الجهاز' : saveKind === 'suggestion' ? 'إرسال الاقتراح' : 'حفظ النقطة'}
              </button>
              <button
                type="button"
                onClick={() => setNewPoint(null)}
                className="px-4 py-2.5 rounded-xl text-sm font-medium text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Coordinate Editor — تعديل أو حذف إحداثية جهاز/نقطة */}
      {coordEditor && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setCoordEditor(null)}>
          <div ref={coordDialogRef} tabIndex="-1" role="dialog" aria-modal="true" aria-label="تعديل إحداثية" className="card p-6 w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto bg-white dark:bg-gray-800" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-gray-900 dark:text-white">
                {coordEditor.kind === 'device' ? 'تعديل إحداثية الجهاز' : 'تعديل إحداثية النقطة'}
              </h3>
              <button type="button" onClick={() => setCoordEditor(null)} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200" aria-label="إغلاق">
                <X size={18} />
              </button>
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400 mb-4">{coordEditor.label}</p>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">خط العرض (lat)</label>
            <input
              type="number"
              step="any"
              value={editorLat}
              onChange={(e) => setEditorLat(e.target.value)}
              className="input-field w-full px-4 py-3 border border-gray-200 dark:border-gray-600 rounded-xl bg-white/80 dark:bg-gray-700/80 text-gray-900 dark:text-white mb-3"
              dir="ltr"
            />
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">خط الطول (lng)</label>
            <input
              type="number"
              step="any"
              value={editorLng}
              onChange={(e) => setEditorLng(e.target.value)}
              className="input-field w-full px-4 py-3 border border-gray-200 dark:border-gray-600 rounded-xl bg-white/80 dark:bg-gray-700/80 text-gray-900 dark:text-white mb-4"
              dir="ltr"
            />
            {coordEditor.kind === 'point' && (
              <div className="text-[11px] text-amber-600 dark:text-amber-400 mb-4 leading-relaxed">
                إذا كان المقترح مرتبطاً بجهاز، فسيبقى معلّقاً ويُثبَّت على الجهاز فقط بعد موافقة جهة مخوّلة.
              </div>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={submitCoordEdit}
                disabled={saveCoordsMutation.isPending}
                className="flex-1 flex items-center justify-center gap-2 bg-blue-600 text-white px-4 py-2.5 rounded-xl text-sm font-medium hover:bg-blue-700 disabled:opacity-50"
              >
                {saveCoordsMutation.isPending ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
                حفظ الإحداثية
              </button>
              <button
                type="button"
                onClick={() => setCoordEditor(null)}
                className="px-4 py-2.5 rounded-xl text-sm font-medium text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => setConfirmDialog({
                  title: 'حذف الإحداثية نهائياً؟',
                  message: `سيُحذف الموقع الحالي لـ «${coordEditor.label}».`,
                  details: coordEditor.kind === 'device'
                    ? ['الجهاز نفسه لن يُحذف ويمكن تحديد موقعه مجدداً.']
                    : ['النقطة أو المقترح سيُحذف من القائمة.'],
                  confirmLabel: 'نعم، احذف',
                  tone: 'danger',
                  run: () => {
                    deleteCoordsMutation.mutate({ kind: coordEditor.kind, id: coordEditor.id })
                    setCoordEditor(null)
                  },
                })}
                disabled={deleteCoordsMutation.isPending}
                className="flex items-center gap-2 bg-red-500 text-white px-4 py-2.5 rounded-xl text-sm font-medium hover:bg-red-600 disabled:opacity-50"
              >
                <Trash2 size={15} /> حذف
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
