/**
 * The living side of the wallpapers that show what the device does right now: reads it, and moves the drawings in
 * ui/Volcano.tsx, ui/Harbour.tsx, ui/Station.tsx and ui/Board.tsx.
 */
import { create } from 'zustand'
import { backend, newWatch, toSshError } from './backend'
import { useMonitor } from './monitor'
import { observe, type Observed } from './probe/monitor'
import { isResting } from './rest'
import { useApp, type Win } from './store'

/** How strong each part of the picture is, from 0 to 1. Each is a CSS variable of the drawing. */
export interface Levels {
  cpu: number
  heat: number
  /** The processor is busy for long: lava, waves over the wall, or an alarm. */
  lava: number
  read: number
  write: number
  down: number
  up: number
  mem: number
  /** Memory runs over. */
  swap: number
  /** 0 as well when the device can't tell, as on a Pi Zero. */
  gpu: number
}

export const CALM: Levels = { cpu: 0.04, heat: 0, lava: 0, read: 0, write: 0, down: 0, up: 0, mem: 0.25, swap: 0, gpu: 0 }

const part = (n: number) => Math.min(1, Math.max(0, n))
/** Speeds differ by far more than the eye can tell, so each step up takes several times as much. `little` hardly shows. */
const speed = (bytes: number, little: number, much: number) => part(Math.log1p(bytes / little) / Math.log1p(much / little))

/** The processor has to be this busy for this many seconds before lava comes. A short peak is no alarm. */
const BUSY = 80
const LASTS = 30

/** What the last reading looks like in the picture. Null before the second reading, as rates take two. */
export function levelsOf({ samples, memory, swap }: Pick<Observed, 'samples' | 'memory' | 'swap'>): Levels | null {
  const now = samples.at(-1)
  if (!now) return null
  const mem = memory.total ? part(memory.used / memory.total) : CALM.mem
  const calm = samples.findLastIndex((s) => s.cpu < BUSY)
  return {
    cpu: part(now.cpu / 100),
    heat: now.temperature === null ? 0 : part((now.temperature - 45) / 40),
    lava: now.at - (samples[calm + 1]?.at ?? now.at) >= LASTS ? 1 : 0,
    read: speed(now.read, 200e3, 40e6),
    write: speed(now.write, 200e3, 40e6),
    down: speed(now.down, 60e3, 12e6),
    up: speed(now.up, 60e3, 12e6),
    mem,
    // Linux leaves old things in swap long after memory is free again. That says nothing, so only a full lake runs over.
    swap: swap.total ? part((swap.used / swap.total) * 1.5) * part((mem - 0.75) / 0.15) : 0,
    gpu: part((now.gpu ?? 0) / 100),
  }
}

/** No one can see the desktop behind these windows. */
export const covers = (windows: Pick<Win, 'minimized' | 'zoomed' | 'half'>[]) => {
  const shown = windows.filter((w) => !w.minimized)
  return shown.some((w) => w.zoomed) || (shown.some((w) => w.half === 'left') && shown.some((w) => w.half === 'right'))
}

/**
 * `covered` while something else than a window lies over the picture, as an app does on a phone. `still` while it shall stand
 * still for a moment, and `rests` while it shall not move at all, nor ask the device for anything.
 */
export const useCovered = create<{ covered: boolean; still: boolean; rests: boolean }>(() => ({ covered: false, still: false, rests: false }))

/** What a picture that rests shows, for an app that knows it already. It asks the device for nothing. */
export const useSeen = create<{ seen: { levels: Levels; degrees: number | null } | null }>(() => ({ seen: null }))

// ---- what the device says

const EVERY = 5
const TRY_AGAIN = 15_000
/** What covers the picture on a phone often goes away again soon. Until then it reads on, as a new start costs the device more. */
const SOON = 10_000
/** Enough to know if the processor was busy for long. */
const KEEP = 20

