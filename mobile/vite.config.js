import { readFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))
// build-apk.ps1 sets BCI_BUILD_TIME and prints it, so the APK and its settings page agree.
const buildTime = process.env.BCI_BUILD_TIME || new Date().toISOString()

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  define: {
    'import.meta.env.VITE_APP_VERSION': JSON.stringify(version),
    'import.meta.env.VITE_BUILD_TIME': JSON.stringify(buildTime),
  },
  resolve: {
    // Read-only components shared with the desktop web app (doc/mobile-app/plan.md §3).
    alias: { '@shared': fileURLToPath(new URL('../frontend/src', import.meta.url)) },
    // Packages imported by shared files resolve from mobile/node_modules, never from
    // frontend/node_modules: one React instance, and builds that don't need the frontend installed.
    dedupe: ['react', 'react-dom', 'marked', 'dompurify'],
  },
  server: {
    fs: { allow: ['..'] },
  },
})
