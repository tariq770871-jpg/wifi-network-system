import { useEffect, useRef } from 'react'

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',')

/** Keeps keyboard focus inside an open dialog and restores it when the dialog closes. */
export default function useFocusTrap(open, { onClose } = {}) {
  const containerRef = useRef(null)
  const openerRef = useRef(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!open) return undefined
    openerRef.current = document.activeElement
    const container = containerRef.current
    if (!container) return undefined

    const focusables = () => Array.from(container.querySelectorAll(FOCUSABLE))
      .filter((element) => element.getClientRects().length > 0)
    const first = focusables()[0]
    first?.focus()

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        onCloseRef.current?.()
        return
      }
      if (event.key !== 'Tab') return
      const items = focusables()
      if (items.length === 0) {
        event.preventDefault()
        return
      }
      const firstItem = items[0]
      const lastItem = items[items.length - 1]
      if (event.shiftKey && document.activeElement === firstItem) {
        event.preventDefault()
        lastItem.focus()
      } else if (!event.shiftKey && document.activeElement === lastItem) {
        event.preventDefault()
        firstItem.focus()
      }
    }

    container.addEventListener('keydown', onKeyDown)
    return () => {
      container.removeEventListener('keydown', onKeyDown)
      if (openerRef.current && typeof openerRef.current.focus === 'function') openerRef.current.focus()
    }
  }, [open])

  return containerRef
}