/** Tells about the device until the function it gives back is called. */
function follow(device: string, onSeen: (now: Observed) => void): () => void {
  let over = false
  let watch = 0
  let retry: ReturnType<typeof setTimeout> | undefined
  const start = () => {
    let text = ''
    let seen: Observed | null = null
    const mine = (watch = newWatch())
    backend.watchTool({ id: device, as: null }, mine, 'pulse', [String(EVERY)], (more) => {
      if (over) return backend.stopWatch(mine) // it may have been too early the first time
      text += more
      const ends = text.lastIndexOf('@end\n')
      if (ends < 0) return
      for (const reading of text.slice(0, ends).split('@end\n')) {
        const now = observe(seen, reading)
        seen = { ...now, samples: now.samples.slice(-KEEP) }
      }
      text = text.slice(ends + 5)
      onSeen(seen!)
    }).catch((e) => {
      if (!over && toSshError(e).kind !== 'stopped') retry = setTimeout(start, TRY_AGAIN)
    })
  }
  start()
  return () => {
    over = true
    clearTimeout(retry)
    backend.stopWatch(watch)
  }
}

// ---- the drawing

/**
 * Pictures in a second, when all is calm and when much moves. A browser would paint 60 or 120, and each one costs power,
 * since it draws the whole landscape anew. Slow things look the same with few.
 */
const FEW = 8
const MANY = 24

/**
 * How fast each animation of a drawing runs, by its name, and when nobody sees it. `of` is the level of the group it is in,
 * which the drawing names with `data-of`.
 */
export type Paces = Record<string, { rate: (l: Levels, of: number) => number; hidden?: (l: Levels, of: number) => boolean }>

