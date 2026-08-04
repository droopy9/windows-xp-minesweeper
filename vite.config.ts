import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const BACKEND = process.env.VITE_BACKEND ?? 'http://localhost:8787'

export default defineConfig({
  plugins: [react()],
  server: {
    // The desktop's back end: the pump.fun proxy and the chat socket.
    proxy: {
      '/api': { target: BACKEND, changeOrigin: true },
      '/ws': { target: BACKEND.replace(/^http/, 'ws'), ws: true },
    },
  },
  build: {
    target: 'es2022',
    assetsInlineLimit: 8192,
  },
})
