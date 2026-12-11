import StatusBadge, { toneForStatus } from '../../components/StatusBadge'
import { TYPE_LABELS, STATUS_LABELS, externalLabel, externalCls, DISCOVERY_BADGES, NewBadge, PendingBadge } from './DeviceBadges'
import { SortableHeader, DeviceActions } from './DeviceActions'

export default function DeviceTable({ devices, sort, handleSort, allSelected, selectedIds, setSelectedIds, toggleSelected, openDeviceDetails, isAdmin, canReview, openEditForm, handlePingDevice, requestDelete, handleConfirm, handleIgnore, handleSetHome, handleResume, handleApprove, handleReject, approveMutation, rejectMutation, ignoreMutation, homeMutation, resumeMutation }) {
  return (
<div className="card overflow-x-auto">
          <table className="w-full min-w-[900px] text-xs text-right">
            <thead className="bg-gray-50 dark:bg-gray-700/40 text-gray-500 dark:text-gray-400">
              <tr>
                <th className="px-3 py-2.5 font-semibold">
                  <input type="checkbox" checked={allSelected}
                    onChange={() => setSelectedIds(allSelected ? [] : devices.map((d) => d.id))}
                    aria-label="تحديد كل الأجهزة المعروضة" className="w-3.5 h-3.5 accent-emerald-600 cursor-pointer" />
                </th>
                <SortableHeader field="name" label="الجهاز" sort={sort} onSort={handleSort} />
                <SortableHeader field="status" label="الحالة" sort={sort} onSort={handleSort} />
                <SortableHeader field="ip" label="IP" sort={sort} onSort={handleSort} />
                <SortableHeader field="mac" label="MAC" sort={sort} onSort={handleSort} />
                <th className="px-3 py-2.5 font-semibold">الشبكة</th>
                <th className="px-3 py-2.5 font-semibold">المصدر</th>
                <SortableHeader field="last_seen" label="آخر ظهور" sort={sort} onSort={handleSort} />
                <SortableHeader field="route" label="المسار" sort={sort} onSort={handleSort} />
                <th className="px-3 py-2.5 font-semibold">الوسوم</th>
                <th className="px-3 py-2.5 font-semibold">الإجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-700/50">
              {devices.map((d) => (
                <tr
                  key={d.id}
                  className="cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-700/30"
                  onClick={() => openDeviceDetails(d)}
                >
                  <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                    <input type="checkbox" checked={selectedIds.includes(d.id)} onChange={() => toggleSelected(d.id)}
                      aria-label={`تحديد ${d.name} للتصدير`} className="w-3.5 h-3.5 accent-emerald-600 cursor-pointer" />
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="font-bold text-gray-900 dark:text-white">{d.name}</div>
                    <div className="text-[10px] text-gray-400 dark:text-gray-500">{TYPE_LABELS[d.device_type]}{d.model ? ` · ${d.model}` : ''}</div>
                  </td>
                  <td className="px-3 py-2.5">
                    <StatusBadge size="sm" tone={toneForStatus(d.status)}>{STATUS_LABELS[d.status]}</StatusBadge>
                  </td>
                  <td className="px-3 py-2.5 font-mono tnum" dir="ltr">{d.ip_address || '—'}</td>
                  <td className="px-3 py-2.5 font-mono tnum text-gray-500 dark:text-gray-400" dir="ltr">{d.mac_address || '—'}</td>
                  <td className="px-3 py-2.5">{d.site_name || '—'}</td>
                  <td className="px-3 py-2.5">{DISCOVERY_BADGES[d.discovery_source]?.label || d.discovery_source || '—'}</td>
                  <td className="px-3 py-2.5">{d.last_seen ? new Date(d.last_seen).toLocaleString('ar-EG') : '—'}</td>
                  <td className="px-3 py-2.5">{d.route_name || '—'}</td>
                  <td className="px-3 py-2.5">
                    <div className="flex flex-wrap gap-1">
                      {d.approval_status === 'pending' && <PendingBadge by={d.created_by_name} compact />}
                      {d.is_new && <NewBadge until={d.new_until} compact />}
                      {d.offline_since && (
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-red-50 text-red-700 ring-1 ring-red-600/20 dark:bg-red-500/10 dark:text-red-400 dark:ring-red-500/20">طفت اليوم</span>
                      )}
                      {d.maintenance_candidate && (
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-50 text-amber-700 ring-1 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/20">مرشح صيانة</span>
                      )}
                      {d.maintenance_at && (
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-50 text-amber-700 ring-1 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/20">صيانة مؤكدة</span>
                      )}
                      {d.is_home_device && (
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/20">منزلي</span>
                      )}
                      <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${externalCls(d.is_external_device)}`}>
                        {externalLabel(d.is_external_device)}
                      </span>
                      {d.approval_status !== 'pending' && !d.is_new && !d.offline_since && !d.maintenance_candidate && !d.maintenance_at && !d.is_home_device && <span className="text-gray-400">—</span>}
                    </div>
                  </td>
                  <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                    <DeviceActions
                      d={d}
                      isAdmin={isAdmin}
                      canReview={canReview}
                      onEdit={openEditForm}
                      onPing={handlePingDevice}
                      onDelete={requestDelete}
                      onConfirm={handleConfirm}
                      onIgnore={handleIgnore}
                      onSetHome={handleSetHome}
                      onResume={handleResume}
                      onApprove={handleApprove}
                      onReject={handleReject}
                      approvePending={approveMutation.isPending}
                      rejectPending={rejectMutation.isPending}
                      ignorePending={ignoreMutation.isPending}
                      homePending={homeMutation.isPending}
                      resumePending={resumeMutation.isPending}
                      inTable
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
  )
}
