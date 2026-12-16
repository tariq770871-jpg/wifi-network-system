// E2E: لوحة مهام الفنيين
// -------------------------
// تغطي: إنشاء مهمة من اللوحة (المدير)، فتح البلاغ من صف المهمة عبر /tickets?ticket=ID،
// تنظيف الرابط عند الإغلاق، صلاحيات الفني (بلا زر إنشاء + فتح تفاصيل مهمته)،
// وحالة الخطأ مع زر «إعادة المحاولة».
import { test, expect } from '@playwright/test'
import { clickSidebarLink } from './helpers/nav'

const API = process.env.E2E_API_URL || 'http://localhost:3000/api'
const E2E_ADMIN = 'e2e_admin'
const E2E_ADMIN_PASS = 'E2eAdmin@2026'
const E2E_TECH = 'e2e_runner'
const E2E_TECH_PASS = 'E2ePass@2026'
const stamp = () => Date.now()

async function login(page, username, password) {
  await page.goto('/login')
  await page.getByRole('textbox', { name: 'اسم المستخدم', exact: true }).fill(username)
  await page.getByRole('textbox', { name: 'كلمة المرور', exact: true }).fill(password)
  await page.getByRole('button', { name: 'تسجيل الدخول' }).click()
  await page.waitForURL('/')
}

async function apiLogin(request, username, password) {
  const res = await request.post(`${API}/auth/login`, {
    data: { username, password },
  })
  expect(res.status()).toBe(200)
  return (await res.json())?.data?.token
}

