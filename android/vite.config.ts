import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
// @ts-expect-error it has no types
import { demoStore } from '../scripts/demo-store.mjs'

const DESKTOP = resolve(import.meta.dirname, '../src')

/** What the desktop app knows about a Mac, Linux or Windows, this one knows about a phone. Its other files stay as they are. */
const phone = (): Plugin => ({
  name: 'phone',
  enforce: 'pre',
  async resolveId(what, from, options) {
    if (!what.endsWith('/system')) return null
    const found = await this.resolve(what, from, { ...options, skipSelf: true })
    return found?.id === resolve(DESKTOP, 'system.ts') ? resolve(import.meta.dirname, 'page/system.ts') : found
  },
})

export default defineConfig({
  root: 'page',
  plugins: [phone(), react(), ...(process.env.VITE_DEMO ? [demoStore()] : [])],
  clearScreen: false,
  // Files of the desktop app must not bring a second React along.
  resolve: { dedupe: ['react', 'react-dom', 'zustand', 'uqr', '@tauri-apps/api', '@xterm/xterm', '@xterm/addon-fit'] },
  server: { port: 1430, strictPort: true, host: '127.0.0.1', fs: { allow: [resolve(import.meta.dirname, '..')] } },
  build: { target: 'chrome111', outDir: '../dist', emptyOutDir: true },
})
