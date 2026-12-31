import { useEffect, useState } from 'react'
import { say } from '../language'
import { askToEmpty } from '../actions'
import { isBuiltIn, titleOfApp } from '../apps'
import { useTucked } from '../dock'
import { TRASH } from '../files'
import { useTrash } from '../folders'
import { age } from '../format'
import { openMonitor, useMonitor } from '../monitor'
import { frontWindow, openApp, refresh, showMenu, useApp } from '../store'
import { AppWindow } from './AppWindow'
import { Carry } from './Carry'
import { ClockMenu } from './Clock'
import { Away, DeviceMenu } from './DeviceMenu'
import { DesktopItems } from './DesktopItems'
import { Disks } from './disks/Disks'
import { DockApps } from './DockApps'
import { Editor } from './Editor'
import { explain } from './errors'
import { Files } from './Files'
import { Icon, TrashIcon } from './icons'
import { Launcher } from './Launcher'
import { Monitor } from './Monitor'
import { Toast, Uploads } from './Notices'
import { Services } from './Services'
import { Safe } from './Safe'
import { Settings } from './settings/Settings'
import { Store } from './Store'
import { Terminal } from './Terminal'
import { UserMenu } from './UserMenu'
import { VpnMenu } from './VpnMenu'
import { Waiting } from './Waiting'
import { WifiMenu } from './WifiMenu'
import { HalfOffer, Window } from './Window'
import { shortcut } from '../system'

export function useNow(every: number) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), every)
    return () => clearInterval(timer)
  }, [every])
  return now
}

export function Desktop() {
  const windows = useApp((s) => s.windows)
  const front = frontWindow(windows)
  // A fixed order in the page, so raising a window never restarts what is inside it.
  const leaving = useApp((s) => s.leaving)
  const stable = [...windows, ...leaving].sort((a, b) => a.id - b.id)
  return (
    <div className="desktop">
      <MenuBar title={front ? titleOfApp(front.app) : say('desktop.desktop')} />
      <DesktopItems />
      <HalfOffer order={windows.length} />
      {stable.map((w) => (
        <Window key={w.id} win={w} order={windows.indexOf(w)} active={w.id === front?.id} gone={leaving.includes(w)}>
          <Safe name={titleOfApp(w.app)}>
            {w.app === 'files' && <Files win={w} active={w.id === front?.id} />}
            {w.app === 'editor' && <Editor win={w} active={w.id === front?.id} />}
            {w.app === 'monitor' && <Monitor active={w.id === front?.id} />}
            {w.app === 'settings' && <Settings />}
            {w.app === 'services' && <Services />}
            {w.app === 'store' && <Store />}
            {w.app === 'disks' && <Disks />}
            {!isBuiltIn(w.app) && <AppWindow win={w} active={w.id === front?.id} />}
            {w.app === 'terminal' && <Terminal win={w} active={w.id === front?.id} />}
          </Safe>
        </Window>
      ))}
      <Uploads />
      <div className="stack"><Banner /><Toast /></div>
      <Launcher />
      <Dock />
      <Carry />
      <Away />
    </div>
  )
}

function MenuBar({ title }: { title: string }) {
  const { info, live, takenAt, reading } = useApp()
  const now = useNow(1000)
  // While the System Monitor runs, its reading is the newer one.
  const newer = useMonitor((s) => (s.live ? s.now?.samples.at(-1)?.temperature : null))
  if (!info) return null
  const heat = newer ?? info.temperature
  // The device's clock, moved on by the time since we read it.
  const clock = info.clock.now + (now - takenAt)
  const state = reading ? say('desktop.reading') : live ? say('desktop.read', { now: age(now - takenAt) }) : say('desktop.savedCopy', { now: age(now - takenAt) })
  return (
    <header className="menubar" data-tauri-drag-region>
      <DeviceMenu />
      <b data-tauri-drag-region>{info.host}</b>
      <span data-tauri-drag-region>{title}</span>
      <i data-tauri-drag-region />
      <Waiting />
      <button className={live ? '' : 'old'} onClick={() => void refresh()} disabled={reading} title={say('desktop.readAllValuesAgain', { shortcut: shortcut('R') })}>
        {state} <Icon name="refresh" size={13} />
      </button>
      {heat !== null && <button title={say('desktop.openSystemMonitor')} onClick={() => openMonitor('cpu')}>{Math.round(heat)} °C</button>}
      <VpnMenu />
      <WifiMenu />
      <UserMenu />
      <ClockMenu at={clock} clock={info.clock} />
    </header>
  )
}

function Banner() {
  const { error, device, reading, hostKey, login } = useApp()
  if (!error || !device || reading || hostKey || login) return null
  const { title, advice } = explain(error, device)
  return (
    <div className="banner" role="alert">
      <Icon name="warning" />
      <div><strong>{title}</strong><p>{say('desktop.areLookingLastValues', { advice })}</p></div>
      <button onClick={() => void refresh()}>{say('desktop.tryAgain')}</button>
    </div>
  )
}

function Dock() {
  const windows = useApp((s) => s.windows)
  const as = useApp((s) => s.as)
  const inTrash = useTrash(as)?.length ?? 0
  const { ref, tucked } = useTucked()
  const openTrash = () => openApp('files', false, TRASH)
  return (
    <nav ref={ref} className={tucked ? 'dock tucked' : 'dock'} aria-label={say('desktop.apps')}>
      <DockApps />
      <hr />
      <button aria-label={inTrash ? say('desktop.trashItems', { n: inTrash }) : say('desktop.trashEmpty')} data-trash onClick={openTrash}
        onContextMenu={(e) => showMenu(e, [{ label: say('desktop.open'), run: openTrash }, null, { label: say('desktop.emptyTrash'), disabled: !inTrash, run: () => askToEmpty(null, inTrash, as) }])}>
        <span className="tip">{say('desktop.trash')}</span>
        <TrashIcon full={inTrash > 0} />
        <span className={windows.some((w) => w.path === TRASH) ? 'dot on' : 'dot'} />
      </button>
    </nav>
  )
}
