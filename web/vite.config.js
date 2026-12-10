import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig(({ mode }) => {
  // الهدف من البيئة: 3000 افتراضياً للرئيسي، و3001 في نسخة المراجعة
  // حتى لا تصل أي طلبات نسبية إلى الخادم الخطأ عند فصل الواجهة عن API.
  const env = loadEnv(mode, process.cwd(), '')
  const apiTarget = (env.VITE_API_URL || 'http://localhost:3000/api').replace(/\/api\/?$/, '')

  return {
    plugins: [react(), tailwindcss()],
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            recharts: ['recharts'],
            leaflet: ['leaflet'],
          },
        },
      },
    },
    server: {
      port: 5173,
      host: true,
      allowedHosts: ['.trycloudflare.com', '.ngrok-free.app', '.ngrok-free.dev', '.ngrok.io', 'desktop-em2scqa.tail71fda9.ts.net'],
      proxy: {
        '/api': { target: apiTarget, changeOrigin: true },
        '/map-tiles': { target: apiTarget, changeOrigin: true },
        '/socket.io': { target: apiTarget, changeOrigin: true, ws: true },
      },
    },
  }
})
