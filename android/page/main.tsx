import './base.css'
import './pages.css'
import './settings.css'
import './web.css'
import { createRoot } from 'react-dom/client'
import { backend } from '../../src/backend'
import { watchBackups } from '../../src/backup'
import { restInBackground } from '../../src/rest'
import { isActive, loadDevices, openDevice, refresh, useApp } from '../../src/store'
import { Safe } from '../../src/ui/Safe'
import { loadWallpaper } from '../../src/wallpaper'
import { App } from './App'
import { watchBackGesture } from './nav'
import { awake, keepClearOfBars } from './phone'

keepClearOfBars()
createRoot(document.getElementById('root')!).render(<Safe><App /></Safe>)

// The screen shows what it knew at once, and the device is asked again only after a while.
document.addEventListener('visibilitychange', () => {
  const { live, takenAt } = useApp.getState()
  if (!document.hidden && live && Date.now() - takenAt > 30_000) void refresh()
})

restInBackground()
watchBackups()
// Android stops an app soon after the screen goes dark, and a transfer with it.
useApp.subscribe((now, before) => { if (now.uploads.some(isActive) !== before.uploads.some(isActive)) awake(now.uploads.some(isActive)) })
void loadWallpaper()
void watchBackGesture()
void loadDevices().then(async () => {
  if (!import.meta.env.VITE_DEMO) return
  const name = await backend.autoOpen()
  const device = useApp.getState().devices?.find((d) => d.name === name)
  if (device) await openDevice(device)
})
