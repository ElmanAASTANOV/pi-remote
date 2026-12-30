/**
 * The card that grows out of the sign of an app and shrinks back into it. It is empty, so it moves at once, and evenly, however
 * long the page takes to get ready. Then the page appears on it. A phone moves and fades whole layers easily. Whatever has to
 * be drawn anew in each frame, such as a cut or round corners that change, makes it stutter.
 */
import type { AppId } from './apps'
import { goneSoFar, letGo, move, moveAway, whileMoving } from './move'
import type { Spot } from './nav'

const OPEN = 400
const SHUT = 380
/** From here on the card covers so much that the page may show. */
const COVERS = 130

let began = 0
const card = () => document.querySelector<HTMLElement>('.launch')
const at = ({ x, y, w, h }: Spot): Keyframe => ({ transform: `translate(${x}px, ${y}px) scale(${w / innerWidth}, ${h / innerHeight})` })
const box = (e: Element): Spot => { const { x, y, width: w, height: h } = e.getBoundingClientRect(); return { x, y, w, h } }
const middle = (): Spot => ({ x: innerWidth * 0.28, y: innerHeight * 0.36, w: innerWidth * 0.44, h: innerHeight * 0.28 })
/** Where an app has its sign on the home screen. An app in a group has the one of the group. */
const signOf = (app: AppId) => document.querySelector(`.home [data-apps~="${app}"] .sign`)
const spotOf = (e: Element | null) => (e?.checkVisibility() ? box(e) : null)

/** The card starts now, and `go` builds the page a moment later, so that the start is on the screen before the work begins. */
export function launch(app: AppId, from: Spot | undefined, go: () => void) {
  const c = card()
  if (!c) return go()
  const sign = from ? null : signOf(app)
  const spot = from ?? spotOf(sign) ?? middle()
  const mine = (began = performance.now())
  c.style.visibility = 'visible'
  setTimeout(() => { if (began === mine) hide() }, 1500) // in case that no page came
  const before = goneSoFar()
  void whileMoving([
    move(c, [{ ...at(spot), opacity: 0 }, { opacity: 1, offset: 0.16 }, { transform: 'none', opacity: 1 }], OPEN),
    move(document.querySelector('.home-face'), [{ transform: 'none', opacity: 1 }, { transform: 'scale(.92)', opacity: 0 }], OPEN),
  ])
  letGo(before)
  requestAnimationFrame(() => setTimeout(go))
}

/** The page appears on the card. Says when all is in place. */
export async function arrive(page: HTMLElement | undefined): Promise<void> {
  const mine = began
  await move(page, [{ opacity: 0 }, { opacity: 1 }], 170, 'ease-out', Math.max(0, COVERS - (performance.now() - began)))
  if (began === mine) hide()
}

/** The page fades, and the card goes back into the sign. */
export async function leave(page: HTMLElement | undefined, app: AppId | null): Promise<void> {
  const c = card()
  if (!c) return
  const mine = (began = performance.now())
  const spot = (app && spotOf(signOf(app))) ?? middle()
  c.style.visibility = 'visible'
  void moveAway(page, [{ opacity: 1 }, { opacity: 0 }], 130, 'ease-out')
  await moveAway(c, [{ transform: 'none', opacity: 1 }, { opacity: 1, offset: 0.6 }, { ...at(spot), opacity: 0 }], SHUT, 'cubic-bezier(.3, 0, .15, 1)')
  if (began === mine) hide()
}
function hide() { const c = card(); if (c) c.style.visibility = 'hidden' }
