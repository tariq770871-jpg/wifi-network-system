/**
 * هياكل تحميل (Skeleton) — بديل محترف لدوّارات التحميل الكاملة الصفحة.
 * تعتمد صنف .skeleton الموجود في index.css (تدرج متحرك + وضع ليلي).
 * الـspinners الصغيرة داخل الأزرار تبقى كما هي — مكانها الصحيح هناك.
 */

export function Skeleton({ className = '' }) {
    return <div aria-hidden="true" className={`skeleton ${className}`} />;
}

const BAR_WIDTHS = ['w-2/5', 'w-3/5', 'w-1/3', 'w-1/2', 'w-2/3', 'w-1/4'];

export function TableSkeleton({ rows = 6 }) {
    return (
        <div role="status" aria-label="جارٍ التحميل">
            <div className="px-5 py-4 border-b border-gray-100 dark:border-gray-700/50">
                <Skeleton className="h-4 w-40" />
            </div>
            <div className="divide-y divide-gray-50 dark:divide-gray-700/30">
                {Array.from({ length: rows }).map((_, i) => (
                    <div key={i} className="flex items-center gap-4 px-5 py-4">
                        <Skeleton className="h-9 w-9 rounded-xl shrink-0" />
                        <div className="flex-1 space-y-2">
                            <Skeleton className={`h-3.5 ${BAR_WIDTHS[i % BAR_WIDTHS.length]}`} />
                            <Skeleton className={`h-3 ${BAR_WIDTHS[(i + 2) % BAR_WIDTHS.length]} opacity-70`} />
                        </div>
                        <Skeleton className="h-5 w-16 rounded-lg shrink-0" />
                    </div>
                ))}
            </div>
        </div>
    );
}

export function CardsSkeleton({ count = 4 }) {
    return (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4" role="status" aria-label="جارٍ التحميل">
            {Array.from({ length: count }).map((_, i) => (
                <div key={i} className="card p-5 space-y-3">
                    <Skeleton className="h-8 w-10 rounded-lg" />
                    <Skeleton className={`h-4 ${BAR_WIDTHS[i % BAR_WIDTHS.length]}`} />
                    <Skeleton className="h-3 w-1/2 opacity-70" />
                </div>
            ))}
        </div>
    );
}

export function ListSkeleton({ rows = 5 }) {
    return (
        <div className="space-y-2" role="status" aria-label="جارٍ التحميل">
            {Array.from({ length: rows }).map((_, i) => (
                <div key={i} className="card flex items-center gap-4 px-4 py-3.5">
                    <Skeleton className="h-10 w-10 rounded-xl shrink-0" />
                    <div className="flex-1 space-y-2">
                        <Skeleton className={`h-3.5 ${BAR_WIDTHS[i % BAR_WIDTHS.length]}`} />
                        <Skeleton className="h-3 w-1/3 opacity-70" />
                    </div>
                    <Skeleton className="h-5 w-14 rounded-lg shrink-0" />
                </div>
            ))}
        </div>
    );
}
