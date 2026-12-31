/** The view of all open apps. It shows pictures of them, so none has to run for it. A swipe up ends an app. */
import { useLayoutEffect, useRef, useState, type PointerEvent as Touch } from 'react'
import { flushSync } from 'react-dom'
import { say } from '../../src/language'
import { ask, tell, useApp } from '../../src/store'
import { nameOf, AppSign, type AppId } from './apps'
import { sectionOf, topKey } from './App'
import { buzz } from './buzz'
import { useLayers } from './layers'
import { IN, move, OUT, whileMoving } from './move'
import { endApp, goHome, openApp, useBack, useNav } from './nav'

const SMALL = 0.64
const GAP = 0.05

/** A picture of a page as you left it. The copies come first in the document, so their own drawings count for them. */
function pictureOf(app: AppId): HTMLElement | null {
  const page = sectionOf(topKey(app))
  if (!page) return null
  const copy = page.cloneNode(true) as HTMLElement
  copy.removeAttribute('style')
  copy.removeAttribute('data-key')
  copy.removeAttribute('hidden')
  // A frame would load once more. Its sign says enough.
  for (const f of copy.querySelectorAll('iframe')) {
    const sign = document.createElement('span')
    sign.className = 'open-sign'
    sign.append(...[...document.querySelectorAll(`.open-app[data-app="${app}"] h2 .app-sign, .open-app[data-app="${app}"] h2 .app-icon`)].slice(0, 1).map((e) => e.cloneNode(true)))
    f.replaceWith(sign)
  }
  copy.querySelectorAll('[id]').forEach((e) => { if (!(e instanceof SVGElement)) e.removeAttribute('id') })
  return copy
}
/** Pages forget how far they were scrolled once they are out of sight, so the picture has to be told. */
const scrolled = new Map<string, number>()
useNav.subscribe((now, before) => {
  if (!before.app || now.step.n === before.step.n) return
  const pages = before.stacks[before.app] ?? []
  const page = [...document.querySelectorAll<HTMLElement>('.stage > .page')].find((e) => e.style.display !== 'none' && !e.hidden && e.dataset.key?.startsWith(`${before.app}/${pages.length ? pages.length - 1 : ''}`))
  if (page) scrolled.set(before.app, page.querySelector('.scroll')?.scrollTop ?? 0)
})

export function OpenApps() {
  const on = useLayers((s) => s.recents)
  return on ? <Cards /> : null
}
const shut = () => useLayers.setState({ recents: false })

