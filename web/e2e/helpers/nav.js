// مساعد تنقّل القائمة الجانبية للمجموعات القابلة للطي:
// الرابط داخل مجموعة مطوية يكون مخفيًا — نحوّل على عنوان مجموعته أولًا ثم ننقر (نفس ما يفعله المستخدم).
export async function clickSidebarLink(page, name, { scope = null } = {}) {
  const root = scope || page
  const link = root.getByRole('link', { name, exact: true })
  if (await link.first().isVisible().catch(() => false)) {
    await link.first().click()
    return
  }
  // الشريط الجانبي قد لم يُركَّب بعد عند الاستدعاء فور الدخول — انتظر عناوين المجموعات أولًا
  // (بدونه تكون الحلقة فارغة ويظل الرابط المطلوي مخفيًا حتى مهلة النقر النهائية)
  const headers = root.getByRole('button', { name: /العمل اليومي|الأجهزة والشبكة|الخرائط|المخازن|الإدارة/ })
  await headers.first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => {})
  if (await link.first().isVisible().catch(() => false)) {
    await link.first().click()
    return
  }
  const count = await headers.count()
  for (let i = 0; i < count; i += 1) {
    await headers.nth(i).click()
    if (await link.first().isVisible().catch(() => false)) break
  }
  await link.first().click()
}
