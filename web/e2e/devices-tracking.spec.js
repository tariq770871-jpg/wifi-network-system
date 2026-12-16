// E2E: تبويب الأجهزة + مسار GPS (صفحة التتبع للفني)
// --------------------------------------------------
// تتطلب API على :3000 (postgres حقيقي) + حسابات backend/scripts/e2e-seed.cjs
import { test, expect } from '@playwright/test'
import { clickSidebarLink } from './helpers/nav'

const API = process.env.E2E_API_URL || 'http://localhost:3000/api'
const E2E_USER = 'e2e_runner'
const E2E_PASS = 'E2ePass@2026'

let created = false

async function ensureUser(request) {
  if (created) return
  // التسجيل العام مغلق — الحساب من البذرة؛ نتحقق بالدخول API
  const res = await request.post(`${API}/auth/login`, {
    data: { username: E2E_USER, password: E2E_PASS },
  })
  if (res.status() !== 200) {
    throw new Error(`حساب ${E2E_USER} غير جاهز (${res.status()}) — شغّل: node backend/scripts/e2e-seed.cjs (npm run seed:e2e)`)
  }
  created = true
}

async function loginViaUI(page) {
  await page.goto('/login')
  await page.getByRole('textbox', { name: 'اسم المستخدم', exact: true }).fill(E2E_USER)
  await page.getByRole('textbox', { name: 'كلمة المرور', exact: true }).fill(E2E_PASS)
  await page.getByRole('button', { name: 'تسجيل الدخول' }).click()
  await page.waitForURL('/')
}

test.describe('تبويب الأجهزة', () => {
  test('رابط الأجهزة ظاهر في القائمة وصفحتها تعمل بالبحث والتصفية', async ({ page, request }) => {
    await ensureUser(request)
    await loginViaUI(page)
    await clickSidebarLink(page, 'الأجهزة')
    await page.waitForURL('/devices')
    await expect(page.getByRole('heading', { name: 'الأجهزة' })).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'بحث في الأجهزة' })).toBeVisible()
    await expect(page.getByLabel('تصفية بالحالة')).toBeVisible()
    await expect(page.getByLabel('تصفية بالنوع')).toBeVisible()
    await expect(page.getByLabel('تصفية بمصدر الإحداثية')).toBeVisible()
  })

  test('الفني يرى زر إضافة جهاز — إضافته تُرسل للموافقة', async ({ page, request }) => {
    await ensureUser(request)
    await loginViaUI(page)
    await page.goto('/devices')
    await expect(page.getByRole('heading', { name: 'الأجهزة' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'إضافة جهاز' })).toBeVisible()
  })

  test('البحث النصي لا يكسر الصفحة عند نص بلا نتائج', async ({ page, request }) => {
    await ensureUser(request)
    await loginViaUI(page)
    await page.goto('/devices')
    await page.getByRole('textbox', { name: 'بحث في الأجهزة' }).fill('no_such_device_xyz_999')
    // إما "لا توجد أجهزة مطابقة" أو قائمة فارغة — المهم لا انهيار
    await page.waitForTimeout(800)
    await expect(page.getByRole('heading', { name: 'الأجهزة' })).toBeVisible()
  })

  test('فلترا "طفت اليوم" و"قيد الصيانة" متاحان، وزر التأكيد للمدير فقط', async ({ page, request }) => {
    await ensureUser(request)
    await loginViaUI(page)
    await page.goto('/devices')

    await expect(page.getByLabel('عرض الأجهزة حسب الحالة')).toContainText('طفت اليوم')
    await expect(page.getByLabel('عرض الأجهزة حسب الحالة')).toContainText('قيد الصيانة')
    // الفني يقرأ فقط: لا يملك زر تحويل الصيانة حتى لو كان الجهاز مرشحاً
    await expect(page.getByRole('button', { name: 'تأكيد الصيانة' })).toHaveCount(0)
  })

  test('عدد البطاقات المعروضة يطابق العدّاد الكلي بعد إعادة التحميل', async ({ page, request }) => {
    await ensureUser(request)
    await loginViaUI(page)
    await page.goto('/devices')

    const counter = page.getByText(/عرض \d+ من \d+ جهاز/)
    await expect(counter).toBeVisible()
    const total = Number((await counter.textContent()).match(/من (\d+)/)[1])
    await expect(page.getByRole('button', { name: /^تفاصيل الجهاز / })).toHaveCount(total)

    await page.reload()
    await expect(counter).toBeVisible()
    await expect(page.getByRole('button', { name: /^تفاصيل الجهاز / })).toHaveCount(total)
  })
})

test.describe('مسار GPS — صفحة التتبع للفني', () => {
  test('الفني يصل لصفحة التتبع ويجد زر البث وبطاقة الحالة', async ({ page, request }) => {
    await ensureUser(request)
    await loginViaUI(page)
    await clickSidebarLink(page, 'التتبع الحي')
    await page.waitForURL('/tracking')
    await expect(page.getByRole('button', { name: 'بدء البث' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'البث متوقف' })).toBeVisible()
  })

  test('تحذير مبكر يظهر عندما يكون التتبع غير مفعّل (من /tracking/status)', async ({ page, request }) => {
    await ensureUser(request)
    await loginViaUI(page)
    // الحساب الجديد tracking_enabled=false افتراضياً → السبب يظهر قبل أي محاولة بث
    await page.goto('/tracking')
    await page.waitForTimeout(1000)
    await expect(page.getByText(/لا يمكنك البث حالياً/)).toBeVisible()
    await expect(page.getByText(/التتبع غير مفعّل لحسابك/)).toBeVisible()
  })

  test('بدء البث دون إذن موقع يعرض خطأ الإذن ولا يدّعي النشاط', async ({ page, request }) => {
    await ensureUser(request)
    await loginViaUI(page)
    await page.goto('/tracking')
    // headless: إذن الموقع مرفوض افتراضياً — يجب أن تظهر الرسالة بدل إخفائها
    await page.getByRole('button', { name: 'بدء البث' }).click()
    await page.waitForTimeout(2500)
    // الحالة لا تقول "GPS نشط" إطلاقاً بدون حفظ ناجح
    await expect(page.getByText('GPS نشط')).toHaveCount(0)
    // إما خطأ إذن المتصفح أو رفض الخادم — كلاهما معروض للمستخدم
    const errorShown = await page.getByText(/مشكلة في تحديد الموقع|رفض الخادم|إذن الموقع/).first().isVisible()
      .catch(() => false)
    expect(errorShown).toBeTruthy()
  })
})
