import type { PointerEvent as Press } from 'react'
import { createPortal } from 'react-dom'
import { create } from 'zustand'
import { askToMove } from '../../flue'

/** An arrow in the hand: from an address to a website or app, or the other way, and then `at` is null and `home` says which. */
interface Pull { at: string | null; name: string; from: HTMLElement; home: string; x: number; y: number; over: string | null }
export const usePull = create<{ pull: Pull | null }>(() => ({ pull: null }))
const set = (pull: Pull | null) => usePull.setState({ pull })

const FAR = 5
const EDGE = 44

/** A whole port can only lead to an app, since a website needs the names that browsers send. */
export const mayTake = (pull: Pull, id: string) => pull.at !== null && id !== pull.home && /^(app|web):/.test(id) && (!pull.at.startsWith(':') || id.startsWith('app:'))

/** The same for an address, if a website or app is in the hand. */
export const mayGive = (pull: Pull, at: string) => pull.at === null && (!at.startsWith(':') || pull.home.startsWith('app:'))

/** Starts to pull once the pointer really moves. Without that it was a `tap`. `home` is what the address opens now, or with `at` null what looks for an address. */
export function startPull(e: Press<Element>, at: string | null, name: string, home: string, tap?: () => void) {
  const from = e.currentTarget.closest('article')?.querySelector<HTMLElement>(at === null ? '.fl-target' : `[data-way="${CSS.escape(at)}"]`)
  if (e.button !== 0 || !from) return
  e.preventDefault()
  const [x0, y0] = [e.clientX, e.clientY]
  const room = from.closest<HTMLElement>('.sm-page')
  let last: Pull | null = null
  const move = (m: PointerEvent) => {
    if (!last && Math.hypot(m.clientX - x0, m.clientY - y0) < FAR) return
    last = { at, name, from, home, x: m.clientX, y: m.clientY, over: null }
    look()
  }
  const look = () => {
    if (!last) return
    const below = document.elementFromPoint(last.x, last.y)
    const id = at === null ? below?.closest<HTMLElement>('[data-way]')?.dataset.way : below?.closest<HTMLElement>('[data-lead]')?.dataset.lead
    last = { ...last, over: id && (at === null ? mayGive : mayTake)(last, id) ? id : null }
    set(last)
  }
  // Cards further down come closer while the arrow waits at the edge.
  const scroll = setInterval(() => {
    if (!last || !room) return
    const { top, bottom } = room.getBoundingClientRect()
    const by = last.y > bottom - EDGE ? 9 : last.y < top + EDGE ? -9 : 0
    if (by) { room.scrollBy(0, by); look() }
  }, 16)
  const end = () => {
    clearInterval(scroll)
    removeEventListener('pointermove', move)
    removeEventListener('pointerup', drop)
    removeEventListener('pointercancel', end)
    removeEventListener('blur', end)
    removeEventListener('keydown', key, true)
    set(null)
  }
  const drop = () => {
    const over = last?.over
    const still = !last
    end()
    if (still) tap?.()
    if (over) askToMove(at ?? over, at === null ? home : over)
  }
  const key = (k: KeyboardEvent) => { if (k.key === 'Escape') { k.stopPropagation(); end() } }
  addEventListener('pointermove', move)
  addEventListener('pointerup', drop)
  addEventListener('pointercancel', end)
  addEventListener('blur', end)
  addEventListener('keydown', key, true)
}

/** The arrow itself, over everything, from its address to the pointer. */
export function Pulled() {
  const pull = usePull((s) => s.pull)
  if (!pull) return null
  const box = pull.from.getBoundingClientRect()
  const [x, y] = [pull.at === null ? box.left : box.right, box.top + box.height / 2]
  const bend = Math.max(40, Math.abs(pull.x - x) * 0.5) * (pull.at === null ? -1 : 1)
  return createPortal(
    <div className={pull.over ? 'fl-pull on' : 'fl-pull'} aria-hidden="true">
      <svg><path d={`M${x} ${y} C${x + bend} ${y} ${pull.x - bend} ${pull.y} ${pull.x} ${pull.y}`} /><circle cx={x} cy={y} r="6" /><circle className="end" cx={pull.x} cy={pull.y} r="8" /></svg>
      <span style={{ left: pull.x + 16, top: pull.y + 14 }}>{pull.name}</span>
    </div>, document.body)
}
