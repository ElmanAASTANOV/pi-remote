/**
 * How one page gives way to another. The phone may need a tenth of a second to build a page, so no movement waits for it: an
 * empty card starts at once, grows out of the sign of an app or comes in from the side, and the page appears on it when it is
 * ready. Only whole layers move and fade here. Whatever has to be drawn anew in each frame, such as a cut or round corners that
 * change, makes a phone stutter.
 */
import type { AppId } from './apps'
import { goneSoFar, letGo, move, moveAway, OUT, placeNow, SPRING, whileMoving } from './move'
import type { Spot, Way } from './nav'

const TIME: Record<Way, number> = { open: 480, switch: 480, home: 440, in: 440, out: 420, cut: 0 }
/** From here on the card covers so much that the page may show. */
const COVERS = 170

interface Begun { way: Way; at: number; all: Promise<unknown>[] }
let begun: Begun | null = null
let waiting: (() => void) | null = null

const find = (what: string) => document.querySelector<HTMLElement>(what)
const at = ({ x, y, w, h }: Spot): Keyframe => ({ transform: `translate(${x}px, ${y}px) scale(${w / innerWidth}, ${h / innerHeight})` })
const box = (e: Element): Spot => { const { x, y, width: w, height: h } = e.getBoundingClientRect(); return { x, y, w, h } }
const middle = (): Spot => ({ x: innerWidth * 0.28, y: innerHeight * 0.36, w: innerWidth * 0.44, h: innerHeight * 0.28 })
/** Where an app has its sign on the home screen. An app in a group has the one of the group. */
const signOf = (app: AppId | null) => (app ? find(`.home [data-apps~="${app}"] .sign`) : null)
const pageNow = () => [...document.querySelectorAll<HTMLElement>('.stage > .page')].find((e) => !e.inert && e.checkVisibility())

function start(way: Way, app: AppId | null, from: Spot | undefined, old: HTMLElement | undefined): Begun {
  const before = goneSoFar()
  const mine: Begun = { way, at: performance.now(), all: [] }
  begun = mine
  const card = find('.launch')!
  const face = find('.home-face')
  const ms = TIME[way]
  const go = (...these: Promise<unknown>[]) => void mine.all.push(...these)
  card.dataset.way = way
  card.style.visibility = way === 'cut' ? 'hidden' : 'visible'
  if (way === 'open' || way === 'switch' || way === 'in') { if (old) old.style.zIndex = '2' }
  if (way === 'open' || way === 'switch') {
    const sign = from ? find(`.group-panel [data-inside="${app}"] .sign`) : signOf(app)
    const spot = from ?? (sign && box(sign)) ?? middle()
    go(moveAway(card, [{ ...at(spot), opacity: 0 }, { opacity: 1, offset: 0.2 }, { transform: 'none', opacity: 1 }], ms))
    if (way === 'open') go(move(face, [{ transform: 'none', opacity: 1 }, { transform: 'scale(.92)', opacity: 0 }], ms * 0.8))
    const drawing = sign?.firstElementChild
    const flying = find('.launch-sign')!
    if (sign && drawing) {
      const s = box(sign)
      flying.replaceChildren(drawing.cloneNode(true))
      flying.style.visibility = 'visible'
      go(moveAway(flying, [{ transform: `translate(${s.x + s.w / 2 - innerWidth / 2}px, ${s.y + s.h / 2 - innerHeight / 2}px) scale(${s.w / 88})` }, { transform: 'none' }], ms))
    }
  }
  if (way === 'in') go(moveAway(card, [{ transform: 'translateX(100%)' }, { transform: 'none' }], ms), moveAway(old, [{ transform: old ? placeNow(old) : 'none' }, { transform: 'translateX(-24%)' }], ms))
  if (way === 'out') go(moveAway(old, [{ transform: old ? placeNow(old) : 'none' }, { transform: 'translateX(104%)' }], ms))
  if (way === 'home') {
    const sign = signOf(app)
    const spot = (sign && box(sign)) ?? middle()
    go(
      moveAway(old, [{ opacity: 1 }, { opacity: 0 }], 150, 'ease-out'),
      moveAway(card, [{ transform: 'none', opacity: 1 }, { opacity: 1, offset: 0.55 }, { ...at(spot), opacity: 0 }], ms),
      move(face, [{ transform: 'scale(.92)', opacity: 0 }, { transform: 'none', opacity: 1 }], ms),
      move(sign, [{ transform: 'scale(.6)' }, { transform: 'none' }], ms, SPRING, 60),
    )
  }
  letGo(before)
  void whileMoving(mine.all)
  // In case that no page comes.
  setTimeout(() => { if (begun === mine) { begun = null; settle() } }, 1500)
  return mine
}

/** Moves at once. `go`, which builds the page, follows once the first picture of the movement is on the screen. */
export function begin(way: Way, app: AppId | null, from: Spot | undefined, go: () => void) {
  const last = waiting
  waiting = null
  last?.()
  if (!find('.launch')) return go()
  start(way, app, from, pageNow())
  const run = () => { if (waiting === go) { waiting = null; go() } }
  waiting = go
  requestAnimationFrame(() => setTimeout(run))
  setTimeout(run, 150) // there are no pictures while the app is out of sight
}

/** The page is built and joins the movement, wherever that is by now. */
export function follow(way: Way, app: AppId | null, left: AppId | null, page: HTMLElement | undefined, old: HTMLElement | undefined): Promise<unknown>[] {
  const { at: since, all } = begun?.way === way ? begun : start(way, way === 'home' ? left : app, undefined, old)
  begun = null
  const passed = performance.now() - since
  const ride = (from: string) => {
    const run = page?.animate([{ transform: from }, { transform: 'none' }], { duration: TIME[way], easing: OUT, fill: 'backwards' })
    if (run) run.currentTime = Math.min(passed, TIME[way])
    return [...(run ? [run.finished.then(() => {}, () => {})] : []), ...(passed > 40 ? [move(page, [{ opacity: 0 }, { opacity: 1 }], 140, 'ease-out')] : [])]
  }
  if (way === 'open' || way === 'switch') return [...all, move(page, [{ transform: 'translateY(26px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 300, OUT, Math.max(0, COVERS - passed))]
  if (way === 'in') return [...all, ...ride('translateX(100%)')]
  if (way === 'out') return [...all, ...ride('translateX(-24%)')]
  return all
}

/** All is in place, and what went away is out of sight. */
export function settle() {
  if (begun) return // the next movement is on its way already
  for (const e of document.querySelectorAll<HTMLElement>('.launch, .launch-sign')) e.style.visibility = 'hidden'
  letGo(goneSoFar())
}
