import { useSyncExternalStore } from 'react'

// FEATURE: حالة اتصال واحدة تُغذّى من طلبات API ومن أحداث المتصفح،
// فتظهر للمستخدم قبل أن يرى شاشة فارغة بلا تفسير.
export const CONNECTION = {
  ONLINE: 'online',
  SLOW: 'slow',
  OFFLINE: 'offline',
}

const SLOW_MS = 4000
const listeners = new Set()
let status = typeof navigator !== 'undefined' && navigator.onLine === false
  ? CONNECTION.OFFLINE
  : CONNECTION.ONLINE
let monitorStarted = false

function emit(next) {
  if (next === status) return
  status = next
  listeners.forEach((listener) => listener())
}

/** استجابة وصلت فعلاً — حتى لو كانت 4xx/5xx فالخادم متاح. */
export function reportSuccess(elapsedMs) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    emit(CONNECTION.OFFLINE)
    return
  }
  emit(Number(elapsedMs) >= SLOW_MS ? CONNECTION.SLOW : CONNECTION.ONLINE)
}

/** فشل على مستوى الشبكة (لا استجابة من الخادم). */
export function reportNetworkError() {
  emit(CONNECTION.OFFLINE)
}

export function subscribeConnection(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getConnectionStatus() {
  return status
}

export function startConnectionMonitor() {
  if (monitorStarted || typeof window === 'undefined') return
  monitorStarted = true
  window.addEventListener('online', () => emit(CONNECTION.ONLINE))
  window.addEventListener('offline', () => emit(CONNECTION.OFFLINE))
  if (navigator.onLine === false) emit(CONNECTION.OFFLINE)
}

export function useConnectionStatus() {
  return useSyncExternalStore(subscribeConnection, getConnectionStatus, () => CONNECTION.ONLINE)
}
