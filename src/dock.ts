/** When the Dock is on screen. A Dock that hides comes back when the pointer goes to the bottom edge. */
import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { useApp } from './store'

export type DockMode = 'always' | 'full' | 'auto'
export const DOCK_MODES: { id: DockMode; name: string; about: string }[] = [
  { id: 'always', name: 'Always show', about: 'It stays on top of your windows' },
  { id: 'full', name: 'Hide in full screen', about: 'It makes room while a window fills the screen or half of it' },
  { id: 'auto', name: 'Hide when not in use', about: 'It leaves one second after the pointer does' },
]

const KEY = 'dock'
const saved = localStorage.getItem(KEY)
export const useDockMode = create<{ mode: DockMode }>(() => ({ mode: DOCK_MODES.find((m) => m.id === saved)?.id ?? 'full' }))

export function chooseDock(mode: DockMode) {
  localStorage.setItem(KEY, mode)
  useDockMode.setState({ mode })
}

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
    const inUse = () => over || byKeys || waits() || !!useApp.getState().menu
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
