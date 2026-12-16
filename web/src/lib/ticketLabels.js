// تسميات البلاغات الموحّدة — مصدر واحد لصفحة البلاغات ولوحة مهام الفنيين ونموذج الإنشاء المشترك.
// لا تغيّر النصوص المحفوظة هنا إلا بتحديث اختبارات E2E التي تعتمد عليها.

export const TICKET_STATUS_LABELS = {
  pending: 'قيد الانتظار',
  assigned: 'معين',
  in_progress: 'قيد التنفيذ',
  completed: 'مكتمل',
  cancelled: 'ملغي',
}

export const TICKET_PRIORITY_LABELS = {
  urgent: 'عاجل',
  high: 'عالي',
  medium: 'متوسط',
  low: 'منخفض',
}

export const TICKET_PRIORITY_CONFIG = {
  low: { label: TICKET_PRIORITY_LABELS.low, color: 'text-gray-500', bg: 'bg-gray-100 dark:bg-gray-700' },
  medium: { label: TICKET_PRIORITY_LABELS.medium, color: 'text-blue-600 dark:text-blue-400', bg: 'bg-blue-50 dark:bg-blue-500/10' },
  high: { label: TICKET_PRIORITY_LABELS.high, color: 'text-orange-600 dark:text-orange-400', bg: 'bg-orange-50 dark:bg-orange-500/10' },
  urgent: { label: TICKET_PRIORITY_LABELS.urgent, color: 'text-red-600 dark:text-red-400', bg: 'bg-red-50 dark:bg-red-500/10' },
}

export const TICKET_PRIORITY_CHIPS = {
  urgent: 'bg-red-50 text-red-700 ring-red-600/20 dark:bg-red-500/10 dark:text-red-400 dark:ring-red-500/20',
  high: 'bg-orange-50 text-orange-700 ring-orange-600/20 dark:bg-orange-500/10 dark:text-orange-400 dark:ring-orange-500/20',
  medium: 'bg-blue-50 text-blue-700 ring-blue-600/20 dark:bg-blue-500/10 dark:text-blue-400 dark:ring-blue-500/20',
  low: 'bg-gray-100 text-gray-600 ring-gray-500/20 dark:bg-gray-700 dark:text-gray-300 dark:ring-gray-600/40',
}
