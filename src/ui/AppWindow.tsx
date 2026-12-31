/** The window of an app from the Store: a frame in the closed box, and box.ts on this side of it. */
import { useEffect, useRef, useState } from 'react'
import { say } from '../language'
import { useThere } from '../apps'
import { pickFile } from '../pick'
import { takesFile } from '../programs'
import { pressFromFrame } from '../shortcuts'
import { changeWindow, closeWindow, openApp, showMenu, tell, useApp, type MenuItem, type Win } from '../store'
import { useTextSize } from '../textSize'
import { useBox } from '../useBox'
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
    const late = setTimeout(() => tell({ bad: true, text: say('appWindow.lastChangeNotSaved', { name: app?.name ?? win.app }), action: { label: say('appWindow.showIt'), run: () => useApp.setState((s) => ({ leaving: s.leaving.filter((w) => w.id !== win.id), windows: [...s.windows, ...s.leaving.filter((w) => w.id === win.id)] })) } }), SOON)
    return () => clearTimeout(late)
  }, [leaves, win.unsaved])

  if (!app || !sum) return known
    ? <div className="st-gone"><p>{say('appWindow.deviceDoesNotHave')}</p><button className="pill" onClick={() => openApp('store')}>{say('appWindow.openStore')}</button></div>
    : <div className="st-gone"><span className="spinner" /></div>
  return <Frame key={sum} win={win} sum={sum} active={active} leaves={leaves} />
}

function Frame({ win, sum, active, leaves }: { win: Win; sum: string; active: boolean; leaves: boolean }) {
  const scale = useTextSize((s) => s.scale)
  const opens = useThere((s) => s.apps.find((a) => a.id === win.app)?.opens?.join(' '))
  const { place, box, problem, again } = useBox({
    id: win.app, as: win.as, sum, phone: false, opened: win.path, seen: !win.minimized, active, leaves, vars: { '--px': `${scale}px` },
    room: (frame) => {
      const move = (type: string, x: number, y: number, buttons: number) => {
        const r = frame.getBoundingClientRect()
        frame.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: r.x + x, clientY: r.y + y, buttons }))
      }
      return {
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
      }
    },
  })
  useEffect(() => () => changeWindow(win.id, { unsaved: false }), [win.id])
  /** Also after somebody renamed or moved the file in Files. */
  const shown = useRef(win.path)
  useEffect(() => {
    if (win.path && win.path !== shown.current) box.current?.file(win.path)
    shown.current = win.path
  }, [win.path])
  useEffect(() => {
    if (!opens) return
    takesFile.set(win.id, (path) => { if (path === shown.current) box.current?.file(path); else changeWindow(win.id, { path }) })
    const held = (e: Event) => box.current?.hover((e as CustomEvent<boolean>).detail)
    const el = place.current!
    el.addEventListener('held', held)
    return () => { takesFile.delete(win.id); el.removeEventListener('held', held) }
  }, [opens, win.id])
  return (
    <>
      <div className="st-frame" ref={place} {...(opens && { 'data-takes': opens, 'data-app': win.app, 'data-win': win.id, 'data-as': win.as ?? '' })}>{!problem && <span className="spinner" />}</div>
      {problem && <div className="st-gone" role="alert"><p>{problem}</p><button className="pill" onClick={again}>{say('appWindow.tryAgain')}</button></div>}
    </>
  )
}
