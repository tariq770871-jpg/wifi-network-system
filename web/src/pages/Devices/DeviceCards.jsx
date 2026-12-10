import { Router, GitBranch, Hash, UserRound, Wifi, Radio, Inbox, MapPin, ClipboardList } from 'lucide-react'
import StatusBadge, { toneForStatus } from '../../components/StatusBadge'
import { TYPE_LABELS, STATUS_LABELS, externalLabel, externalCls, SOURCE_BADGES, DISCOVERY_BADGES, NewBadge, PendingBadge } from './DeviceBadges'
import { DeviceActions } from './DeviceActions'

export default function DeviceCards({ devices, selectedIds, toggleSelected, openDeviceDetails, isAdmin, canReview, openEditForm, handlePingDevice, requestDelete, handleConfirm, handleIgnore, handleSetHome, handleResume, handleApprove, handleReject, approveMutation, rejectMutation, ignoreMutation, homeMutation, resumeMutation }) {
  return (
<div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {devices.map((d, idx) => (
            <div
              key={d.id}
              className="card p-4 hover:shadow-lg transition-all duration-200 cursor-pointer animate-fade-in"
              style={{ animationDelay: `${Math.min(idx, 12) * 0.03}s` }}
              onClick={() => openDeviceDetails(d)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => e.key === 'Enter' && openDeviceDetails(d)}
              aria-label={`تفاصيل الجهاز ${d.name}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className={`p-2 rounded-lg text-white shadow-sm flex-shrink-0 ${
                    d.status === 'online' ? 'bg-emerald-500' : d.maintenance_at ? 'bg-amber-500' : 'bg-gray-400'
                  }`}>
                    <Router size={17} />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-sm text-gray-900 dark:text-white truncate">{d.name}</h3>
                    <p className="text-xs text-gray-400 dark:text-gray-500">{TYPE_LABELS[d.device_type]}{d.model ? ` · ${d.model}` : ''}</p>
                    {d.site_name && (
                      <p className="text-[10px] font-semibold text-indigo-600 dark:text-indigo-400 mt-0.5">{d.site_name}</p>
                    )}
                    {d.route_name && (
                      <p className="text-[10px] font-semibold text-violet-600 dark:text-violet-400 mt-0.5 flex items-center gap-1"><GitBranch size={10} /> {d.route_name}</p>
                    )}
                    {d.branch_name && (
                      <p className="text-[10px] font-semibold text-fuchsia-600 dark:text-fuchsia-400 mt-0.5">فرع: {d.branch_name}</p>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1 flex-shrink-0">
                  <input type="checkbox" checked={selectedIds.includes(d.id)} onChange={() => toggleSelected(d.id)}
                    onClick={(e) => e.stopPropagation()} aria-label={`تحديد ${d.name} للتصدير`}
                    className="w-3.5 h-3.5 accent-emerald-600 cursor-pointer" />
                  {d.approval_status === 'pending' && <PendingBadge by={d.created_by_name} />}
                  {d.is_new && <NewBadge until={d.new_until} />}
                  {d.is_home_device && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/20">منزلي</span>
                  )}
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${externalCls(d.is_external_device)}`}>
                    {externalLabel(d.is_external_device)}
                  </span>
                  {d.maintenance_at && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 ring-1 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/20">صيانة</span>
                  )}
                  <StatusBadge size="sm" tone={toneForStatus(d.status)}>
                    {STATUS_LABELS[d.status]}
                  </StatusBadge>
                </div>
              </div>

              <div className="mt-3 space-y-1.5 text-xs text-gray-500 dark:text-gray-400">
                {d.device_number && (
                  <div className="flex items-center gap-1.5"><Hash size={11} /> {d.device_number}</div>
                )}
                {d.customer_name && (
                  <div className="flex items-center gap-1.5"><UserRound size={11} /> {d.customer_name}</div>
                )}
                {d.is_pre_provisioned && (
                  <div className="flex items-center gap-1.5">
                    <span className="px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-50 text-amber-700 ring-1 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-400">
                      بانتظار الظهور في Neighbors
                    </span>
                  </div>
                )}
                {d.ip_address && (
                  <div className="flex items-center gap-1.5"><Wifi size={11} /><span className="font-mono tnum" dir="ltr">{d.ip_address}</span></div>
                )}
                {d.mac_address && (
                  <div className="flex items-center gap-1.5"><Radio size={11} /><span className="font-mono tnum" dir="ltr">{d.mac_address}</span></div>
                )}
                {/* FEATURE: اسم الجهاز على الشبكة + شارة مصدر الاكتشاف */}
                {d.hostname && d.hostname !== d.name && (
                  <div className="flex items-center gap-1.5 truncate"><Inbox size={11} /> {d.hostname}</div>
                )}
                {d.discovery_source && (
                  <div className="flex items-center gap-1.5">
                    <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${DISCOVERY_BADGES[d.discovery_source]?.cls || ''}`}>
                      {DISCOVERY_BADGES[d.discovery_source]?.label || d.discovery_source}
                    </span>
                  </div>
                )}
                {d.location_lat != null && (
                  <div className="flex items-center gap-1.5">
                    <MapPin size={11} />
                    <span className="font-mono" dir="ltr">{d.location_lat.toFixed(4)}, {d.location_lng.toFixed(4)}</span>
                    {d.coordinate_source && (
                      <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${SOURCE_BADGES[d.coordinate_source]?.cls || ''}`}>
                        {SOURCE_BADGES[d.coordinate_source]?.label}
                      </span>
                    )}
                  </div>
                )}
                {d.installed_at && (
                  <div className="flex items-center gap-1.5"><ClipboardList size={11} /> رُكّب في {new Date(d.installed_at).toLocaleDateString('ar-SA')}</div>
                )}
              </div>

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
              />
            </div>
          ))}
        </div>
  )
}
