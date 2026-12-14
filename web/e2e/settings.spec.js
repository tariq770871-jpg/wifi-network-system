// E2E: مراسي تبويبات الإعدادات (/settings#password وغيرها)
import { test, expect } from '@playwright/test'

const E2E_ADMIN = 'e2e_admin'
const E2E_ADMIN_PASS = process.env.E2E_ADMIN_PASSWORD || 'E2eAdmin@2026'

async function loginAdmin(page) {
  await page.goto('/login')
  await page.getByRole('textbox', { name: 'اسم المستخدم', exact: true }).fill(E2E_ADMIN)
  await page.getByRole('textbox', { name: 'كلمة المرور', exact: true }).fill(E2E_ADMIN_PASS)
  await page.getByRole('button', { name: 'تسجيل الدخول' }).click()
  await page.waitForURL('/')
}

test.describe('الإعدادات — مراسي التبويبات', () => {
  test('فتح /settings#password يحدد تبويب كلمة المرور مباشرة', async ({ page }) => {
    await loginAdmin(page)
    await page.goto('/settings#password')
    await expect(page.getByRole('heading', { name: 'تغيير كلمة المرور' })).toBeVisible()
    await expect(page.getByRole('tab', { name: 'كلمة المرور' })).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByRole('tab', { name: 'الملف الشخصي' })).toHaveAttribute('aria-selected', 'false')
  })

  test('التبديل بين التبويبات يحدّث الهاش ويظهر اللوحة الصحيحة', async ({ page }) => {
    await loginAdmin(page)
    await page.goto('/settings')
    await expect(page.getByRole('heading', { name: 'الملف الشخصي' })).toBeVisible()
    await page.getByRole('tab', { name: 'المظهر' }).click()
    await expect(page).toHaveURL(/#appearance$/)
    await expect(page.getByRole('heading', { name: 'المظهر' })).toBeVisible()
    await expect(page.getByRole('tab', { name: 'المظهر' })).toHaveAttribute('aria-selected', 'true')
  })
})
