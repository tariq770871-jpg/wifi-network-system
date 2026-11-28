import { useQuery } from '@tanstack/react-query'
import { Network, ChevronDown } from 'lucide-react'
import { sitesApi } from '../services/sites.service'
import { useSiteStore } from '../hooks/useSiteStore'

// FEATURE: مبدّل الشبكات — قائمة منسدلة أعلى الشاشة
// يظهر في كل الصفحات، ويغير فلترة البلاغات والأجهزة فوراً (مفاتيح react-query تتضمن الشبكة)
export default function SiteSwitcher() {
  const { selectedSiteId, setSelectedSiteId } = useSiteStore()

  const { data } = useQuery({
    queryKey: ['sites'],
    queryFn: () => sitesApi.getAll(),
    staleTime: 5 * 60 * 1000, // القائمة ثابتة نسبياً — لا حاجة لإعادة الجلب مع كل تنقل
  })
  const sites = Array.isArray(data?.data?.items) ? data.data.items : []

  const current = sites.find((s) => String(s.id) === String(selectedSiteId))

  return (
    <div className="relative flex items-center">
      <Network size={15} className="text-primary pointer-events-none" />
      <select
        value={String(selectedSiteId)}
        onChange={(e) => setSelectedSiteId(e.target.value === 'all' ? 'all' : e.target.value)}
        className="appearance-none bg-transparent pr-1.5 pl-6 py-1.5 rounded-lg text-sm font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700 cursor-pointer outline-none focus:ring-2 focus:ring-primary/40 max-w-[110px] sm:max-w-[180px] truncate"
        aria-label="التنقل بين الشبكات"
        title={current ? `الشبكة الحالية: ${current.name}` : 'كل الشبكات'}
      >
        <option value="all">كل الشبكات</option>
        {sites.map((s) => (
          <option key={s.id} value={String(s.id)}>
            {s.name}
          </option>
        ))}
      </select>
      <ChevronDown size={13} className="text-gray-400 pointer-events-none -mr-4" />
    </div>
  )
}
