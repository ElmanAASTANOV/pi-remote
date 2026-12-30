import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
// @ts-expect-error it has no types
import { demoStore } from './scripts/demo-store.mjs'

export default defineConfig({
  plugins: [react(), ...(process.env.VITE_DEMO ? [demoStore()] : [])],
  clearScreen: false,
  server: { port: 1420, strictPort: true, host: '127.0.0.1', watch: { ignored: ['**/src-tauri/**', '**/test/**'] } },
  build: { target: 'safari16' },
})
