import { useEffect, useState } from 'react'
import { askToEmpty } from '../actions'
import { useTucked } from '../dock'
import { TRASH } from '../files'
import { useTrash } from '../folders'
import { age } from '../format'
import { openMonitor, useMonitor } from '../monitor'
import { frontWindow, openApp, openFromDock, ownWindows, refresh, showMenu, useApp, type AppName } from '../store'
import { newTab } from '../tabs'
import { Carry } from './Carry'
import { ClockMenu } from './Clock'
import { Away, DeviceMenu } from './DeviceMenu'
import { DesktopItems } from './DesktopItems'
import { Editor } from './Editor'
import { explain } from './errors'
import { Files } from './Files'
import { APPS, AppIcon, Icon, TrashIcon } from './icons'
import { Monitor } from './Monitor'
import { Toast, Uploads } from './Notices'
import { Services } from './Services'
import { Safe } from './Safe'
import { Settings } from './settings/Settings'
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
  const stable = [...windows].sort((a, b) => a.id - b.id)
  return (
    <div className="desktop">
      <MenuBar title={front ? APPS[front.app].title : 'Desktop'} />
      <DesktopItems />
      <HalfOffer order={windows.length} />
      {stable.map((w) => (
        <Window key={w.id} win={w} order={windows.indexOf(w)} active={w.id === front?.id}>
          <Safe name={APPS[w.app].title}>
            {w.app === 'files' && <Files win={w} active={w.id === front?.id} />}
            {w.app === 'editor' && <Editor win={w} active={w.id === front?.id} />}
            {w.app === 'monitor' && <Monitor win={w} active={w.id === front?.id} />}
            {w.app === 'settings' && <Settings />}
            {w.app === 'services' && <Services win={w} />}
            {w.app === 'terminal' && <Terminal win={w} active={w.id === front?.id} />}
          </Safe>
        </Window>
      ))}
      <Uploads />
      <div className="stack"><Banner /><Toast /></div>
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
  const state = reading ? 'Reading…' : live ? `Read ${age(now - takenAt)}` : `Saved copy, ${age(now - takenAt)}`
  return (
    <header className="menubar" data-tauri-drag-region>
      <DeviceMenu />
      <b data-tauri-drag-region>{info.host}</b>
      <span data-tauri-drag-region>{title}</span>
      <i data-tauri-drag-region />
      <Waiting />
      <button className={live ? '' : 'old'} onClick={() => void refresh()} disabled={reading} title={`Read all values again (${shortcut('R')})`}>
        {state} <Icon name="refresh" size={13} />
      </button>
      {heat !== null && <button title="Open the System Monitor" onClick={() => openMonitor('cpu')}>{Math.round(heat)} °C</button>}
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
      <div><strong>{title}</strong><p>{advice} You are looking at the last values read.</p></div>
      <button onClick={() => void refresh()}>Try again</button>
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
    <nav ref={ref} className={tucked ? 'dock tucked' : 'dock'} aria-label="Apps">
      {(Object.keys(APPS) as AppName[]).map((app) => {
        const open = ownWindows(windows, app)
        if (app === 'editor' && !open.length) return null // opened from Files, so only shown while in use
        return (
          <button key={app} aria-label={APPS[app].title}
            onClick={() => openFromDock(app)}
            onContextMenu={app === 'files' || app === 'terminal' ? (e) => showMenu(e, [{ label: 'New window', run: () => openApp(app, true) }, ...(app === 'terminal' ? [{ label: 'New tab', run: newTab }] : [])]) : undefined}>
            <span className="tip">{APPS[app].title}</span>
            <AppIcon app={app} />
            <span className={open.length ? 'dot on' : 'dot'} />
          </button>
        )
      })}
      <hr />
      <button aria-label={inTrash ? `Trash, ${inTrash} ${inTrash === 1 ? 'item' : 'items'}` : 'Trash, empty'} data-trash onClick={openTrash}
        onContextMenu={(e) => showMenu(e, [{ label: 'Open', run: openTrash }, null, { label: 'Empty Trash…', disabled: !inTrash, run: () => askToEmpty(null, inTrash, as) }])}>
        <span className="tip">Trash</span>
        <TrashIcon full={inTrash > 0} />
        <span className={windows.some((w) => w.path === TRASH) ? 'dot on' : 'dot'} />
      </button>
    </nav>
  )
}
