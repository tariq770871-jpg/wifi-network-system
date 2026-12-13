import api from './api'

/** خدمة الأجهزة — مرتبطة بمسارات /api/devices */
export const devicesApi = {
  // list يدعم كل الفلاتر + الترتيب: sort_by=name|ip|mac|status|last_seen و sort_dir=asc|desc
  list: (params = {}) => api.get('/devices', { params }),
  get: (id) => api.get(`/devices/${id}`),
  getStatus: (id) => api.get(`/devices/${id}/status`),
  // FEATURE: عدّاد خفيف للمركّبة هذا الشهر (اختيارياً ضمن شبكة المبدّل)
  monthlyInstallsCount: (siteId) => api.get('/devices/monthly-installs/count', { params: siteId ? { site_id: siteId } : {} }),
  // FEATURE: عدّاد خفيف للأجهزة بانتظار الموافقة
  pendingApprovalCount: () => api.get('/devices/pending-approval/count'),
  create: (payload) => api.post('/devices', payload),
  update: (id, payload) => api.put(`/devices/${id}`, payload),
  // FEATURE: نقل جماعي إلى مسار (route_id = null لإزالة الإسناد)
  // نقل جماعي إلى مسار (route_id = null لفك الربط)
  bulkRoute: (deviceIds, routeId) => api.put('/devices/bulk-route', { device_ids: deviceIds, route_id: routeId }),
  bulkBranch: (deviceIds, branchId) => api.put('/devices/bulk-branch', { device_ids: deviceIds, branch_id: branchId }),
  // نقل جماعي إلى شبكة (site_id = null لفك الربط)
  bulkSite: (deviceIds, siteId) => api.put('/devices/bulk-site', { device_ids: deviceIds, site_id: siteId }),
  // FEATURE: تعيين تصنيف "منزلي" جماعي (is_home = true مستثنّ من الصيانة الميدانية)
  bulkHome: (deviceIds, isHome) => api.put('/devices/bulk-home', { device_ids: deviceIds, is_home: isHome }),
  // FEATURE: تعيين تصنيف "خارجي" جماعي
  bulkExternal: (deviceIds, isExternal) => api.put('/devices/bulk-external', { device_ids: deviceIds, is_external: isExternal }),
  // FEATURE: حذف جماعي
  bulkDelete: (deviceIds) => api.post('/devices/bulk-delete', { device_ids: deviceIds }),
  // FEATURE: دمج جهازين (source يدمج بياناته في target)
  bulkMerge: (deviceIds) => api.post('/devices/bulk-merge', { device_ids: deviceIds }),

  delete: (id) => api.delete(`/devices/${id}`),
  // مراجعة / قيد المراجعة
  listReview: (params = {}) => api.get('/devices/review', { params }),
  setReview: (id, inReview = true) => api.post(`/devices/${id}/review`, { in_review: inReview }),
  // FEATURE: نقل جماعي للمراجعة بطلب واحد ذرّي (بدل طلب لكل جهاز)
  bulkReview: (deviceIds, inReview = true) => api.put('/devices/bulk-review', { device_ids: deviceIds, in_review: inReview }),
  assignReview: (id, data) => api.put(`/devices/${id}/review-assign`, data),
  // سلة المهملات (أجهزة)
  listTrash: (params = {}) => api.get('/devices/trash', { params }),
  restore: (id) => api.post(`/devices/${id}/restore`),
  permanentDelete: (id) => api.delete(`/devices/${id}/permanent`),
  // FEATURE: تأكيد الصيانة لجهاز "طفت اليوم" عاد للاتصال (admin فقط)
  confirmMaintenance: (id) => api.post(`/devices/${id}/confirm-maintenance`),
  // FEATURE: تجاهل مرشح الصيانة — تختفي الأزرار حتى انقطاع جديد (admin فقط)
  ignoreMaintenance: (id) => api.post(`/devices/${id}/ignore-maintenance`),
  // FEATURE: تعيين/إلغاء تصنيف "جهاز منزلي" (مستثنى من الصيانة الميدانية)
  setHome: (id, isHome) => api.put(`/devices/${id}/home`, { is_home: isHome }),
  // FEATURE: تعيين/إزالة تصنيف "خارجي" فقط (بدون تصنيف داخلي)
  setExternal: (id, isExternal) => api.put(`/devices/${id}/external`, { is_external: isExternal }),
  // FEATURE: إتمام الصيانة — إعادة الجهاز إلى الحالة النشطة
  resumeMaintenance: (id) => api.post(`/devices/${id}/resume`),
  // FEATURE: مراجعة جهاز أضافه فني (admin/support) — الرفض يحذف الجهاز المعلّق
  approve: (id) => api.post(`/devices/${id}/approve`),
  reject: (id, reason) => api.post(`/devices/${id}/reject`, { reason: reason || undefined }),
  // FEATURE: جلب الأجهزة تلقائياً من MikroTik (Neighbors/ARP/DHCP/WiFi)
  discoverySync: () => api.post('/devices/discovery/sync'),
  // حالة المزامنة: آخر جلب + الفاصل التلقائي + عدد الراوترات المرتبطة
  discoveryStatus: () => api.get('/devices/discovery/status'),
  // ضبط فترة الجلب التلقائي: off | 1m | 3m | 5m | 10m | 30m | 1h
  discoverySettings: (interval) => api.put('/devices/discovery/settings', { interval }),
  // نبض/Ping من الراوتر (Winbox-like) - Admin/Support
  // timeout طويل لأن النبض قد يستغرق حتى ~5 دقائق حسب عدد الحزم
  pingRouters: () => api.get('/devices/ping/routers'),
  pingDevice: (id, payload = {}) => api.post(`/devices/${id}/ping`, payload, { timeout: 360000 }),
  pingTarget: (payload) => api.post('/devices/ping', payload, { timeout: 360000 }),
}