function Cards() {
  const now = useNav((s) => s.app)
  const order = useNav((s) => s.order)
  const [first] = useState(now)
  const box = useRef<HTMLDivElement>(null)
  const at = useRef(0)
  const drag = useRef<{ x: number; y: number; dx: number; dy: number; last: number; time: number; v: number; kind: 'slide' | 'toss' | 'no' | null; card: number; from: number } | null>(null)
  const used = useRef(false)
  const cards = () => [...box.current!.querySelectorAll<HTMLElement>('.open-app')]
  const step = () => innerWidth * (SMALL + GAP)
  const put = (card: HTMLElement, i: number, dy = 0) => {
    card.style.transform = `translate(${(innerWidth * (1 - SMALL)) / 2 + (i - at.current) * step()}px, ${dy}px)`
    card.style.opacity = String(dy < 0 ? Math.max(0, 1 + dy / 420) : 1)
  }
  const slideTo = (to: number, ms = 420) => {
    const all = cards()
    const was = all.map((c) => c.style.transform)
    at.current = Math.max(0, Math.min(all.length - 1, to))
    all.forEach((c, i) => { put(c, i); void move(c, [{ transform: was[i]! }, { transform: c.style.transform }], ms) })
  }
  useBack(true, shut)
  useLayoutEffect(() => {
    buzz(6)
    const all = cards()
    all.forEach((card, i) => {
      const app = card.dataset.app as AppId
      const picture = pictureOf(app)
      const frame = card.querySelector('.open-picture')!
      if (picture) {
        frame.replaceChildren(picture)
        const scroll = picture.querySelector('.scroll')
        if (scroll) scroll.scrollTop = scrolled.get(app) ?? 0
      }
      put(card, i)
      const to = card.style.transform
      if (app === first) {
        const r = frame.getBoundingClientRect()
        void move(card, [{ transform: `${to} translate(${-r.x}px, ${-r.y}px) scale(${1 / SMALL})` }, { transform: to }], 460)
      } else void move(card, [{ transform: `${to} translateX(${innerWidth}px)` }, { transform: to }], 480, OUT, i * 40)
    })
    // The page itself goes, its picture is in its place already.
    goHome('cut')
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as it opens
  }, [])

  async function pick(i: number) {
    const card = cards()[i]
    if (!card) return
    used.current = true
    buzz(6)
    const r = card.querySelector('.open-picture')!.getBoundingClientRect()
    const to = `${card.style.transform} translate(${-r.x}px, ${-r.y}px) scale(${1 / SMALL})`
    card.style.zIndex = '5'
    const others = cards().filter((c) => c !== card).map((c) => move(c, [{ opacity: 1 }, { opacity: 0 }], 200, 'ease'))
    card.classList.add('grows')
    const was = card.style.transform
    card.style.transform = to
    await whileMoving([move(card, [{ transform: was }, { transform: to }], 380), ...others])
    flushSync(() => openApp(card.dataset.app as AppId, undefined, 'cut'))
    shut()
  }
  function toss(i: number) {
    const card = cards()[i]
    if (!card) return
    const app = card.dataset.app as AppId
    const go = async () => {
      const was = card.style.transform
      card.style.opacity = '0'
      await move(card, [{ transform: was, opacity: 1 }, { transform: `${was.replace(/,.*\)/, '')}, -110%)`, opacity: 0 }], 260, IN)
      flushSync(() => endApp(app))
      if (!useNav.getState().order.length) return shut()
      slideTo(Math.min(at.current, useNav.getState().order.length - 1))
    }
    const { windows } = useApp.getState()
    const unsaved = (useNav.getState().stacks[app] ?? []).some((p) => p.is === 'editor' && windows.some((w) => w.unsaved && w.path === p.path))
    if (!unsaved) return void go()
    slideTo(at.current)
    ask({ title: say('openApps.textNotSaved'), text: say('openApps.ifEndNowLose', { app: nameOf(app) }), answers: [{ label: say('openApps.discardThem'), run: () => void go() }, { label: say('services.goBack') }] })
  }
  const touch = {
    onPointerDown: (e: Touch<HTMLDivElement>) => {
      if (e.button) return
      used.current = false
      const card = (e.target as Element).closest('.open-app')
      drag.current = { x: e.clientX, y: e.clientY, dx: 0, dy: 0, last: 0, time: performance.now(), v: 0, kind: null, card: card ? cards().indexOf(card as HTMLElement) : -1, from: at.current }
    },
    onPointerMove: (e: Touch<HTMLDivElement>) => {
      const d = drag.current
      if (!d || d.kind === 'no') return
      const [dx, dy] = [e.clientX - d.x, e.clientY - d.y]
      if (!d.kind) {
        if (Math.hypot(dx, dy) < 9) return
        d.kind = Math.abs(dx) > Math.abs(dy) ? 'slide' : d.card >= 0 ? 'toss' : 'no'
        used.current = true
        e.currentTarget.setPointerCapture(e.pointerId)
      }
      const way = d.kind === 'slide' ? dx : dy
      const time = performance.now()
      if (time > d.time) { d.v = 0.7 * ((way - d.last) / (time - d.time)) + 0.3 * d.v; d.last = way; d.time = time }
      d.dx = dx
      d.dy = dy
      const all = cards()
      if (d.kind === 'toss') return put(all[d.card]!, d.card, Math.min(40, dy))
      let to = d.from - dx / step()
      if (to < 0) to *= 0.35
      if (to > all.length - 1) to = all.length - 1 + (to - all.length + 1) * 0.35
      at.current = to
      all.forEach((c, i) => put(c, i))
    },
    onPointerUp: () => end(true),
    onPointerCancel: () => end(false),
  }
  const end = (counts: boolean) => {
    const d = drag.current
    drag.current = null
    if (!d?.kind || d.kind === 'no') return
    if (d.kind === 'toss') { if (counts && (d.v < -0.5 || d.dy < -150)) toss(d.card); else slideTo(at.current) } else slideTo(Math.round(at.current - d.v * 0.9))
  }
  return (
    <div ref={box} className="open-apps" role="dialog" aria-label={say('home.openApps')} {...touch} onClick={(e) => {
      if (used.current) { used.current = false; return }
      if ((e.target as Element).closest('button')) return
      shut()
    }}>
      {order.map((app, i) => (
        <section key={app} className="open-app" data-app={app}>
          <h2><AppSign app={app} />{nameOf(app)}</h2>
          <button className="open-picture-button" aria-label={say('openApps.showSwipeUpEnd', { app: nameOf(app) })} onClick={() => { if (!used.current) void pick(i) }}><span className="open-picture" inert /></button>
        </section>
      ))}
      {!order.length && <p className="open-none">{say('openApps.noAppOpen')}</p>}
      {order.length > 0 && <button className="glass-pill" onClick={() => { const { windows } = useApp.getState(); if (windows.some((w) => w.unsaved)) return tell({ text: say('openApps.textNotSavedEnd') }); cards().forEach((c, i) => void move(c, [{ transform: c.style.transform, opacity: 1 }, { transform: c.style.transform.replace('0px)', '-110%)'), opacity: 0 }], 300, IN, i * 50)); setTimeout(() => { order.forEach(endApp); shut() }, 300) }}>{say('openApps.endAll')}</button>}
    </div>
  )
}
