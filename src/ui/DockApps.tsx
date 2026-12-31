/** The apps in the Dock: opening them, and choosing which of them stay. */
import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { say } from '../language'
import { canStay, keepInDock, useCarried, useKept } from '../dock'
import { closeLauncher, useLauncher } from '../launcher'
import { calm, glide, lift } from '../lift'
import { closeWindow, openApp, openFromDock, ownWindows, requestClose, showMenu, useApp, type AppName, type MenuItem } from '../store'
import { appOf, isThere, titleOfApp, useApps, useThere } from '../apps'
import { showInStore, getApp, launchApp, stopApp, updateOf, useUpdates } from '../shop'
import { newTab } from '../tabs'
import { AppIcon, AppsIcon } from './icons'

const dock = () => document.querySelector<HTMLElement>('.dock')

/** `leave` runs before anything that shows or closes a window. */
export function menuOf(app: AppName, leave = () => {}): MenuItem[] {
  const open = ownWindows(useApp.getState().windows, app)
  const kept = useKept.getState().apps
  const coming = useThere.getState().coming[app]
  const newer = updateOf(app)
  if (!isThere(app)) return coming?.state === 'failed' ? [{ label: say('dockApps.tryAgain'), run: () => void getApp(app) }, { label: say('dockApps.forgetIt'), run: () => stopApp(app) }] : [{ label: say('dockApps.stop'), run: () => stopApp(app) }]
  return [
    { label: open.length ? say('dockApps.show') : say('dockApps.open'), run: () => { leave(); openFromDock(app) } },
    ...(app === 'files' || app === 'terminal' ? [{ label: say('dockApps.newWindow'), run: () => { leave(); openApp(app, true) } }] : []),
    ...(app === 'terminal' ? [{ label: say('dockApps.newTab'), run: () => { leave(); newTab() } }] : []),
    ...(canStay(app) ? [null, { label: kept.includes(app) ? say('dockApps.removeFromDock') : say('dockApps.keepDock'), run: () => glide(dock(), 'app', () => keepInDock(app, kept.includes(app) ? null : kept.length)) }] : []),
    ...(open.length ? [null, { label: open.length > 1 ? say('dockApps.closeAllWindows', { n: open.length }) : say('dockApps.close'), run: () => { leave(); closeAll(app) } }] : []),
    ...(appOf(app) ? [null, { label: newer && !coming ? say('dockApps.updateStore', { version: newer.version }) : say('dockApps.showStore'), run: () => { leave(); showInStore(app) } }] : []),
  ]
}

/** One with unsaved text asks first, after all others are gone. */
function closeAll(app: AppName) {
  const open = ownWindows(useApp.getState().windows, app)
  open.filter((w) => !w.unsaved).forEach((w) => closeWindow(w.id))
  const unsaved = open.find((w) => w.unsaved)
  if (unsaved) requestClose(unsaved.id)
}

/** Carries an app into the Dock, to another place in it, or out of it. */
export function carryApp(e: PointerEvent<HTMLElement>, app: AppName) {
  if (!canStay(app)) return
  const icon = e.currentTarget.querySelector('.app-icon')!.getBoundingClientRect()
  const from = { x: e.clientX, y: e.clientY }
  // Only pulled out of the Dock itself does it leave the Dock.
  const leaves = !!e.currentTarget.closest('.dock') && useKept.getState().apps.includes(app)
  const ghost = () => document.querySelector<HTMLElement>('.dock-ghost')

  lift(e, (m) => {
    const box = dock()!.getBoundingClientRect()
    const inside = m.clientY > box.top - 34 && m.clientX > box.left - 60 && m.clientX < box.right + 60
    // offsetLeft does not see icons that still slide.
    const others = [...dock()!.querySelectorAll<HTMLElement>('[data-kept]')].filter((b) => b.dataset.app !== app)
    const at = inside ? others.filter((b) => box.left + b.offsetLeft + b.offsetWidth / 2 < m.clientX).length : null
    const now = useCarried.getState()
    if (now.app !== app || now.at !== at) glide(dock(), 'app', () => useCarried.setState({ app, at, out: at === null && leaves, landed: null }))
    const el = ghost()
    if (el) el.style.transform = `translate(${icon.x + icon.width / 2 + m.clientX - from.x}px, ${icon.y + icon.height / 2 + m.clientY - from.y}px)`
  }, (dropped) => {
    const { at } = useCarried.getState()
    const land = () => glide(dock(), 'app', () => {
      if (dropped && (at !== null || leaves)) keepInDock(app, at)
      useCarried.setState({ app: null, at: null, out: false, landed: dropped && at !== null ? app : null })
    })
    if (dropped && at !== null) closeLauncher()
    const el = ghost()
    const gap = dock()?.querySelector('.dock-gap')?.getBoundingClientRect()
    if (!el || calm()) return land()
    const end = dropped && gap ? { transform: `translate(${gap.x + gap.width / 2}px, ${gap.y + gap.height / 2}px)` } : { transform: `${el.style.transform} scale(.3)`, opacity: 0 }
    void el.animate([{ transform: el.style.transform }, end], { duration: 170, easing: 'cubic-bezier(.2, .9, .3, 1)', fill: 'forwards' }).finished.then(land, land)
  })
}

