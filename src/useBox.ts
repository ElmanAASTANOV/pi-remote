/** Puts the frame of an app from the Store into a place on the screen, for a window of the desktop and a page of the phone. */
import { useEffect, useRef, useState } from 'react'
import { appOf } from './apps'
import { backend, toSshError } from './backend'
import { Box, type Room } from './box'
import { readFolder } from './folders'
import { useApp } from './store'

interface Wish {
  id: string
  as: string | null
  sum: string
  phone: boolean
  /** The file it opens with. */
  opened?: string | null
  /** It loads once somebody sees it. */
  seen: boolean
  /** It lies in front of all others. */
  active: boolean
  /** Closed, and only here until it is saved. */
  leaves: boolean
  /** CSS variables that the page inside takes over. */
  vars: Record<string, string>
  room: (frame: HTMLIFrameElement) => Room
}

export function useBox({ id, as, sum, phone, opened, seen, active, leaves, vars, room }: Wish) {
  const place = useRef<HTMLDivElement>(null)
  const box = useRef<Box | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [turn, setTurn] = useState(0)
  const live = useApp((s) => s.live)
  const files = useApp((s) => s.filesVersion)
  // Once it is there it stays, also while the device is away.
  const wanted = (live && seen) || box.current !== null

  useEffect(() => {
    const { device, info, as: now, home } = useApp.getState()
    const app = appOf(id)
    if (!wanted || !device || !info || !app) return
    let over = false
    setProblem(null)
    const start = async () => {
      const [address, at] = await Promise.all([
        backend.appWindow(device.id, app.id, sum),
        as === now && home ? home : as === null && info.home ? info.home : readFolder(as, '').then((f) => f.path),
      ])
      if (over) return
      const frame = document.createElement('iframe')
      frame.ariaLabel = app.name // a title would show as a label over the window
      box.current = new Box(frame, { app, device: device.id, as, user: as ?? info.user, home: at, phone, vars, room: room(frame), opened: opened ?? null })
      frame.onload = () => frame.classList.add('ready')
      frame.src = address
      place.current!.replaceChildren(frame)
    }
    start().catch((e) => { if (!over) setProblem(toSshError(e).message) })
    return () => {
      over = true
      box.current?.end()
      box.current = null
      place.current?.replaceChildren()
    }
  }, [turn, wanted])

  useEffect(() => box.current?.wear(vars), [JSON.stringify(vars)])
  useEffect(() => box.current?.front(files), [files])
  useEffect(() => { if (active) box.current?.front() }, [active])
  useEffect(() => box.current?.leave(leaves), [leaves])
  useEffect(() => {
    const look = () => box.current?.seen(seen && !document.hidden && !leaves)
    look()
    document.addEventListener('visibilitychange', look)
    return () => document.removeEventListener('visibilitychange', look)
  }, [seen, leaves])
  return { place, box, problem, again: () => setTurn(turn + 1) }
}
