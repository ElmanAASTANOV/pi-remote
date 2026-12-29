/**
 * The living side of the wallpaper Volcano, which shows what the device does right now: reads it, and moves the drawing in
 * ui/Volcano.tsx. The volcano is the processor and its heat, the lake is memory, the river and the dam are the disk, and
 * the wind is the network.
 */
import { backend, newWatch, toSshError } from './backend'
import { useMonitor } from './monitor'
import { observe, type Observed } from './probe/monitor'
import { isResting } from './rest'
import { useApp, type Win } from './store'

/** How strong each part of the picture is, from 0 to 1. Each is a CSS variable of the drawing. */
export interface Levels {
  /** Smoke and sparks. */
  cpu: number
  /** The glow, and a red sky. */
  heat: number
  lava: number
  /** The dam opens. */
  read: number
  /** The river runs into the lake. */
  write: number
  /** Wind close by. */
  down: number
  /** Wind far away. */
  up: number
  /** How full the lake is. */
  mem: number
  /** The lake runs over the dam. */
  swap: number
}

export const CALM: Levels = { cpu: 0.04, heat: 0, lava: 0, read: 0, write: 0, down: 0, up: 0, mem: 0.25, swap: 0 }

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
  }
}

/** No one can see the desktop behind these windows. */
export const covers = (windows: Pick<Win, 'minimized' | 'zoomed' | 'half'>[]) => {
  const shown = windows.filter((w) => !w.minimized)
  return shown.some((w) => w.zoomed) || (shown.some((w) => w.half === 'left') && shown.some((w) => w.half === 'right'))
}

// ---- what the device says

const EVERY = 5
const TRY_AGAIN = 15_000
/** Enough to know if the processor was busy for long. */
const KEEP = 20

/** Tells about the device until the function it gives back is called. */
function follow(device: string, onLevels: (to: Levels) => void): () => void {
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
      const levels = levelsOf(seen!)
      if (levels) onLevels(levels)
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

/** How fast an animation of the drawing runs, and when nobody sees it. By its name, then by the group it is in. */
const PACE: Record<string, { rate: (l: Levels, wind: number, water: number) => number; hidden?: (l: Levels, wind: number, water: number) => boolean }> = {
  'vo-rise': { rate: (l) => 0.55 + l.cpu * 1.4 },
  'vo-spark': { rate: (l) => 0.7 + l.cpu * 0.6, hidden: (l) => l.cpu < 0.55 },
  'vo-drift': { rate: (l) => 0.35 + l.up ** 2 * 7 },
  'vo-flow': { rate: (_, __, water) => 0.4 + water * 3.4, hidden: (_, __, water) => water < 0.02 },
  'vo-bubble': { rate: () => 1, hidden: (_, __, water) => water < 0.07 },
  'vo-shine': { rate: () => 1 },
  'vo-sway': { rate: (_, wind) => 0.5 + wind ** 2 * 2.4 },
  'vo-gust': { rate: (_, wind) => 0.5 + wind ** 2 * 1.3, hidden: (_, wind) => wind < 0.12 },
  'vo-come': { rate: (_, wind) => 0.4 + wind ** 2 * 1.1, hidden: (_, wind) => wind < 0.12 },
  'vo-leave': { rate: (_, wind) => 0.4 + wind ** 2 * 1.1, hidden: (_, wind) => wind < 0.12 },
  'vo-turn': { rate: () => 1, hidden: (_, wind) => wind < 0.12 },
}
const WIND: [string, (l: Levels) => number][] = [['.vo-near', (l) => l.down], ['.vo-away', (l) => l.up]]
const WATER: [string, (l: Levels) => number][] = [['.vo-in', (l) => l.write], ['.vo-out', (l) => l.read], ['.vo-over', (l) => l.swap]]

/** Moves the drawing towards `to`. The CSS animations stand still by themselves, and this sets the time of each. */
function mover(svg: SVGSVGElement) {
  const now = { ...CALM }
  let to = CALM
  const show = () => (Object.keys(now) as (keyof Levels)[]).forEach((k) => svg.style.setProperty(`--${k}`, now[k].toFixed(3)))
  const all = svg.getAnimations({ subtree: true }).flatMap((a) => {
    const at = (a.effect as KeyframeEffect).target!
    const pace = PACE[(a as CSSAnimation).animationName]
    const level = (of: typeof WIND) => of.find(([group]) => at.closest(group))?.[1] ?? (() => 0)
    return pace ? [{ a, pace, wind: level(WIND), water: level(WATER), time: 0 }] : []
  })
  let timer: ReturnType<typeof setTimeout> | undefined
  let last = 0
  const next = () => {
    const most = Math.max(now.cpu - 0.3, now.lava, now.read, now.write, now.down, now.up, now.swap, ...(Object.keys(now) as (keyof Levels)[]).map((k) => Math.abs(to[k] - now[k]) * 3))
    timer = setTimeout(step, 1000 / (FEW + (MANY - FEW) * part(most * 1.5)))
  }
  const step = () => {
    next()
    const passed = Math.min(200, performance.now() - last)
    last = performance.now()
    const soon = 1 - Math.exp(-passed / 800)
    for (const k of Object.keys(now) as (keyof Levels)[]) {
      // Lava takes 8 seconds to run down, and 25 to cool.
      const change = k === 'lava' ? Math.max(-passed / 25_000, Math.min(passed / 8000, to.lava - now.lava)) : (to[k] - now[k]) * soon
      if (Math.abs(to[k] - now[k]) < 0.0005) continue
      now[k] += change
      svg.style.setProperty(`--${k}`, now[k].toFixed(3))
    }
    for (const one of all) {
      const [wind, water] = [one.wind(now), one.water(now)]
      if (one.pace.hidden?.(now, wind, water)) continue
      one.a.currentTime = one.time += passed * one.pace.rate(now, wind, water)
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

/** Lets the drawing follow the device, until the function it gives back is called. */
export function bringToLife(svg: SVGSVGElement): () => void {
  const moves = mover(svg)
  const calm = matchMedia('(prefers-reduced-motion: reduce)')
  let following: string | null = null
  let stop: (() => void) | null = null
  let device: string | null = null
  const aim = (levels: Levels) => moves.aim(levels, calm.matches)
  const check = () => {
    const app = useApp.getState()
    const monitor = useMonitor.getState()
    const here = app.info && app.live && !app.away ? (app.device?.id ?? null) : null
    const seen = !document.hidden && !isResting() && !covers(app.windows)
    svg.classList.toggle('vo-gone', !here)
    if (device !== here) aim(CALM)
    device = here
    moves.run(!!here && seen && !calm.matches)
    // While the System Monitor reads, its readings are enough.
    const wanted = here && seen && !monitor.live ? here : null
    if (wanted !== following) {
      stop?.()
      stop = wanted ? follow(wanted, aim) : null
      following = wanted
    }
    const levels = here && monitor.live && monitor.now ? levelsOf(monitor.now) : null
    if (levels) aim(levels)
  }
  check()
  const ends = [useApp.subscribe(check), useMonitor.subscribe(check)]
  const listen = (on: EventTarget, name: string) => { on.addEventListener(name, check); ends.push(() => on.removeEventListener(name, check)) }
  listen(document, 'visibilitychange'); listen(window, 'focus'); listen(window, 'blur'); listen(calm, 'change')
  return () => {
    ends.forEach((end) => end())
    stop?.()
    moves.run(false)
  }
}
