/**
 * Date Formatting - criterion 6: الدعم العالمي
 * تنسيق موحد للتواريخ عبر Intl مع دعم اللغة العربية والمناطق الزمنية
 *
 * قاعدة موحّدة لكل الواجهة: كل التواريخ تمر من هنا (لا toLocaleString مباشر
 * في الصفحات) حتى لا تختلط أرقام عربية مشرقية ولاتينية أو صيغ ar-SA/ar-EG/en-GB.
 */

const DEFAULT_LOCALE = 'ar'

function toValidDate(date) {
  if (date === undefined || date === null || date === '') return null
  const d = date instanceof Date ? date : new Date(date)
  return Number.isNaN(d.getTime()) ? null : d
}

/**
 * تنسيق تاريخ قصير: 15 سبتمبر 2026 (أو حسب locale)
 */
export function formatDate(date, locale = DEFAULT_LOCALE, options = {}) {
  const d = toValidDate(date)
  if (!d) return '-'
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    ...options,
  }).format(d)
}

/**
 * تنسيق تاريخ ووقت: 15 سبتمبر 2026، 03:45 م
 */
export function formatDateTime(date, locale = DEFAULT_LOCALE, options = {}) {
  return formatDate(date, locale, {
    hour: '2-digit',
    minute: '2-digit',
    ...options,
  })
}

/**
 * وقت فقط: 03:45 م — لسجلات النبض والتنبيهات
 */
export function formatTime(date, locale = DEFAULT_LOCALE, options = {}) {
  const d = toValidDate(date)
  if (!d) return '-'
  return new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    ...options,
  }).format(d)
}

/**
 * يوم وشهر فقط: 15 سبتمبر — لمحاور الرسوم البيانية
 */
export function formatDayMonth(date, locale = DEFAULT_LOCALE) {
  const d = toValidDate(date)
  if (!d) return '-'
  return new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
  }).format(d)
}

/**
 * وقت نسبي بالعربية: "قبل 5 دقائق"
 */
export function formatRelative(date, locale = DEFAULT_LOCALE) {
  const d = toValidDate(date)
  if (!d) return '-'

  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' })
  const diffMs = d.getTime() - Date.now()
  const diffMin = Math.round(diffMs / 60000)

  if (Math.abs(diffMin) < 60) return rtf.format(diffMin, 'minute')
  const diffHours = Math.round(diffMs / 3600000)
  if (Math.abs(diffHours) < 24) return rtf.format(diffHours, 'hour')
  return rtf.format(Math.round(diffMs / 86400000), 'day')
}

/**
 * تنسيق أرقام بفواصل
 */
export function formatNumber(num, locale = DEFAULT_LOCALE) {
  if (num === undefined || num === null || Number.isNaN(Number(num))) return '-'
  return new Intl.NumberFormat(locale).format(Number(num))
}