const GONE = { width: '0px', marginLeft: '-8px', opacity: 0, transform: 'translateY(16px) scale(.2)' }
const THERE = { width: '52px', marginLeft: '0px', opacity: 1, transform: 'none' }

/** Lets apps grow into the Dock, and shrink out of it, while the others make room. Gives back those on their way out. */
function useComing(shown: AppName[], carried: AppName | null, landed: AppName | null) {
  const box = useRef<HTMLElement>(null)
  const seen = useRef<AppName[] | null>(null)
  const [before, setBefore] = useState(shown)
  const [leaving, setLeaving] = useState<{ app: AppName; at: number }[]>([])
  if (before.join() !== shown.join()) {
    setBefore(shown)
    // The one in the hand left already.
    const gone = calm() ? [] : before.flatMap((app, at) => (shown.includes(app) || app === carried ? [] : [{ app, at }]))
    setLeaving([...leaving.filter((l) => !shown.includes(l.app) && l.app !== carried), ...gone])
  }
  useLayoutEffect(() => {
    const find = (app: AppName) => box.current!.parentElement!.querySelector<HTMLElement>(`[data-app=${app}]`)
    const old = seen.current
    seen.current = shown
    if (!old || calm()) return
    for (const app of shown) if (!old.includes(app) && app !== landed) {
      const el = find(app)
      el?.getAnimations().forEach((a) => a.cancel())
      el?.animate([GONE, { ...THERE, transform: 'translateY(-5px) scale(1.1)', offset: 0.68 }, THERE], { duration: 420, easing: 'cubic-bezier(.3, .8, .4, 1)' })
    }
    for (const app of old) if (!shown.includes(app) && app !== carried) {
      const el = find(app)
      const done = () => setLeaving((all) => all.filter((l) => l.app !== app))
      // If it comes back meanwhile, the first list has it, and it is not among the leaving any more.
      if (el) el.animate([THERE, GONE], { duration: 280, easing: 'cubic-bezier(.5, 0, .7, .4)', fill: 'forwards' }).finished.then(done, () => {})
      else done()
    }
  }, [shown.join()])
  return { leaving, box }
}

export function DockApps() {
  const windows = useApp((s) => s.windows)
  const apps = useApps()
  const updates = useUpdates().length
  // One that is not on this device waits for one that has it.
  const kept = useKept((s) => s.apps).filter((app) => apps.includes(app) && canStay(app))
  const all = useLauncher((s) => s.open)
  const { app: carried, at, out, landed } = useCarried()
  // What is open is there as well, after those that stay.
  const guests = apps.filter((app) => !kept.includes(app) && ownWindows(windows, app).length > 0)
  const sign = (app: AppName) => (
    <button key={app} data-app={app} data-kept={kept.includes(app) || undefined} aria-label={titleOfApp(app)} onClick={() => launchApp(app)} onContextMenu={(e) => showMenu(e, menuOf(app))} onPointerDown={(e) => carryApp(e, app)}>
      <span className="tip">{titleOfApp(app)}</span>
      <AppIcon app={app} />
      {app === 'store' && updates > 0 && <b className="st-count">{updates}</b>}
      <span className={ownWindows(windows, app).length ? 'dot on' : 'dot'} />
    </button>
  )
  const shown = [...kept, ...guests].filter((app) => app !== carried)
  const { leaving, box } = useComing(shown, carried, landed)
  const row = shown.map(sign)
  if (carried && at !== null) row.splice(at, 0, <i key="gap" className="dock-gap" />)
  leaving.forEach((l) => row.splice(l.at, 0, sign(l.app)))
  return (
    <>
      <button data-launcher data-app="all" aria-label={say('dockApps.apps')} aria-expanded={all} onClick={() => useLauncher.setState({ open: !all })}>
        {!all && <span className="tip">{say('dockApps.apps')}</span>}
        <AppsIcon />
        <span className="dot" />
      </button>
      {row}
      <i ref={box} hidden />
      {carried && createPortal(<span className={out ? 'dock-ghost out' : 'dock-ghost'}>{(out || !kept.includes(carried)) && <span className="tip">{out ? say('dockApps.removeFromDock') : at !== null ? say('dockApps.keepDock') : say('dockApps.dragIntoDock')}</span>}<AppIcon app={carried} /></span>, document.body)}
    </>
  )
}
