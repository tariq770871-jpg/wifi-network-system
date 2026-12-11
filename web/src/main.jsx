import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import App from './App.jsx'
import { initVitals } from './lib/vitals'
import { staleTimeForQuery } from './lib/queryTimes'
import './index.css'

// PERFORMANCE: قياس مؤشرات الويب الحيوية (LCP/CLS/INP/FCP/TTFB)
initVitals()

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      refetchIntervalInBackground: false,
      retry: 1,
      // عمر البيانات حسب نوع الاستعلام (ثابتة 5د / لوحات 15ث / حية 5ث / الباقي 30ث)
      staleTime: staleTimeForQuery,
    },
  },
})

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </React.StrictMode>,
)

// PWA/Web Push: تسجيل Service Worker دائماً (بما في ذلك الخادم المُعروض عبر الروابط العامة)
// حتى تصل الإشعارات والتنبيهات عند إغلاق التاب أو سكون الجهاز.
if ('serviceWorker' in navigator && import.meta.env.VITE_PWA !== 'false') {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((registration) => {
        console.log('[PWA] Service Worker registered:', registration.scope)
      })
      .catch((error) => {
        console.warn('[PWA] Service Worker registration failed:', error)
      })
  })
}