/** Moves the drawing towards `to`. The CSS animations stand still by themselves, and this sets the time of each. */
function mover(svg: SVGSVGElement, paces: Paces, start = CALM) {
  const now = { ...start }
  let to = start
  // Each change of a level makes the browser look at the whole drawing again, so only one that somebody can see gets there.
  const drawn = {} as Levels
  const draw = (k: keyof Levels) => { drawn[k] = now[k]; svg.style.setProperty(`--${k}`, now[k].toFixed(3)) }
  const show = () => { (Object.keys(now) as (keyof Levels)[]).forEach(draw); for (const one of all) see(one) }
  const all = svg.getAnimations({ subtree: true }).flatMap((a) => {
    const pace = paces[(a as CSSAnimation).animationName]
    const of = ((a.effect as KeyframeEffect).target!.closest('[data-of]') as SVGElement | null)?.dataset.of as keyof Levels | undefined
    return pace ? [{ a, pace, of, time: 0, gone: false }] : []
  })
  /** Tells if somebody can see it. What nobody sees costs nothing to draw either. */
  const see = (one: (typeof all)[number]) => {
    const gone = one.pace.hidden?.(now, one.of ? now[one.of] : 0) ?? false
    if (gone !== one.gone) ((one.a.effect as KeyframeEffect).target as SVGElement).style.visibility = (one.gone = gone) ? 'hidden' : ''
    return !gone
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  let last = 0
  const next = () => {
    const most = Math.max(now.cpu - 0.3, now.lava, now.read, now.write, now.down, now.up, now.swap, now.gpu, ...(Object.keys(now) as (keyof Levels)[]).map((k) => Math.abs(to[k] - now[k]) * 3))
    timer = setTimeout(step, 1000 / (FEW + (MANY - FEW) * part(most * 1.5)))
  }
  const step = () => {
    next()
    const passed = Math.min(200, performance.now() - last)
    last = performance.now()
    const soon = 1 - Math.exp(-passed / 800)
    for (const k of Object.keys(now) as (keyof Levels)[]) {
      // Lava takes 8 seconds to run down, and 25 to cool. So do waves and the alarm.
      const change = k === 'lava' ? Math.max(-passed / 25_000, Math.min(passed / 8000, to.lava - now.lava)) : (to[k] - now[k]) * soon
      if (Math.abs(to[k] - now[k]) < 0.004) now[k] = to[k]
      else now[k] += change
      if (Math.abs(now[k] - drawn[k]) > 0.012 || (now[k] === to[k] && drawn[k] !== to[k] && Math.abs(to[k] - drawn[k]) > 0.004)) draw(k)
    }
    for (const one of all) {
      if (see(one)) one.a.currentTime = one.time += passed * one.pace.rate(now, one.of ? now[one.of] : 0)
    }
  }
  show()
  return {
    aim(levels: Levels, atOnce: boolean) {
      to = levels
      if (atOnce) { Object.assign(now, to); show() }
    },
    run(on: boolean) {
      if (on === (timer !== undefined)) return
      clearTimeout(timer)
      timer = undefined
      last = performance.now()
      if (on) next()
    },
  }
}

/** Lets the small picture in the settings move, with the levels its styles give it. Nothing asks the device for this. */
export function preview(svg: SVGSVGElement, paces: Paces): (on: boolean) => void {
  const styles = getComputedStyle(svg)
  const levels = Object.fromEntries(Object.keys(CALM).map((k) => [k, Number(styles.getPropertyValue(`--${k}`))])) as unknown as Levels
  return mover(svg, paces, levels).run
}

/** Tells a drawing how hot the processor is, for those that show it. Null when nobody knows. */
export type OnDegrees = (svg: SVGSVGElement, degrees: number | null) => void

/** Lets the drawing follow the device, until the function it gives back is called. */
export function bringToLife(svg: SVGSVGElement, paces: Paces, onDegrees?: OnDegrees): () => void {
  const moves = mover(svg, paces)
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  let following: string | null = null
  let stop: (() => void) | null = null
  let device: string | null = null
  let ending: ReturnType<typeof setTimeout> | undefined
  onDegrees?.(svg, null)
  const aim = (levels: Levels) => moves.aim(levels, calm.matches)
  const hear = (now: Observed) => {
    const levels = levelsOf(now)
    if (!levels) return
    aim(levels)
    onDegrees?.(svg, now.samples.at(-1)!.temperature)
  }
  const end = () => { stop?.(); stop = following = null; ending = undefined }
  let shown: ReturnType<typeof useSeen.getState>['seen'] = null
  const look = () => {
    const seen = useCovered.getState().rests && device ? useSeen.getState().seen : null
    if (seen && seen !== shown) { moves.aim(seen.levels, true); onDegrees?.(svg, seen.degrees) }
    shown = seen
  }
  const check = () => {
    const app = useApp.getState()
    const monitor = useMonitor.getState()
    const here = app.info && app.live && !app.away ? (app.device?.id ?? null) : null
    const { covered, still, rests } = useCovered.getState()
    const open = !rests && !document.hidden && !isResting() && !covers(app.windows)
    svg.classList.toggle('gone', !here)
    if (device !== here) { aim(CALM); onDegrees?.(svg, null) }
    device = here
    moves.run(!!here && open && !covered && !calm.matches && !still)
    // While the System Monitor reads, its readings are enough.
    const may = here && open && !monitor.live ? here : null
    const wanted = covered && may !== following ? null : may
    if (wanted !== following) {
      stop?.()
      stop = wanted ? follow(wanted, hear) : null
      following = wanted
    }
    if (covered && following) ending ??= setTimeout(end, SOON)
    else { clearTimeout(ending); ending = undefined }
    if (here && !rests && monitor.live && monitor.now) hear(monitor.now)
    look()
  }
  check()
  const ends = [useApp.subscribe(check), useMonitor.subscribe(check), useCovered.subscribe(check), useSeen.subscribe(look)]
  const listen = (on: EventTarget, name: string) => { on.addEventListener(name, check); ends.push(() => on.removeEventListener(name, check)) }
  listen(document, 'visibilitychange'); listen(window, 'focus'); listen(window, 'blur'); listen(calm, 'change')
  return () => {
    ends.forEach((e) => e())
    clearTimeout(ending)
    end()
    moves.run(false)
  }
}
