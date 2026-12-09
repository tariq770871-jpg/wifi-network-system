/**
 * تصدير تقرير أجهزة كـ PDF (عبر نافذة طباعة المتصفح) — بدون مكتبات خارجية.
 * يمكن حفظه كـ PDF من نافذة الطباعة (Save as PDF).
 */
const esc = (v) => {
  if (v === null || v === undefined) return '';
  return String(v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

export function downloadDevicesPDF({ title = 'تقرير الأجهزة', devices = [], meta = [] } = {}) {
  if (!Array.isArray(devices) || devices.length === 0) return false;

  const rows = devices.map((d, i) => `
    <tr>
      <td>${i + 1}</td>
      <td>${esc(d.name || '')}</td>
      <td>${esc(d.device_number || '')}</td>
      <td>${esc(d.device_type_label || d.device_type || '')}</td>
      <td>${esc(d.status_label || d.status || '')}</td>
      <td>${esc(d.ip_address || '')}</td>
      <td>${esc(d.mac_address || '')}</td>
      <td>${esc(d.serial_number || '')}</td>
      <td>${esc(d.site_name || '')}</td>
      <td>${esc(d.route_name || '')}</td>
      <td>${esc(d.customer_name || '')}</td>
      <td>${esc(d.location_address || (d.location_lat != null && d.location_lng != null ? `${d.location_lat}, ${d.location_lng}` : ''))}</td>
    </tr>`).join('');

  const metaHtml = (meta || [])
    .filter((m) => m && m.value !== '' && m.value != null)
    .map((m) => `<span class="meta-item"><b>${esc(m.label)}:</b> ${esc(m.value)}</span>`)
    .join('');

  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<title>${esc(title)}</title>
<style>
  @page { size: A4 landscape; margin: 10mm; }
  * { box-sizing: border-box; }
  body { font-family: Tahoma, Arial, sans-serif; direction: rtl; margin: 0; color: #111; font-size: 11px; }
  .header { display:flex; justify-content:space-between; align-items:flex-start; gap:12px; margin-bottom:10px; border-bottom:2px solid #333; padding-bottom:8px; }
  h1 { margin:0; font-size:18px; }
  .sub { color:#444; margin-top:4px; font-size:11px; }
  .meta { margin:8px 0 10px; display:flex; flex-wrap:wrap; gap:6px 14px; }
  .meta-item { background:#f5f5f5; padding:3px 8px; border-radius:4px; }
  table { width:100%; border-collapse:collapse; table-layout:fixed; }
  th, td { border:1px solid #999; padding:4px 5px; vertical-align:top; word-break:break-word; }
  th { background:#eee; font-size:10px; text-align:right; }
  td { font-size:10px; }
  tr:nth-child(even) td { background:#fafafa; }
  .footer { margin-top:8px; font-size:10px; color:#555; display:flex; justify-content:space-between; }
  .no-print { margin:10px 0; }
  @media print { .no-print { display:none !important; } body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
  .btn { padding:8px 14px; border:1px solid #333; background:#fff; cursor:pointer; border-radius:6px; font-size:12px; margin-left:8px; }
</style>
</head>
<body>
  <div class="no-print">
    <button class="btn" onclick="window.print()">طباعة / حفظ PDF</button>
    <button class="btn" onclick="window.close()">إغلاق</button>
    <span style="font-size:12px;color:#555">اختر "Save as PDF" من نافذة الطباعة لحفظ الملف أو مشاركته.</span>
  </div>
  <div class="header">
    <div>
      <h1>${esc(title)}</h1>
      <div class="sub">تاريخ التصدير: ${esc(new Date().toLocaleString('ar-EG'))}</div>
    </div>
    <div class="sub">عدد الأجهزة: <b>${devices.length}</b></div>
  </div>
  ${metaHtml ? `<div class="meta">${metaHtml}</div>` : ''}
  <table>
    <thead>
      <tr>
        <th style="width:28px">#</th>
        <th>الاسم</th>
        <th style="width:60px">رقم الجهاز</th>
        <th style="width:70px">النوع</th>
        <th style="width:55px">الحالة</th>
        <th>IP</th>
        <th>MAC</th>
        <th>الرقم التسلسلي</th>
        <th>الشبكة</th>
        <th>المسار</th>
        <th>العميل</th>
        <th>الموقع/العنوان</th>
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>
  <div class="footer">
    <span>تم إنشاء التقرير من نظام إدارة الشبكة</span>
    <span>${esc(new Date().toLocaleDateString('ar-EG'))}</span>
  </div>
</body>
</html>`;

  const w = window.open('', '_blank');
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  w.focus();
  setTimeout(() => { try { w.print(); } catch (_) { /* user can print manually */ } }, 350);
  return true;
}

export function downloadDevicePDF({ device, meta = [] } = {}) {
  if (!device) return false;
  const d = device;
  const rows = (meta || []).map((m) => `
    <tr><th>${esc(m.label)}</th><td>${esc(m.value ?? '')}</td></tr>`).join('');
  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<title>${esc(`بيانات جهاز - ${d.name || d.id || ''}`)}</title>
<style>
  @page { size: A4 portrait; margin: 12mm; }
  body { font-family: Tahoma, Arial, sans-serif; direction: rtl; margin:0; color:#111; font-size:12px; }
  .header { border-bottom:2px solid #333; padding-bottom:8px; margin-bottom:10px; }
  h1 { margin:0; font-size:18px; }
  .sub { color:#555; margin-top:4px; font-size:11px; }
  table { width:100%; border-collapse:collapse; }
  th, td { border:1px solid #bbb; padding:6px 8px; vertical-align:top; }
  th { width:190px; background:#f3f3f3; text-align:right; }
  .no-print { margin:10px 0; }
  @media print { .no-print { display:none !important; } body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
  .btn { padding:8px 14px; border:1px solid #333; background:#fff; cursor:pointer; border-radius:6px; font-size:12px; margin-left:8px; }
</style>
</head>
<body>
  <div class="no-print">
    <button class="btn" onclick="window.print()">حفظ / طباعة PDF</button>
    <button class="btn" onclick="window.close()">إغلاق</button>
    <span style="font-size:12px;color:#555">اختر "Save as PDF" من نافذة الطباعة لتصدير ملف PDF.</span>
  </div>
  <div class="header">
    <h1>بيانات الجهاز: ${esc(d.name || '')}</h1>
    <div class="sub">تاريخ التصدير: ${esc(new Date().toLocaleString('ar-EG'))}</div>
  </div>
  <table><tbody>${rows}</tbody></table>
  ${(d.device_photo_data || d.customer_id_photo_data) ? `
  <div style="margin-top:14px; page-break-inside: avoid;">
    <h2 style="font-size:14px;margin:0 0 8px 0;">الصور المرفقة</h2>
    <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:flex-start;">
      ${d.device_photo_data ? `<div style="flex:1;min-width:220px;"><div style="font-size:11px;color:#555;margin-bottom:4px;">صورة الجهاز</div><img src="${d.device_photo_data}" style="max-width:100%;max-height:320px;border:1px solid #bbb;border-radius:6px;object-fit:contain;background:#fff;" /></div>` : ''}
      ${d.customer_id_photo_data ? `<div style="flex:1;min-width:220px;"><div style="font-size:11px;color:#555;margin-bottom:4px;">صورة هوية العميل</div><img src="${d.customer_id_photo_data}" style="max-width:100%;max-height:320px;border:1px solid #bbb;border-radius:6px;object-fit:contain;background:#fff;" /></div>` : ''}
    </div>
  </div>` : ''}
</body>
</html>`;
  const w = window.open('', '_blank');
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  w.focus();
  setTimeout(() => { try { w.print(); } catch (_) { /* manual */ } }, 350);
  return true;
}

