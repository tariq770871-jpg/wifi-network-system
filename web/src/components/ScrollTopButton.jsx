import { useEffect, useState } from 'react'
import { ArrowUp, ArrowDown } from 'lucide-react'

/**
 * أزرار تمرير سريع عائمة: صعود لأعلى الصفحة ونزول لآخرها.
 * التطبيق يمرّر داخل عنصر <main> وليس داخل نافذة المتصفح، لذلك نراقب العنصر نفسه
 * (مع دعم النافذة كبديل) ونُحدّث الظهور عند تغيّر المحتوى أو المقاس.
 */
function getScroller() {
  const main = document.querySelector('main')
  if (main && main.scrollHeight > main.clientHeight + 120) {
    return { el: main, win: false }
  }
  const doc = document.documentElement
  if (doc.scrollHeight > doc.clientHeight + 120) {
    return { el: doc, win: true }
  }
  return null
}

export default function ScrollTopButton() {
  const [visible, setVisible] = useState(false)
  const [atBottom, setAtBottom] = useState(false)

  useEffect(() => {
    const update = () => {
      const scroller = getScroller()
      if (!scroller) {
        setVisible(false)
        return
      }
      const { el, win } = scroller
      const max = win
        ? document.documentElement.scrollHeight - window.innerHeight
        : el.scrollHeight - el.clientHeight
      const y = win ? (window.scrollY || 0) : el.scrollTop
      setVisible(true)
      setAtBottom(max > 0 && y >= max - 80)
    }

    update()
    const main = document.querySelector('main')
    window.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    if (main) main.addEventListener('scroll', update, { passive: true })

    // المحتوى يُحمّل بعد فتح الصفحة (قوائم الأجهزة/التذاكر) — نعيد القياس عند تغيّره
    const observers = []
    if (typeof ResizeObserver !== 'undefined' && main) {
      const ro = new ResizeObserver(update)
      ro.observe(main)
      observers.push(ro)
    }
    if (typeof MutationObserver !== 'undefined' && main) {
      const mo = new MutationObserver(update)
      mo.observe(main, { childList: true, subtree: true })
      observers.push(mo)
    }

    return () => {
      window.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
      if (main) main.removeEventListener('scroll', update)
      observers.forEach((o) => o.disconnect())
    }
  }, [])

  const scrollTo = (top) => {
    const scroller = getScroller()
    if (!scroller) return
    if (scroller.win) window.scrollTo({ top, behavior: 'smooth' })
    else scroller.el.scrollTo({ top, behavior: 'smooth' })
  }

  if (!visible) return null

  return (
    <div className="fixed left-3 bottom-24 sm:left-5 sm:bottom-6 z-40 flex flex-col gap-2 print:hidden" aria-label="تمرير سريع للصفحة">
      {!atBottom && (
        <button
          type="button"
          onClick={() => scrollTo(Number.MAX_SAFE_INTEGER)}
          aria-label="النزول إلى آخر الصفحة"
          title="النزول إلى آخر الصفحة"
          className="w-11 h-11 sm:w-10 sm:h-10 rounded-full bg-white/95 dark:bg-gray-800/95 border border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 shadow-lg backdrop-blur flex items-center justify-center hover:bg-primary hover:text-white dark:hover:bg-primary transition-colors"
        >
          <ArrowDown size={18} />
        </button>
      )}
      <button
        type="button"
        onClick={() => scrollTo(0)}
        aria-label="الصعود إلى بداية الصفحة"
        title="الصعود إلى بداية الصفحة"
        className={`w-11 h-11 sm:w-10 sm:h-10 rounded-full shadow-lg backdrop-blur flex items-center justify-center transition-colors ${
          atBottom
            ? 'bg-primary text-white hover:bg-primary-dark'
            : 'bg-white/95 dark:bg-gray-800/95 border border-gray-200 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-primary hover:text-white dark:hover:bg-primary'
        }`}
      >
        <ArrowUp size={18} />
      </button>
    </div>
  )
}
