import '@xterm/xterm/css/xterm.css'
import './styles.css'
import './files.css'
import './settings.css'
import './services.css'
import './manager.css'
import './clock.css'
import './bluetooth.css'
import './vpn.css'
import './firewall.css'
import './ssh.css'
import './hardware.css'
import './disks.css'
import './https.css'
import './flue.css'
import './names.css'
import './speed.css'
import './update.css'
import './backup.css'
import './living.css'
import './volcano.css'
import './harbour.css'
import './station.css'
import './board.css'
import './tasks.css'
import './launcher.css'
import { createRoot } from 'react-dom/client'
import { backend } from './backend'
import { watchBackups } from './backup'
import { watchDragOut } from './carry'
import { watchDrags } from './drag'
import { APPS } from './ui/icons'
import { Safe } from './ui/Safe'
import { restInBackground } from './rest'
import { frontWindow, lastSession, loadDevices, openApp, openDevice, quit, refresh, requestClose, savers, switchUser, useApp } from './store'
import { watchShortcuts } from './shortcuts'
import { closeTab, newTab } from './tabs'
import { loadTextSize } from './textSize'
import { lookByHand, startUpdates } from './update'
import { App } from './ui/App'
import { loadWallpaper } from './wallpaper'

loadTextSize()
backend.onMacButtons((shown) => document.documentElement.classList.toggle('mac-buttons', shown))
createRoot(document.getElementById('root')!).render(<Safe><App /></Safe>)

function onMenu(item: string) {
  const { windows, info } = useApp.getState()
  const front = frontWindow(windows)
  if (useApp.getState().question) return // answer that first
  if (item === 'quit') quit()
  if (item === 'update') void lookByHand()
  if (item === 'close' && front) front.app === 'terminal' ? closeTab(front.id) : requestClose(front.id)
  if (item === 'save' && front) void savers.get(front.id)?.()
  if (item === 'refresh') void refresh()
  if (item === 'terminal' && info) openApp('terminal', true)
  if (item === 'tab' && info) newTab()
}
backend.onMenu(onMenu)
watchShortcuts(onMenu)

// Come back to fresh values, without asking the device anything while the app is in the background.
window.addEventListener('focus', () => {
  const { live, takenAt } = useApp.getState()
  if (live && Date.now() - takenAt > 30_000) void refresh()
})

// The browser's own right-click menu offers Reload and the like. Keep it only where it helps: in text boxes.
window.addEventListener('contextmenu', (e) => {
  if (!(e.target as Element).closest('input, textarea')) e.preventDefault()
})

watchDrags()
watchDragOut()
watchBackups()
restInBackground()
void loadWallpaper()
void startUpdates()

const before = lastSession()
void backend.started().then(loadDevices).then(async () => {
  const again = before && useApp.getState().devices?.find((d) => d.id === before.device)
  if (again) {
    useApp.setState({ settingsPage: before.settingsPage })
    await openDevice(again, before.windows.filter((w) => w.app in APPS)) // an older version may have had another app
    return void switchUser(before.as)
  }
  const name = await backend.autoOpen()
  const device = useApp.getState().devices?.find((d) => d.name === name)
  if (!device) return
  await openDevice(device)
  if (!useApp.getState().live) return
  openApp('terminal')
  openApp('files')
})
