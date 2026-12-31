/**
 * Fingers on the home screen. Down pulls the control panel out, up the search. A long press on an app opens its menu, and
 * whoever goes on moving carries the app away. The rim belongs to Android: its own panel at the top, Back at both sides, its
 * home screen at the bottom. Nothing of ours starts there.
 */
import { useEffect, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { launchApp } from '../../src/shop'
import { say } from '../../src/language'
import { tell } from '../../src/store'
import { isApp, isReady, nameOf, type AppId } from './apps'
import { buzz } from './buzz'
import { pulls, showFind, showQuick, useLayers } from './layers'
import { move, SPRING, underFinger } from './move'
import { openApp } from './nav'
import { arrange, isGroup, itemAt, join, MOST_GROUPS, moveTo, takeOut, usePlaces, type Item } from './places'

const LONG = 430
const RIM = { side: 22, top: 20, bottom: 16 }
const px = (name: string) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || 0
const atRim = (x: number, y: number) => x < RIM.side || x > innerWidth - RIM.side || y < px('--top') + RIM.top || y > innerHeight - px('--bottom') - RIM.bottom

/** Puts an app into a group, and says so. */
export function putTogether(app: AppId, onto: Item) {
  const next = join(usePlaces.getState(), app, onto)
  if (!next) return tell({ text: say('homeMenus.tooManyGroups', { most: MOST_GROUPS }) })
  arrange(next)
  const g = Object.values(next.groups).find((x) => x.apps.includes(app))
  const sign = document.querySelector(`.home [data-item="${Object.keys(next.groups).find((id) => next.groups[id as 'g0'] === g)}"] .sign`)
  void move(sign, [{ transform: 'scale(1.3)' }, { transform: 'none' }], 520, SPRING)
  buzz(14)
  tell({ text: say('homeMenus.isIn', { app: nameOf(app), group: g!.name }) })
}

/** A tap on an app, on a group, or on the one that another shall go to. */
function tap(item: Item) {
  const { joining } = useLayers.getState()
  if (joining) {
    useLayers.setState({ joining: null })
    if (item !== joining) putTogether(joining, item)
    return
  }
  buzz(6)
  if (isGroup(item)) return useLayers.setState({ group: item })
  if (isApp(item)) isReady(item) ? openApp(item) : launchApp(item)
}

interface Hand { item: Item; e: HTMLElement; dx: number; dy: number; over: Item | null; place: number | null; places: { n: number; x: number; y: number }[]; x: number; y: number }

export function useHomeTouch(ref: RefObject<HTMLElement | null>, active: boolean) {
  useEffect(() => {
    if (!active) return
    const el = ref.current!
    const off = new AbortController()
    const on = <K extends keyof HTMLElementEventMap>(type: K, run: (e: HTMLElementEventMap[K]) => void) => el.addEventListener(type, run, { signal: off.signal })
    let finger: { id: number; x: number; y: number; item: HTMLElement | null; inside: HTMLElement | null; held: boolean; kind: 'quick' | 'find' | 'carry' | 'no' | null; free: boolean; from: number; v: number; last: number; at: number } | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    let frame = 0
    let hand: Hand | null = null
    /** The finger did something else than a tap, so the click that follows counts for nothing. */
    let used = false

    function lift(item: Item, x: number, y: number) {
      const e = el.querySelector<HTMLElement>(`[data-item="${item}"]`)
      if (!e) return
      const sign = e.querySelector('.sign')!.getBoundingClientRect()
      const places = [...el.querySelectorAll<HTMLElement>('.place')].map((p) => { const r = p.getBoundingClientRect(); return { n: Number(p.dataset.place), x: r.x + r.width / 2, y: r.y + 29 } })
      hand = { item, e, dx: sign.x + sign.width / 2, dy: sign.y + sign.height / 2, over: null, place: null, places, x, y }
      e.classList.add('lifted')
      buzz(10)
      carry()
    }
    function carry() {
      if (!hand) return
      const { e, x, y, dx, dy, item, places } = hand
      e.style.transform = `translate(${x - dx}px, ${y - dy}px)`
      const layout = usePlaces.getState()
      let over: Item | null = null
      let place: number | null = null
      for (const p of places) {
        const far = Math.hypot(x - p.x, y - p.y)
        if (far > 44) continue
        const who = itemAt(layout, p.n)
        if (!who || who === item) place = p.n
        else if (far < 34 && isApp(item)) over = who
        else if (isGroup(item)) place = p.n // a group changes places with whoever lies there
      }
      if (over !== hand.over) {
        for (const [id, is] of [[hand.over, false], [over, true]] as const) if (id) el.querySelector(`[data-item="${id}"]`)?.classList.toggle('over', is)
        if (over) buzz(6)
        hand.over = over
      }
      if (place !== hand.place) {
        for (const [n, is] of [[hand.place, false], [place, true]] as const) if (n !== null) el.querySelector(`[data-place="${n}"]`)?.classList.toggle('wanted', is)
        hand.place = place
      }
    }
    function put() {
      if (!hand) return
      const { item, e, over, place } = hand
      hand = null
      el.querySelectorAll('.over, .wanted').forEach((x) => x.classList.remove('over', 'wanted'))
      const was = e.querySelector('.sign')!.getBoundingClientRect()
      e.classList.remove('lifted')
      e.style.transform = ''
      if (over && isApp(item)) return putTogether(item, over)
      e.dataset.landed = 'yes' // it does not glide from where it lay before, but from the finger
      flushSync(() => { if (place !== null) arrange(moveTo(usePlaces.getState(), item, place)) })
      delete e.dataset.landed
      const is = e.querySelector('.sign')!.getBoundingClientRect()
      void move(e, [{ transform: `translate(${was.x + was.width / 2 - is.x - is.width / 2}px, ${was.y + was.height / 2 - is.y - is.height / 2}px)` }, { transform: 'none' }], 380, SPRING)
    }

    on('pointerdown', (e) => {
      if (e.button || finger) return
      underFinger()
      used = false
      const t = e.target as Element
      const item = t.closest<HTMLElement>('.app')
      const inside = t.closest<HTMLElement>('[data-inside]')
      const { group, held } = useLayers.getState()
      finger = { id: e.pointerId, x: e.clientX, y: e.clientY, item, inside, held: false, kind: null, free: !group && !held && !t.closest('.home-problem') && !atRim(e.clientX, e.clientY), from: 0, v: 0, last: 0, at: performance.now() }
      clearTimeout(timer)
      if (useLayers.getState().joining || !(item || inside)) return
      timer = setTimeout(() => {
        if (!finger || finger.kind) return
        finger.held = used = true
        buzz(12)
        if (item) useLayers.setState({ held: item.dataset.item as Item })
        else inside!.classList.add('held')
      }, LONG)
    })
    on('pointermove', (e) => {
      if (!finger || e.pointerId !== finger.id || finger.kind === 'no') return
      underFinger()
      const [dx, dy] = [e.clientX - finger.x, e.clientY - finger.y]
      if (!finger.kind) {
        if (Math.hypot(dx, dy) < 10) return
        clearTimeout(timer)
        if (finger.held) {
          finger.kind = 'carry'
          let item = finger.item?.dataset.item as Item | undefined
          if (finger.inside) {
            item = finger.inside.dataset.inside as AppId
            finger.inside.classList.remove('held')
            const app = item as AppId
            flushSync(() => { arrange(takeOut(usePlaces.getState(), app)); useLayers.setState({ group: null }) })
          } else flushSync(() => useLayers.setState({ held: null }))
          el.setPointerCapture(e.pointerId)
          return lift(item!, e.clientX, e.clientY)
        }
        finger.kind = !finger.free || Math.abs(dy) <= Math.abs(dx) ? 'no' : dy > 0 ? 'quick' : 'find'
        if (finger.kind === 'no') return
        used = true
        finger.from = dy
        el.setPointerCapture(e.pointerId)
      }
      if (finger.kind === 'carry') { if (hand) { hand.x = e.clientX; hand.y = e.clientY } } else {
        const now = performance.now()
        const way = (dy - finger.from) * (finger.kind === 'quick' ? 1 : -1)
        if (now > finger.at) { finger.v = 0.7 * ((way - finger.last) / (now - finger.at)) + 0.3 * finger.v; finger.at = now; finger.last = way }
      }
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (finger?.kind === 'carry') carry()
        else if (finger?.kind === 'quick') pulls.quick?.set(Math.max(0.001, finger.last / 420))
        else if (finger?.kind === 'find') pulls.find?.set(Math.max(0.001, finger.last / 520))
      })
    })
    const end = (e: PointerEvent) => {
      if (!finger || e.pointerId !== finger.id) return
      clearTimeout(timer)
      cancelAnimationFrame(frame)
      const { kind, v, last, inside } = finger
      finger = null
      inside?.classList.remove('held')
      const far = e.type === 'pointerup'
      if (kind === 'carry') put()
      else if (kind === 'quick') showQuick(far && (v > 0.35 || (last > 130 && v > -0.2)), 420)
      else if (kind === 'find') showFind(far && (v > 0.35 || (last > 150 && v > -0.2)), 400)
    }
    on('pointerup', end)
    on('pointercancel', end)
    on('contextmenu', (e) => e.preventDefault())
    el.addEventListener('click', (e) => {
      if (used) { used = false; e.stopPropagation(); e.preventDefault(); return }
      const app = (e.target as Element).closest<HTMLElement>('.app')
      if (app) tap(app.dataset.item as Item)
      else if (useLayers.getState().joining && !(e.target as Element).closest('button')) useLayers.setState({ joining: null })
    }, { signal: off.signal, capture: true })
    return () => { off.abort(); clearTimeout(timer); cancelAnimationFrame(frame); if (hand) { hand.e.classList.remove('lifted'); hand.e.style.transform = '' } }
  }, [active, ref])
}
