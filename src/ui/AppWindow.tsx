/** The window of an app from the Store: a frame in the closed box, and box.ts on this side of it. */
import { useEffect, useRef, useState } from 'react'
import { useThere } from '../apps'
import { backend, toSshError } from '../backend'
import { Box } from '../box'
import { readFolder } from '../folders'
import { pickFile } from '../pick'
import { pressFromFrame } from '../shortcuts'
import { changeWindow, closeWindow, openApp, showMenu, tell, useApp, type MenuItem, type Win } from '../store'
import { useTextSize } from '../textSize'
import type { IconName } from './icons'

/** Long enough to save a file on a slow line. */
const SOON = 20_000

/** While something is dragged on the page, a frame below the pointer would take its moves away. */
const holdFrames = (e: PointerEvent) => {
  if (!e.isTrusted) return
  for (const f of document.querySelectorAll<HTMLElement>('.st-frame iframe')) f.style.pointerEvents = e.type === 'pointerdown' ? 'none' : ''
}
for (const type of ['pointerdown', 'pointerup', 'pointercancel'] as const) addEventListener(type, holdFrames, true)

export function AppWindow({ win, active }: { win: Win; active: boolean }) {
  const app = useThere((s) => s.apps.find((a) => a.id === win.app))
  const known = useThere((s) => s.known)
  const leaves = useApp((s) => s.leaving.includes(win))
  /** A newer version comes in once nothing is unsaved. */
  const [sum, setSum] = useState(app?.sum)
  useEffect(() => { if (app?.sum && !win.unsaved) setSum(app.sum) }, [app?.sum, win.unsaved])

  // Closed, but not saved yet. It goes as soon as it can.
  useEffect(() => {
    if (!leaves) return
    if (!win.unsaved) return closeWindow(win.id)
    const late = setTimeout(() => tell({ bad: true, text: `Your last change in ${app?.name ?? win.app} is not saved yet.`, action: { label: 'Show it', run: () => useApp.setState((s) => ({ leaving: s.leaving.filter((w) => w.id !== win.id), windows: [...s.windows, ...s.leaving.filter((w) => w.id === win.id)] })) } }), SOON)
    return () => clearTimeout(late)
  }, [leaves, win.unsaved])

  if (!app || !sum) return known
    ? <div className="st-gone"><p>This device does not have the app any more.</p><button className="pill" onClick={() => openApp('store')}>Open the Store</button></div>
    : <div className="st-gone"><span className="spinner" /></div>
  return <Frame key={sum} win={win} sum={sum} active={active} leaves={leaves} />
}

function Frame({ win, sum, active, leaves }: { win: Win; sum: string; active: boolean; leaves: boolean }) {
  const place = useRef<HTMLDivElement>(null)
  const box = useRef<Box | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [turn, setTurn] = useState(0)
  const live = useApp((s) => s.live)
  const files = useApp((s) => s.filesVersion)
  const scale = useTextSize((s) => s.scale)
  const vars = { '--px': `${scale}px` }

  useEffect(() => {
    const { device, info, as, home } = useApp.getState()
    const app = useThere.getState().apps.find((a) => a.id === win.app)
    if (!device || !info || !app || !live || win.minimized) return
    let over = false
    setProblem(null)
    const start = async () => {
      const [address, at] = await Promise.all([
        backend.appWindow(device.id, app.id, sum),
        win.as === as && home ? home : win.as === null && info.home ? info.home : readFolder(win.as, '').then((f) => f.path),
      ])
      if (over) return
      const frame = document.createElement('iframe')
      frame.title = app.name
      const move = (type: string, x: number, y: number, buttons: number) => {
        const r = frame.getBoundingClientRect()
        frame.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: r.x + x, clientY: r.y + y, buttons }))
      }
      box.current = new Box(frame, {
        app, device: device.id, as: win.as, user: win.as ?? info.user, home: at, phone: false, vars,
        room: {
          menu: (items, { x, y }) => new Promise((done) => {
            const r = frame.getBoundingClientRect()
            const rows: MenuItem[] = items.map((i, n) => i && { label: i.note ? `${i.label} · ${i.note}` : i.label, on: i.on, icon: i.icon as IconName | undefined, disabled: i.disabled, run: () => done(n) })
            showMenu({ clientX: r.x + x, clientY: r.y + y, preventDefault() {}, stopPropagation() {} }, rows)
            const mine = useApp.getState().menu
            const stop = useApp.subscribe((s) => { if (s.menu !== mine) { stop(); setTimeout(() => done(null)) } }) // a click comes first
          }),
          pick: pickFile,
          open: (path) => openApp('editor', false, path, win.as),
          unsaved: (unsaved) => changeWindow(win.id, { unsaved }),
          // The page hears nothing of what happens in the frame. With these a click brings the window to the front, and the Dock knows where the pointer is.
          touched: () => move('pointerdown', 0, 0, 1),
          moved: (x, y, buttons) => move('pointermove', x, y, buttons),
          press: pressFromFrame,
        },
      })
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
      changeWindow(win.id, { unsaved: false })
    }
    // It loads once somebody sees it, and then stays, also while the device is away.
  }, [turn, (live && !win.minimized) || box.current !== null])

  useEffect(() => box.current?.wear(vars), [scale])
  useEffect(() => box.current?.front(files), [files])
  useEffect(() => { if (active) box.current?.front() }, [active])
  useEffect(() => box.current?.leave(leaves), [leaves])
  useEffect(() => {
    const look = () => box.current?.seen(!win.minimized && !document.hidden && !leaves)
    look()
    document.addEventListener('visibilitychange', look)
    return () => document.removeEventListener('visibilitychange', look)
  }, [win.minimized, leaves])

  return (
    <>
      <div className="st-frame" ref={place}>{!problem && <span className="spinner" />}</div>
      {problem && <div className="st-gone" role="alert"><p>{problem}</p><button className="pill" onClick={() => setTurn(turn + 1)}>Try again</button></div>}
    </>
  )
}
