import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    // Read-only components shared with the desktop web app (doc/mobile-app/plan.md §3).
    alias: { '@shared': fileURLToPath(new URL('../frontend/src', import.meta.url)) },
  },
  server: {
    fs: { allow: ['..'] },
  },
})
