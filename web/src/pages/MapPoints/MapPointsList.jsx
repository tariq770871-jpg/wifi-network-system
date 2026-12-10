import { MapPin, Clock, Inbox, Router, Check, X, Pencil, Trash2 } from 'lucide-react'
import StatusBadge, { toneForStatus } from '../../components/StatusBadge'
import { ListSkeleton } from '../../components/Skeleton'

const statusLabels = { pending: '??????? ????????', approved: '?????', rejected: '?????' }
export const POINT_STATUS_LABELS = statusLabels

export default function MapPointsList({ isLoading, visiblePoints, canReview, canModifyPoint, reviewMutation, onEditPoint, onDeletePointCoords }) {
  return (
    <>
{/* Points List */}
        <div className="card overflow-hidden">
          <div className="p-4 border-b border-gray-100 dark:border-gray-700/50 bg-gray-50/50 dark:bg-gray-700/20">
            <h2 className="font-bold text-sm text-gray-900 dark:text-white">الطلبات</h2>
          </div>
          <div className="divide-y divide-gray-50 dark:divide-gray-700/30 max-h-[500px] overflow-y-auto">
            {isLoading ? (
              <ListSkeleton rows={5} />
            ) : visiblePoints.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 gap-3">
                <div className="w-14 h-14 rounded-2xl bg-gray-100 dark:bg-gray-700/50 flex items-center justify-center">
                  <Inbox size={24} className="text-gray-400 dark:text-gray-500" />
                </div>
                <p className="text-sm text-gray-400 dark:text-gray-500">لا توجد نقاط</p>
              </div>
            ) : (
              visiblePoints.map((point, idx) => (
                <div key={point.id} className="p-4 hover:bg-gray-50/80 dark:hover:bg-gray-700/20 transition-colors animate-fade-in" style={{ animationDelay: `${idx * 0.04}s` }}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium text-sm text-gray-900 dark:text-white">{point.name}</span>
                        {point.device_id && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 ring-1 ring-blue-600/20 dark:bg-blue-500/10 dark:text-blue-300">
                            <Router size={10} /> مقترح جهاز
                          </span>
                        )}
                        {!point.device_id && point.site_name && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300">
                            {point.site_name}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 text-xs text-gray-400 dark:text-gray-500 mt-1.5">
                        <MapPin size={12} />
                        <span>{point.location_lat?.toFixed(5)}, {point.location_lng?.toFixed(5)}</span>
                      </div>
                      {point.note && (
                        <div className="text-xs text-gray-600 dark:text-gray-300 mt-2 leading-relaxed bg-gray-50 dark:bg-gray-700/30 rounded-lg px-3 py-2">
                          {point.note}
                        </div>
                      )}
                      {point.device_name && (
                        <div className="text-[11px] text-blue-600 dark:text-blue-300 mt-1.5">
                          الجهاز: {point.device_name}{point.site_name ? ` — ${point.site_name}` : ''}
                        </div>
                      )}
                      <div className="flex items-center gap-4 mt-2.5 text-xs text-gray-400 dark:text-gray-500">
                        <span>بواسطة: {point.creator_name || '-'}</span>
                        <span className="flex items-center gap-1">
                          <Clock size={11} />
                          {point.created_at ? new Date(point.created_at).toLocaleDateString('ar-SA') : '-'}
                        </span>
                      </div>
                    </div>
                    <StatusBadge tone={toneForStatus(point.status)} className="flex-shrink-0">
                      {statusLabels[point.status] || point.status}
                    </StatusBadge>
                  </div>
                  {point.status === 'pending' && canReview && (
                    <div className="flex gap-2 mt-3">
                      <button
                        onClick={() => reviewMutation.mutate({ id: point.id, status: 'approved' })}
                        className="flex items-center gap-1.5 bg-emerald-500 text-white px-3.5 py-1.5 rounded-lg text-xs font-medium hover:bg-emerald-600 transition-colors shadow-sm"
                      >
                        <Check size={13} />
                        موافقة
                      </button>
                      <button
                        onClick={() => reviewMutation.mutate({ id: point.id, status: 'rejected' })}
                        className="flex items-center gap-1.5 bg-red-500 text-white px-3.5 py-1.5 rounded-lg text-xs font-medium hover:bg-red-600 transition-colors shadow-sm"
                      >
                        <X size={13} />
                        رفض
                      </button>
                    </div>
                  )}
                  {canModifyPoint(point) && (
                    <div className="flex gap-2 mt-3">
                      <button
                        onClick={() => onEditPoint(point)}
                        className="flex items-center gap-1.5 bg-blue-600 text-white px-3 py-1.5 rounded-lg text-xs font-medium hover:bg-blue-700 transition-colors"
                      >
                        <Pencil size={12} /> تعديل الإحداثية
                      </button>
                      <button
                        onClick={() => onDeletePointCoords(point)}
                        className="flex items-center gap-1.5 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200 px-3 py-1.5 rounded-lg text-xs font-medium hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors"
                      >
                        <Trash2 size={12} /> حذف
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
    </>
  )
}
