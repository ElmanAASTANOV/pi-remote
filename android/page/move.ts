/** How things move. The styles hold where each one ends up, and motion only leads there, so nothing can get stuck half way. */

/** Starts gently enough to be seen: a phone may show only every second picture. */
export const OUT = 'cubic-bezier(.32, .72, 0, 1)'
export const SPRING = 'cubic-bezier(.34, 1.24, .5, 1)'
export const IN = 'cubic-bezier(.4, 0, .8, .3)'

const still = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: true }
export const isCalm = () => still.matches

/** Runs over the styles of `e`, and says when it is over. Something newer that moves the same thing ends it early. */
export function move(e: Element | null | undefined, frames: Keyframe[], ms: number, easing = OUT, delay = 0): Promise<void> {
  if (!e) return Promise.resolve()
  const run = e.animate(frames, { duration: still.matches ? 1 : ms, easing, delay: still.matches ? 0 : delay, fill: 'backwards' })
  return run.finished.then(() => {}, () => {})
}

/** What went away, and stays where it went until the page has really taken it out. Else it would jump back for a moment. */
let gone: Animation[] = []
export function moveAway(e: Element | null | undefined, frames: Keyframe[], ms: number, easing = OUT): Promise<void> {
  if (!e) return Promise.resolve()
  const run = e.animate(frames, { duration: still.matches ? 1 : ms, easing, fill: 'both' })
  gone.push(run)
  return run.finished.then(() => {}, () => {})
}
/** What has gone away so far. Give it to `letGo` once it is out of sight, or something newer moves it. */
export const goneSoFar = () => gone
export function letGo(these: Animation[]) {
  gone = gone.filter((a) => !these.includes(a))
  these.forEach((a) => a.cancel())
}

/** Where a thing in motion is right now, so that the next movement can begin there. */
export const placeNow = (e: Element) => { const t = getComputedStyle(e).transform; return t === 'none' ? 'none' : t }
export const stopMoving = (e: Element) => e.getAnimations().forEach((a) => a.cancel())

/** Living wallpapers rest while something moves over them. */
let moving = 0
export const isMoving = () => moving > 0
const told = new Set<(moves: boolean) => void>()
export const onMoving = (tell: (moves: boolean) => void) => { told.add(tell); return () => void told.delete(tell) }
export function busyMoving(on: boolean) {
  const before = moving > 0
  moving = Math.max(0, moving + (on ? 1 : -1))
  if (before !== moving > 0) told.forEach((t) => t(moving > 0))
}
let hands: ReturnType<typeof setTimeout> | undefined
/** A finger is on the glass. Until a moment after its last move, all the phone can do belongs to it. */
export function underFinger() {
  if (hands === undefined) busyMoving(true)
  clearTimeout(hands)
  hands = setTimeout(() => { hands = undefined; busyMoving(false) }, 900)
}
export async function whileMoving(all: Promise<unknown>[]) {
  busyMoving(true)
  await Promise.all(all)
  busyMoving(false)
}
