import './base.css'
import './pages.css'
import './files.css'
import './settings.css'
import './web.css'
import './store.css'
import './monitor.css'
import '../../src/traffic.css'
import '../../src/living.css'
import '../../src/volcano.css'
import '../../src/harbour.css'
import '../../src/station.css'
import '../../src/board.css'
import '../../src/scenery.css'
import '../../src/baku.css'
import '../../src/munich.css'
import '../../src/wiesn.css'
import './home.css'
import { createRoot } from 'react-dom/client'
import { backend } from '../../src/backend'
import { watchBackups } from '../../src/backup'
import { useCovered } from '../../src/living'
import { useMonitor } from '../../src/monitor'
import { restInBackground } from '../../src/rest'
import { isActive, loadDevices, openDevice, refresh, useApp } from '../../src/store'
import { Safe } from '../../src/ui/Safe'
import { useVpn } from '../../src/vpn'
import { loadWallpaper, useWallpaper } from '../../src/wallpaper'
import { App } from './App'
import { comesBack } from './Look'
import { open, watchBackGesture } from './nav'
import { awake, keepClearOfBars } from './phone'
import { watchLook } from './theme'
import { startUpdates, useUpdates } from './versions'
import { wallMoves } from './Wall'

keepClearOfBars()
watchLook()
useCovered.setState({ rests: !wallMoves() })
// A phone has less to give than a computer, and a small Pi too. The user can choose any other time.
if (!localStorage.getItem('monitor-every')) useMonitor.setState({ every: 5 })
useWallpaper.setState({ id: 'volcano' }) // until somebody chooses another one
createRoot(document.getElementById('root')!).render(<Safe><App /></Safe>)

// The screen shows what it knew at once, and the device is asked again only after a while.
document.addEventListener('visibilitychange', () => {
  const { live, takenAt } = useApp.getState()
  if (!document.hidden && live && Date.now() - takenAt > 30_000) void refresh()
})

restInBackground()
watchBackups()
// Android stops an app soon after the screen goes dark. A transfer would stop with it, and the device would take a VPN back, since nobody says that it still answers.
const working = () => useApp.getState().uploads.some(isActive) || useVpn.getState().busy !== null || useUpdates.getState().step === 'loading'
let lit = false
const light = () => { if (working() !== lit) awake((lit = !lit)) }
useApp.subscribe(light)
useVpn.subscribe(light)
useUpdates.subscribe(light)
void startUpdates()
void loadWallpaper()
void watchBackGesture()
void loadDevices().then(async () => {
  const [id, name] = [comesBack(), import.meta.env.VITE_DEMO ? await backend.autoOpen() : null]
  const device = useApp.getState().devices?.find((d) => (id ? d.id === id : d.name === name))
  if (!device) return
  const opened = openDevice(device)
  if (id) open({ is: 'look' })
  await opened
})
