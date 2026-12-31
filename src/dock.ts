/** When the Dock is on screen. A Dock that hides comes back when the pointer goes to the bottom edge. */
import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { say } from './language'
import { useLauncher } from './launcher'
import { useApp, type AppName } from './store'

export type DockMode = 'always' | 'full' | 'auto'
export const DOCK_MODES: { id: DockMode; name: string; about: string }[] = [
  { id: 'always', name: say('dock.alwaysShow'), about: say('dock.staysTopWindows') },
  { id: 'full', name: say('dock.hideFullScreen'), about: say('dock.makesRoomWhileWindow') },
  { id: 'auto', name: say('dock.hideWhenNotUse'), about: say('dock.leavesOneSecondAfter') },
]

const KEY = 'dock'
const saved = localStorage.getItem(KEY)
export const useDockMode = create<{ mode: DockMode }>(() => ({ mode: DOCK_MODES.find((m) => m.id === saved)?.id ?? 'full' }))

export function chooseDock(mode: DockMode) {
  localStorage.setItem(KEY, mode)
  useDockMode.setState({ mode })
}

// ---- which apps stay in it, and in which order. Apps is always at the left, as the way to all others, and the Trash at the right.

const KEPT = 'dockOrder'
/** The Text Editor needs a file to open, so it is only there while it is open. */
export const canStay = (app: AppName) => app !== 'editor'

function loadKept(): AppName[] {
  try {
    const all = JSON.parse(localStorage.getItem(KEPT) ?? 'null')
    if (Array.isArray(all)) return withNew(all)
  } catch { /* the usual ones, then */ }
  return withNew(['files', 'monitor', 'settings', 'services', 'terminal'])
}
/** Apps that came later get their place once, so that whoever takes one out of the Dock is rid of it. The Store came with 0.20, Disks with 0.27. */
const CAME: [app: AppName, key: string][] = [['store', 'dockStore'], ['disks', 'dockDisks']]
function withNew(apps: AppName[]): AppName[] {
  const fresh = CAME.filter(([, key]) => !localStorage.getItem(key))
  if (!fresh.length) return apps
  for (const [, key] of fresh) localStorage.setItem(key, 'yes')
  const all = [...apps, ...fresh.map(([app]) => app).filter((app) => !apps.includes(app))]
  localStorage.setItem(KEPT, JSON.stringify(all))
  return all
}
export const useKept = create<{ apps: AppName[] }>(() => ({ apps: loadKept() }))

/** `at` is its place among the others. Null takes it out of the Dock. */
export function keepInDock(app: AppName, at: number | null) {
  const others = useKept.getState().apps.filter((a) => a !== app)
  const apps = at === null ? others : others.toSpliced(at, 0, app)
  useKept.setState({ apps })
  localStorage.setItem(KEPT, JSON.stringify(apps))
}

/** The app that somebody carries, and its place in the Dock if let go now. */
export const useCarried = create<{ app: AppName | null; at: number | null; /** It leaves the Dock if let go now. */ out: boolean; /** The one that was just put into its place, so it is there already. */ landed: AppName | null }>(() => ({ app: null, at: null, out: false, landed: null }))

/** How close to the bottom edge the pointer has to come, and for how long, so that passing by does not count. */
const EDGE = 8
const DWELL = 120
const LINGER = 1000

/** True while the Dock is off the screen. Give `ref` to the Dock itself. */
export function useTucked() {
  const ref = useRef<HTMLElement>(null)
  const mode = useDockMode((s) => s.mode)
  const filled = useApp((s) => s.windows.some((w) => (w.zoomed || w.half) && !w.minimized))
  const hides = mode === 'auto' || (mode === 'full' && filled)
  const [away, setAway] = useState(false)

  useEffect(() => {
    setAway(false)
    if (!hides) return
    const dock = ref.current!
    let leave: ReturnType<typeof setTimeout> | undefined
    let come: ReturnType<typeof setTimeout> | undefined
    let over = dock.matches(':hover')
    let byKeys = false
    let at = { x: -1, y: -1 }
    // A pointer that rests at the edge sends no moves, even once the Dock has come up around it.
    const waits = () => { const box = dock.getBoundingClientRect(); return at.y >= innerHeight - EDGE && at.x >= box.left && at.x <= box.right }
    const inUse = () => over || byKeys || waits() || !!useApp.getState().menu || useLauncher.getState().open || !!useCarried.getState().app
    const leaveIn = (time: number) => {
      clearTimeout(leave)
      leave = setTimeout(() => (inUse() ? leaveIn(LINGER) : setAway(true)), time)
    }
    const stay = () => { clearTimeout(come); come = undefined; setAway(false); leaveIn(LINGER) }
    const forget = () => { clearTimeout(come); come = undefined }
    const gone = () => { over = false; at = { x: -1, y: -1 }; forget() }
    // A click gives focus too, but only the keyboard should hold the Dock.
    const focus = (e: FocusEvent) => { byKeys = (e.target as Element).matches(':focus-visible'); if (byKeys) stay() }
    const blur = () => { byKeys = false }
    const move = (e: PointerEvent) => {
      const was = over
      at = { x: e.clientX, y: e.clientY }
      over = dock.contains(e.target as Node)
      if (over) return was ? undefined : stay()
      if (was) leaveIn(LINGER)
      // With a button down, somebody drags or resizes a window.
      if (e.buttons || e.clientY < innerHeight - EDGE) return forget()
      come ??= setTimeout(stay, DWELL)
    }
    leaveIn(mode === 'full' ? 150 : LINGER)
    window.addEventListener('pointermove', move, true)
    document.documentElement.addEventListener('pointerleave', gone)
    dock.addEventListener('focusin', focus)
    dock.addEventListener('focusout', blur)
    return () => {
      clearTimeout(leave)
      forget()
      window.removeEventListener('pointermove', move, true)
      document.documentElement.removeEventListener('pointerleave', gone)
      dock.removeEventListener('focusin', focus)
      dock.removeEventListener('focusout', blur)
    }
  }, [hides, mode])

  return { ref, tucked: hides && away }
}