async function deleteTicketByTitle(request, token, title) {
  if (!token) return
  const res = await request.get(`${API}/tickets?search=${encodeURIComponent(title)}&limit=100`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!res.ok()) return
  const items = (await res.json())?.data?.items || []
  for (const t of items.filter((x) => x.title === title)) {
    await request.delete(`${API}/tickets/${t.id}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
  }
}

test.describe('لوحة مهام الفنيين', () => {
  test('المدير ينشئ مهمة من اللوحة ثم يفتح البلاغ من الصف عبر ?ticket= ويُنظّف الرابط عند الإغلاق', async ({ page, request }) => {
    const tag = `E2E-مهمة-${stamp()}`
    let adminToken = null
    try {
      adminToken = await apiLogin(request, E2E_ADMIN, E2E_ADMIN_PASS)
      await login(page, E2E_ADMIN, E2E_ADMIN_PASS)
      await clickSidebarLink(page, 'مهام الفنيين')
      await page.waitForURL(/\/technician-tasks/)
      await expect(page.getByRole('heading', { name: 'جدول مهام الفنيين' })).toBeVisible()

      // إنشاء مهمة من زر اللوحة (النموذج المشترك مع صفحة البلاغات)
      await page.getByRole('button', { name: 'إنشاء مهمة' }).click()
      const dialog = page.getByRole('dialog', { name: 'إضافة بلاغ جديد' })
      await expect(dialog).toBeVisible()
      await dialog.getByLabel('عنوان البلاغ *').fill(tag)
      await dialog.getByLabel('اسم العميل *').fill('عميل لوحة المهام')
      await dialog.getByLabel('هاتف العميل').fill('0599111222')
      await dialog.getByLabel('وصف الخلل').fill('عطل تجريبي من لوحة المهام')
      await dialog.getByRole('button', { name: 'إنشاء البلاغ' }).click()
      await expect(dialog).toHaveCount(0)

      // البلاغ غير المسند يظهر في «بلاغات بلا إسناد» وصفّه رابط يفتح النافذة عبر ?ticket=ID
      const rowLink = page.getByRole('link', { name: new RegExp(tag) }).first()
      await expect(rowLink).toBeVisible({ timeout: 10000 })
      await rowLink.click()
      await page.waitForURL(/\/tickets\?ticket=\d+/)
      const ticketId = Number(new URL(page.url()).searchParams.get('ticket'))
      expect(ticketId).toBeGreaterThan(0)

      const detail = page.getByRole('dialog', { name: 'تفاصيل البلاغ' })
      await expect(detail).toBeVisible()
      await expect(detail.getByRole('heading', { name: tag })).toBeVisible({ timeout: 10000 })
      await expect(detail.getByText('عميل لوحة المهام').first()).toBeVisible()

      // الإغلاق ينظّف ?ticket من شريط العنوان
      await detail.locator('button', { hasText: 'إغلاق' }).last().click()
      await expect(detail).toHaveCount(0)
      await expect.poll(() => new URL(page.url()).searchParams.has('ticket')).toBe(false)
    } finally {
      await deleteTicketByTitle(request, adminToken, tag)
    }
  })

  test('الفني يرى «مهامي» بلا زر «إنشاء مهمة» ويفتح تفاصيل مهمته المسندة', async ({ page, request }) => {
    const tag = `E2E-مهمة-فني-${stamp()}`
    let adminToken = null
    try {
      adminToken = await apiLogin(request, E2E_ADMIN, E2E_ADMIN_PASS)
      // جلب معرّف الفني ثم إنشاء بلاغ مسند إليه عبر API ليكون الفحص حتمياً
      const usersRes = await request.get(`${API}/users?limit=100`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
      expect(usersRes.status()).toBe(200)
      const users = (await usersRes.json())?.data?.items || []
      const tech = users.find((u) => u.username === E2E_TECH)
      expect(tech).toBeTruthy()

      const created = await request.post(`${API}/tickets`, {
        headers: { Authorization: `Bearer ${adminToken}` },
        data: { title: tag, customer_name: 'عميل الفني', assigned_to: tech.id },
      })
      expect([200, 201]).toContain(created.status())
      const ticketId = (await created.json())?.data?.id
      expect(ticketId).toBeGreaterThan(0)

      await login(page, E2E_TECH, E2E_TECH_PASS)
      await clickSidebarLink(page, 'مهام الفنيين')
      await page.waitForURL(/\/technician-tasks/)
      await expect(page.getByRole('heading', { name: 'مهامي' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'إنشاء مهمة' })).toHaveCount(0)

      const rowLink = page.getByRole('link', { name: new RegExp(tag) }).first()
      await expect(rowLink).toBeVisible({ timeout: 10000 })
      await rowLink.click()
      await page.waitForURL(new RegExp(`/tickets\\?ticket=${ticketId}`))

      const detail = page.getByRole('dialog', { name: 'تفاصيل البلاغ' })
      await expect(detail).toBeVisible()
      await expect(detail.getByRole('heading', { name: tag })).toBeVisible({ timeout: 10000 })
      await expect(detail.getByText('عميل الفني').first()).toBeVisible()
    } finally {
      await deleteTicketByTitle(request, adminToken, tag)
    }
  })

  test('حالة الخطأ في اللوحة تعرض تنبيهاً وزر «إعادة المحاولة» يستعيد البيانات', async ({ page }) => {
    const pattern = '**/api/reports/technician-workload*'
    await login(page, E2E_ADMIN, E2E_ADMIN_PASS)
    await page.route(pattern, (route) => route.abort('failed'))
    try {
      await clickSidebarLink(page, 'مهام الفنيين')
      await page.waitForURL(/\/technician-tasks/)

      const errorAlert = page.getByRole('alert').filter({ hasText: 'تعذّر جلب جدول المهام' })
      await expect(errorAlert).toBeVisible({ timeout: 15000 })
      const retryBtn = errorAlert.getByRole('button', { name: 'إعادة المحاولة' })
      await expect(retryBtn).toBeVisible()

      // رفع الاعتراض ثم إعادة المحاولة يدوياً → تعود البيانات وتختفي حالة الخطأ
      await page.unroute(pattern)
      await retryBtn.click()
      await expect(errorAlert).toHaveCount(0, { timeout: 15000 })
      await expect(page.getByText('@e2e_runner')).toBeVisible({ timeout: 15000 })
    } finally {
      await page.unroute(pattern).catch(() => {})
    }
  })
})
