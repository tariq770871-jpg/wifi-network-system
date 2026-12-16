// E2E: البلاغات — تفاصيل وتعديل وحذف وبحث خادمي وملاحظات إتمام
// --------------------------------------------------------------
// تتطلب API على :3000 (في CI) أو E2E_API_URL (محلياً) + حسابات e2e-seed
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

test.describe('البلاغات — تفاصيل وتعديل وحذف وبحث خادمي', () => {
  test('المدير ينشئ بلاغاً ثم يفتح تفاصيله ويعدّله ويبحث عنه ويحذفه', async ({ page }) => {
    const tag = `E2E-بلاغ-${stamp()}`
    await login(page, E2E_ADMIN, E2E_ADMIN_PASS)
    await clickSidebarLink(page, 'البلاغات')
    await page.waitForURL('/tickets')
    await expect(page.getByRole('heading', { name: 'البلاغات' })).toBeVisible()

    // إنشاء بلاغ من الواجهة
    await page.getByRole('button', { name: 'بلاغ جديد' }).click()
    const newDialog = page.getByRole('dialog', { name: 'إضافة بلاغ جديد' })
    await newDialog.getByLabel('عنوان البلاغ *').fill(tag)
    await newDialog.getByLabel('اسم العميل *').fill('عميل اختبار E2E')
    await newDialog.getByLabel('هاتف العميل').fill('0599000111')
    await newDialog.getByLabel('وصف الخلل').fill('وصف أولي للبلاغ')
    await newDialog.getByRole('button', { name: 'إنشاء البلاغ' }).click()
    await expect(newDialog).toHaveCount(0)

    // يظهر في الجدول (أحدث بلاغ في الصفحة الأولى)
    await expect(page.getByText(tag).first()).toBeVisible({ timeout: 10000 })

    // فتح التفاصيل من عنوان البلاغ
    await page.getByRole('button', { name: tag }).first().click()
    const detail = page.getByRole('dialog', { name: 'تفاصيل البلاغ' })
    await expect(detail).toBeVisible()
    await expect(detail.getByText('وصف أولي للبلاغ')).toBeVisible()
    await expect(detail.getByText('عميل اختبار E2E').first()).toBeVisible()

    // تعديل العنوان والأولوية
    await detail.getByRole('button', { name: 'تعديل البلاغ' }).click()
    await detail.getByLabel('عنوان البلاغ *').fill(`${tag} معدّل`)
    await detail.getByLabel('الأولوية').selectOption('urgent')
    await detail.getByRole('button', { name: 'حفظ التعديلات' }).click()
    await expect(detail.getByRole('heading', { name: `${tag} معدّل` })).toBeVisible({ timeout: 10000 })
    await expect(detail.getByText('الأولوية: عاجل')).toBeVisible()
    await detail.locator('button', { hasText: 'إغلاق' }).last().click()
    await expect(detail).toHaveCount(0)

    // البحث الخادمي: جزء مميز من العنوان المعدّل يعيد البلاغ المطلوب فقط
    const search = page.getByRole('textbox', { name: 'بحث في البلاغات' })
    await search.fill(`${tag} معدّل`)
    await expect(page.getByRole('button', { name: `${tag} معدّل` }).first()).toBeVisible({ timeout: 10000 })
    await search.fill('')

    // حذف البلاغ مع تأكيد
    await page.getByRole('button', { name: `${tag} معدّل` }).first().click()
    const detail2 = page.getByRole('dialog', { name: 'تفاصيل البلاغ' })
    await detail2.getByRole('button', { name: 'حذف البلاغ' }).click()
    await detail2.getByRole('button', { name: 'تأكيد الحذف' }).click()
    await expect(detail2).toHaveCount(0)
    await expect(page.getByText(`${tag} معدّل`)).toHaveCount(0, { timeout: 10000 })
  })

  test('الفني يتبنّى بلاغاً ثم يبدأ العمل ويكمله بملاحظات تظهر في التفاصيل', async ({ page, request }) => {
    const tag = `E2E-فني-${stamp()}`
    // المدير ينشئ البلاغ عبر API ليكون الفحص حتمياً
    const loginRes = await request.post(`${API}/auth/login`, {
      data: { username: E2E_ADMIN, password: E2E_ADMIN_PASS },
    })
    expect(loginRes.status()).toBe(200)
    const token = (await loginRes.json())?.data?.token
    const created = await request.post(`${API}/tickets`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { title: tag, customer_name: 'عميل الفني', description: 'عطل يحتاج زيارة' },
    })
    expect([200, 201]).toContain(created.status())

    // دخول الفني والبحث عن البلاغ
    await login(page, E2E_TECH, E2E_TECH_PASS)
    await clickSidebarLink(page, 'البلاغات')
    await page.waitForURL('/tickets')
    await page.getByRole('textbox', { name: 'بحث في البلاغات' }).fill(tag)
    await expect(page.getByText(tag).first()).toBeVisible({ timeout: 10000 })

    const row = page.locator('tr', { hasText: tag }).first()
    await row.getByRole('button', { name: 'تبنّي البلاغ' }).click()
    await expect(row.getByRole('button', { name: 'بدء العمل' })).toBeVisible({ timeout: 10000 })
    await row.getByRole('button', { name: 'بدء العمل' }).click()
    await expect(row.getByRole('button', { name: 'إكمال' })).toBeVisible({ timeout: 10000 })
    await row.getByRole('button', { name: 'إكمال' }).click()

    // نافذة ملاحظات الإكمال
    const completeModal = page.getByRole('dialog', { name: 'إكمال البلاغ' })
    await completeModal.getByLabel('ملاحظات الإكمال (اختياري)').fill('تم استبدال الكابل وإعادة التشغيل')
    await completeModal.getByRole('button', { name: 'تأكيد الإكمال' }).click()
    await expect(completeModal).toHaveCount(0)

    // الفني يفتح التفاصيل ويرى الحالة "مكتمل" وملاحظات الإكمال
    await page.getByRole('button', { name: tag }).first().click()
    const detail = page.getByRole('dialog', { name: 'تفاصيل البلاغ' })
    await expect(detail.getByText('مكتمل').first()).toBeVisible({ timeout: 10000 })
    await expect(detail.getByText('ملاحظات الإكمال')).toBeVisible()
    await expect(detail.getByText('تم استبدال الكابل وإعادة التشغيل')).toBeVisible()
  })
})
