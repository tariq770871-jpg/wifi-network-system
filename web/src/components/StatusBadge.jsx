/**
 * StatusBadge — شارة حالة موحّدة لكل النظام
 * -----------------------------------------
 * نغمة لونية واحدة بدل نسخ كلاسات الشارات يدوياً في كل صفحة.
 * الاستخدام: <StatusBadge tone="success">متصل</StatusBadge>
 * أو لل statuses المعروفة: tone={toneForStatus(device.status)}
 */

const TONES = {
    success: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/20',
    danger: 'bg-red-50 text-red-700 ring-red-600/20 dark:bg-red-500/10 dark:text-red-400 dark:ring-red-500/20',
    warning: 'bg-amber-50 text-amber-700 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-400 dark:ring-amber-500/20',
    info: 'bg-blue-50 text-blue-700 ring-blue-600/20 dark:bg-blue-500/10 dark:text-blue-400 dark:ring-blue-500/20',
    neutral: 'bg-gray-100 text-gray-600 ring-gray-500/20 dark:bg-gray-700/50 dark:text-gray-300 dark:ring-gray-600/40',
};

const STATUS_TONE_MAP = {
    online: 'success',
    active: 'success',
    approved: 'success',
    completed: 'success',
    running: 'success',
    enabled: 'success',
    connected: 'success',
    ok: 'success',
    offline: 'danger',
    rejected: 'danger',
    cancelled: 'danger',
    canceled: 'danger',
    expired: 'danger',
    failed: 'danger',
    error: 'danger',
    disconnected: 'danger',
    pending: 'warning',
    maintenance: 'warning',
    partial: 'warning',
    expiring_soon: 'warning',
    assigned: 'info',
    in_progress: 'info',
    processing: 'info',
    new: 'info',
    reviewed: 'info',
    suspended: 'warning',
};

/** تحويل قيمة حالة معروفة إلى نغمة موحدة — المجهول محايد. */
export function toneForStatus(status) {
    const key = String(status || '').trim().toLowerCase();
    return STATUS_TONE_MAP[key] || 'neutral';
}

const SIZES = {
    sm: 'px-2 py-0.5 rounded-full text-[10px] font-bold',
    md: 'px-2.5 py-1 rounded-lg text-xs font-medium',
    pill: 'px-2.5 py-1 rounded-full text-xs font-bold',
};

export default function StatusBadge({ tone = 'neutral', size = 'md', children, className = '', dir }) {
    return (
        <span
            dir={dir}
            className={`inline-flex items-center gap-1 ring-1 ${SIZES[size] || SIZES.md} ${TONES[tone] || TONES.neutral} ${className}`}
        >
            {children}
        </span>
    );
}
