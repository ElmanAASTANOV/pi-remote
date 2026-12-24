/** Which model to draw for a device, and what it is made of. Places come from the printed drawings of the boards, made simpler. */
import { circle, rect, rounded, Shapes, TO_FRONT, type Color } from './shapes'

export type BoardKind =
  | 'zero' | 'zeroW' | 'zero2' | 'aOld' | 'bOld' | 'aPlus' | 'bPlus' | 'two' | 'three' | 'threeA' | 'threePlus' | 'four' | 'five'
  | 'keyboard' | 'moduleOld' | 'module' | 'other' | 'server'

/** The device names its own model, such as "Raspberry Pi Zero 2 W Rev 1.0". A PC or a virtual machine names none. */
export function kindOf(model: string | null): BoardKind {
  if (!model?.trim()) return 'server'
  const m = /raspberry pi\s*(.*)/i.exec(model)?.[1]?.toLowerCase()
  if (m === undefined) return /\b(board|pi|rock|jetson|beagle|odroid|nano|pine|cubie|tinker|radxa|lichee|visionfive|starfive)/i.test(model) ? 'other' : 'server'
  if (/^zero 2/.test(m)) return 'zero2'
  if (/^zero w/.test(m)) return 'zeroW'
  if (/^zero/.test(m)) return 'zero'
  if (/^(400|500)/.test(m)) return 'keyboard'
  if (/^compute module/.test(m)) return /module [45]/.test(m) ? 'module' : 'moduleOld'
  if (/^5/.test(m)) return 'five'
  if (/^4/.test(m)) return 'four'
  if (/^3 model a/.test(m)) return 'threeA'
  if (/^3 model b\s*(plus|\+)/.test(m)) return 'threePlus'
  if (/^3/.test(m)) return 'three'
  if (/^2/.test(m)) return 'two'
  if (/^(model )?a\s*(plus|\+)/.test(m)) return 'aPlus'
  if (/^(model )?b\s*(plus|\+)/.test(m)) return 'bPlus'
  if (/^(model )?a\b/.test(m)) return 'aOld'
  if (/^(model )?b\b/.test(m)) return 'bOld'
  return 'other'
}

/** "Raspberry Pi Zero 2 W Rev 1.0" without the revision. */
export const shortModel = (model: string) => model.replace(/\s+Rev\s+[\d.]+$/i, '').trim()

export interface Print { text: string; x: number; y: number; size: number; up?: boolean }
export interface Model {
  shapes: Shapes
  width: number
  depth: number
  height: number
  /** Where the lids of the board end and the parts on it begin, so only parts throw a shadow. */
  boardEnd: number
  /** The top of the board with its corner radius, or null for a device in a case. */
  board: { top: number; radius: number; color: Color; prints: Print[] } | null
}

// The colours of the real parts. render.ts fades them.
const GREEN: Color = [0.05, 0.34, 0.17]
const NAVY: Color = [0.07, 0.17, 0.33]
const BLACK: Color = [0.075, 0.078, 0.088]
const DARK: Color = [0.03, 0.032, 0.038]
const METAL: Color = [0.64, 0.65, 0.67]
const LID: Color = [0.6, 0.61, 0.63]
const GOLD: Color = [0.88, 0.68, 0.28]
const CREAM: Color = [0.86, 0.84, 0.77]
const WHITE: Color = [0.9, 0.9, 0.9]
const BLUE: Color = [0.08, 0.34, 0.8]
const TAN: Color = [0.55, 0.42, 0.29]
const RED_LIGHT: Color = [1, 0.2, 0.14]
const GREEN_LIGHT: Color = [0.25, 1, 0.35]
const shell = { shine: 0.9, bevel: 0.35 }

/** The same "random" numbers for the same board each time. */
export function dice(seed: number) {
  let n = seed
  return () => {
    n = (n * 1103515245 + 12345) & 0x7fffffff
    return n / 0x7fffffff
  }
}

const TOP = 1.4

/** A bare board with the parts that most of them share. */
class Board {
  s = new Shapes()
  taken: { x: number; y: number; w: number; d: number }[] = []
  prints: Print[] = []
  boardEnd: number
  readonly w: number
  readonly d: number
  readonly color: Color
  readonly radius: number
  constructor(w: number, d: number, color = GREEN, radius = 3) {
    ;[this.w, this.d, this.color, this.radius] = [w, d, color, radius]
    this.s.prism(rounded(w / 2, d / 2, w, d, radius), 0, TOP, color, { shine: 0.35, bevel: 0.15 })
    this.boardEnd = this.s.count
  }

  /** Keeps the small parts away from here. */
  keep(x: number, y: number, w: number, d: number) {
    this.taken.push({ x, y, w, d })
  }
  part(x: number, y: number, w: number, d: number, h: number, color: Color, look?: Parameters<Shapes['box']>[7]) {
    this.keep(x, y, w, d)
    this.s.box(x, y, TOP, w, d, h, color, look)
  }
  holes(...all: [number, number][]) {
    for (const [x, y] of all) {
      this.keep(x, y, 7, 7)
      this.s.prism(circle(x, y, 3), TOP, TOP + 0.05, GOLD, { shine: 0.8 })
      this.s.prism(circle(x, y, 1.4), TOP, TOP + 0.09, DARK, { shine: 0 })
    }
  }
  /** 2 rows of contacts along the back: pins on a black strip, or only the gold rings to solder pins to. */
  contacts(x: number, y: number, n: number, pins: boolean) {
    this.keep(x, y, n * 2.54 + 1, 6)
    if (pins) this.s.box(x, y, TOP, n * 2.54, 5, 2.5, BLACK, { shine: 0.3, bevel: 0.2 })
    for (let i = 0; i < n * 2; i++) {
      const px = x + (Math.floor(i / 2) - (n - 1) / 2) * 2.54, py = y + ((i % 2) - 0.5) * 2.54
      if (pins) this.s.box(px, py, TOP + 2.5, 0.64, 0.64, 6, GOLD, { shine: 0.9 })
      else {
        this.s.prism(i ? circle(px, py, 0.95, 12) : rect(px, py, 1.8, 1.8), TOP, TOP + 0.06, GOLD, { shine: 0.9 })
        this.s.prism(circle(px, py, 0.5, 10), TOP, TOP + 0.1, DARK, { shine: 0 })
      }
    }
  }
  chip(x: number, y: number, w: number, d = w, h = 1.1) {
    this.part(x, y, w, d, h, BLACK, { shine: 0.42, bevel: 0.2 })
    this.s.prism(circle(x - w / 2 + 1.2, y + d / 2 - 1.2, 0.4, 10), TOP + h, TOP + h + 0.03, [0.3, 0.3, 0.32], { shine: 0.1 })
  }
  /** A processor with a metal lid. */
  lidded(x: number, y: number, w: number) {
    this.part(x, y, w, w, 0.7, BLACK, { shine: 0.3 })
    this.s.prism(rounded(x, y, w - 1.6, w - 1.6, 1), TOP + 0.7, TOP + 2.2, LID, { shine: 0.85, bevel: 0.35 })
  }
  shield(x: number, y: number, w: number, d: number) {
    this.part(x, y, w, d, 1.6, METAL, { shine: 0.85, bevel: 0.3 })
  }
  /** A socket that opens to the front edge. */
  front(x: number, w: number, d: number, h: number, inside: Color, out = 0.8) {
    const y = d / 2 - out
    this.part(x, y, w, d, h, METAL, shell)
    this.s.onFront(x, -out, TOP + h / 2, w - 1.1, h - 1, 0.03, DARK, { shine: 0 })
    this.s.onFront(x, -out, TOP + h / 2, w - 2.6, Math.max(0.5, h * 0.2), 0.06, inside, { shine: 0.2 })
  }
  audio(x: number) {
    this.part(x, 5.8, 7, 12, 6, BLACK, { shine: 0.3, bevel: 0.3 })
    this.s.prism(circle(x, TOP + 3, 2.9), 0, 2.6, BLACK, { shine: 0.35, smooth: true }, TO_FRONT)
    this.s.prism(circle(x, TOP + 3, 1.7), 0, 2.65, DARK, { shine: 0 }, TO_FRONT)
  }
  /** One or two USB sockets above each other at the right edge. */
  usb(y: number, inside: Color, two = true) {
    const [w, h] = [17.4, two ? 15.6 : 7]
    const x = this.w + 2.4 - w / 2
    this.part(x, y, w, 13.4, h, METAL, shell)
    for (const z of two ? [4.2, 11.4] : [3.5]) {
      this.s.onRight(this.w + 2.4, y, TOP + z, 11.8, 4.8, 0.05, DARK, { shine: 0 })
      this.s.onRight(this.w + 2.4, y, TOP + z + 1, 10, 1.7, 0.12, inside, { shine: 0.2 })
    }
  }
  network(y: number) {
    this.part(this.w + 2 - 10.6, y, 21.2, 15.9, 13.4, METAL, shell)
    this.s.onRight(this.w + 2, y, TOP + 6.2, 11.6, 8, 0.05, DARK, { shine: 0 })
    this.s.onRight(this.w + 2, y, TOP + 10.6, 5, 2, 0.06, DARK, { shine: 0 })
    for (let i = 0; i < 8; i++) this.s.onRight(this.w + 2, y - 3.6 + i * 1.02, TOP + 3.4, 0.45, 2, 0.1, GOLD, { shine: 0.8 })
    this.s.onRight(this.w + 2, y - 6.2, TOP + 12, 2, 1.3, 0.08, [0.95, 0.75, 0.2], { shine: 0.2 })
    this.s.onRight(this.w + 2, y + 6.2, TOP + 12, 2, 1.3, 0.08, [0.3, 0.85, 0.4], { shine: 0.2 })
  }
  /** A socket for a flat cable: a pale body with a dark clip. */
  ribbon(x: number, y: number, w: number, d: number, h: number) {
    this.part(x, y, w, d, h, CREAM, { shine: 0.2, bevel: 0.2 })
    const along = d > w
    this.s.box(x + (along ? w * 0.28 : 0), y + (along ? 0 : d * 0.28), TOP, along ? w * 0.5 : w + 0.8, along ? d + 0.8 : d * 0.5, h + 0.25, BLACK, { shine: 0.3, bevel: 0.15 })
  }
  /** The memory card, in a slot at the left edge. On most boards the slot is below. */
  card(y: number, below: boolean) {
    const z = below ? -1.6 : TOP
    if (below) this.s.box(7, y, z, 13, 12.4, 1.55, METAL, { shine: 0.8 })
    else this.part(8, y, 13, 14, 1.5, METAL, { shine: 0.88, bevel: 0.25 })
    this.s.box(0.4, y, z + 0.35, 5.6, 10.8, 0.8, BLACK, { shine: 0.4 })
  }
  can(x: number, y: number, r: number, h: number) {
    this.keep(x, y, r * 2 + 1, r * 2 + 1)
    this.s.box(x, y, TOP, r * 2.1, r * 2.1, 0.7, BLACK)
    this.s.prism(circle(x, y, r), TOP + 0.7, TOP + h, METAL, { shine: 0.85, smooth: true, bevel: 0.3 })
  }
  print(text: string, x: number, y: number, size: number, up = false) {
    this.keep(x, y, ...((up ? [size, text.length * size * 0.56] : [text.length * size * 0.56, size]) as [number, number]))
    this.prints.push({ text, x, y, size, up })
  }
  lights(...at: [number, number, 'power' | 'activity'][]) {
    for (const [x, y, what] of at) {
      this.keep(x, y, 3, 3)
      this.s.box(x, y, TOP, 1.5, 0.9, 0.6, what === 'power' ? RED_LIGHT : GREEN_LIGHT)
    }
  }
  /** Fills free places with the tiny parts that make a board look real. */
  crumbs(n: number, seed: number) {
    const next = dice(seed)
    for (let tries = 0, done = 0; done < n && tries < n * 12; tries++) {
      const [x, y] = [2.5 + next() * (this.w - 5), 2.5 + next() * (this.d - 5)]
      const lies = next() > 0.5, kind = next()
      const [l, t] = kind > 0.92 ? [3, 3] : kind > 0.8 ? [2, 1.25] : [1.1, 0.6]
      const [w, d] = lies ? [l, t] : [t, l]
      if (this.taken.some((p) => Math.abs(p.x - x) < (p.w + w) / 2 + 0.4 && Math.abs(p.y - y) < (p.d + d) / 2 + 0.4)) continue
      done++
      this.keep(x, y, w, d)
      if (kind > 0.92) this.s.box(x, y, TOP, w, d, 1.1, [0.22, 0.22, 0.24], { shine: 0.3, bevel: 0.2 })
      else {
        this.s.box(x, y, TOP, w, d, t * 0.6, METAL, { shine: 0.7 })
        this.s.box(x, y, TOP, lies ? w * 0.55 : w * 1.02, lies ? d * 1.02 : d * 0.55, t * 0.62, kind > 0.45 ? TAN : BLACK, { shine: 0.2 })
      }
    }
  }
  done(height = 17): Model {
    return { shapes: this.s, width: this.w, depth: this.d, height, boardEnd: this.boardEnd, board: { top: TOP, radius: this.radius, color: this.color, prints: this.prints } }
  }
}

function zero(kind: 'zero' | 'zeroW' | 'zero2'): Model {
  const b = new Board(65, 30)
  b.holes([3.5, 3.5], [61.5, 3.5], [3.5, 26.5], [61.5, 26.5])
  b.contacts(32.5, 26.5, 20, false)
  b.front(12.4, 11.2, 7.6, 3.3, BLACK)
  b.front(41.4, 7.8, 5.4, 2.7, BLACK)
  b.front(54, 7.8, 5.4, 2.7, BLACK)
  b.card(16.2, false)
  b.ribbon(62.6, 15, 4, 16.5, 1.3)
  if (kind === 'zero2') {
    b.chip(26.5, 14.4, 12.6, 12.6, 1.2)
    b.shield(43, 14.6, 10.5, 9)
  } else {
    b.chip(26.5, 14.4, 12, 12, 1.3)
    if (kind === 'zeroW') b.chip(44, 14.5, 5, 3.4, 0.8)
  }
  b.chip(33.5, 4.6, 4, 4, 0.8)
  b.lights([58.5, 9.2, 'activity'])
  b.print(kind === 'zero2' ? 'Raspberry Pi Zero 2 W' : kind === 'zeroW' ? 'Raspberry Pi Zero W' : 'Raspberry Pi Zero', 46.5, 22.3, 1.75)
  b.print('HDMI', 12.4, 8.6, 1.3)
  b.print('USB', 41.4, 6.6, 1.3)
  b.print('PWR', 54, 6.6, 1.3)
  b.crumbs(46, 11)
  return b.done(5)
}

interface Full { name: string; short?: boolean; lid?: boolean; radio?: 'chip' | 'shield'; generic?: boolean }
/** The board with the size of a bank card, as it was from the B+ to the 3 B+. */
function full({ name, short, lid, radio, generic }: Full): Model {
  const b = new Board(short ? 65 : 85, 56, generic ? NAVY : GREEN)
  b.holes([3.5, 3.5], [61.5, 3.5], [3.5, 52.5], [61.5, 52.5])
  b.contacts(32.5, 52.5, 20, true)
  b.front(10.6, 7.8, 5.6, 2.8, BLACK)
  b.front(32, 15, 11.6, 5.8, BLACK, 1.4)
  b.audio(53.5)
  b.card(28, true)
  b.ribbon(3.6, 28, 3, 22, 5.2)
  b.ribbon(45, 11.8, 3, 22, 5.2)
  if (lid) b.lidded(25.5, 32.5, 15)
  else b.chip(25.5, 32.5, 14, 14, 1.2)
  if (short) b.usb(31.4, WHITE, false)
  else {
    b.network(10.4)
    b.usb(29, WHITE)
    b.usb(47, WHITE)
    b.chip(57, 31, 9, 9, 0.9)
  }
  if (radio === 'shield') b.shield(12, 42.6, 11.5, 9)
  if (radio === 'chip') b.chip(11.5, 44, 5, 3.4, 0.7)
  if (!radio) b.can(5.6, 15.4, 3, 5.4)
  b.chip(12, 12.5, 5, 5, 0.9)
  b.lights([2, 9.6, 'power'], [2, 12.6, 'activity'])
  b.print(name, 38, 45.6, short ? 2 : 2.4)
  b.print('HDMI', 32, 13, 1.5)
  b.print('POWER IN', 10.6, 7.6, 1.3)
  b.crumbs(short ? 60 : 84, name.length * 7)
  return b.done()
}

function four(): Model {
  const b = new Board(85, 56)
  b.holes([3.5, 3.5], [61.5, 3.5], [3.5, 52.5], [61.5, 52.5])
  b.contacts(32.5, 52.5, 20, true)
  b.front(11.2, 9, 7.4, 3.2, BLACK)
  b.front(26, 7.2, 7.8, 3.2, BLACK)
  b.front(39.5, 7.2, 7.8, 3.2, BLACK)
  b.audio(54)
  b.card(28, true)
  b.ribbon(3.6, 28, 3, 22, 5.2)
  b.ribbon(46.5, 11.8, 3, 22, 5.2)
  b.lidded(29.5, 32, 15)
  b.chip(43.6, 33, 10, 14.5, 0.9)
  b.shield(12, 42.6, 11.5, 9)
  b.usb(9, WHITE)
  b.usb(27, BLUE)
  b.network(45.75)
  b.chip(58.4, 27, 7, 7, 0.9)
  b.chip(57, 42, 7, 7, 0.9)
  b.chip(12, 15, 6, 6, 0.9)
  b.lights([2, 8.4, 'power'], [2, 11.4, 'activity'])
  b.print('Raspberry Pi 4 Model B', 36, 45.6, 2.3)
  b.print('HDMI0', 26, 9, 1.3)
  b.print('HDMI1', 39, 9, 1.3)
  b.crumbs(90, 41)
  return b.done()
}

function five(): Model {
  const b = new Board(85, 56)
  b.holes([3.5, 3.5], [61.5, 3.5], [3.5, 52.5], [61.5, 52.5])
  b.contacts(32.5, 52.5, 20, true)
  b.front(11.2, 9, 7.4, 3.2, BLACK)
  b.front(25.8, 7.2, 7.8, 3.2, BLACK)
  b.front(39.2, 7.2, 7.8, 3.2, BLACK)
  b.ribbon(48.6, 9.6, 3.2, 14, 4)
  b.ribbon(54.6, 9.6, 3.2, 14, 4)
  b.card(28, true)
  b.ribbon(3.4, 36, 3, 13, 3)
  b.lidded(27.5, 31.5, 17)
  b.chip(43.4, 32, 10, 14.5, 0.9)
  b.shield(12.4, 45, 11, 7.6)
  b.network(10.4)
  b.usb(29.1, BLUE)
  b.usb(47, WHITE)
  b.chip(58, 30, 13, 13, 1)
  b.chip(11.4, 15.4, 6.6, 6.6, 0.9)
  b.part(62, 44.6, 4.4, 5.6, 4.6, CREAM, { shine: 0.2, bevel: 0.2 })
  b.part(1.4, 22.6, 2.8, 4, 1.8, METAL, { shine: 0.8 })
  b.s.box(-0.5, 22.6, TOP + 0.4, 1.2, 1.8, 1, WHITE)
  b.lights([1.8, 18, 'activity'])
  b.print('Raspberry Pi 5', 38, 45.4, 2.6)
  b.print('HDMI0', 25.8, 9, 1.3)
  b.print('HDMI1', 38.6, 9, 1.3)
  b.crumbs(100, 53)
  return b.done()
}

/** The first boards, with the yellow video socket and the short row of pins. */
function old(networked: boolean): Model {
  const b = new Board(85, 56, GREEN, 1)
  b.contacts(18.5, 52, 13, true)
  b.front(9.6, 7.8, 5.6, 2.8, BLACK)
  b.front(44, 15, 11.6, 5.8, BLACK, 1.4)
  b.part(47, 50, 10, 9.8, 8, [0.93, 0.78, 0.14], { shine: 0.3, bevel: 0.4 })
  b.s.prism(circle(47, TOP + 4.4, 4.1), -64, -54.5, METAL, { shine: 0.85, smooth: true }, TO_FRONT)
  b.part(64, 50, 11.5, 11, 9.4, [0.13, 0.3, 0.66], { shine: 0.3, bevel: 0.4 })
  b.ribbon(5, 28, 3, 22, 5.2)
  b.ribbon(58.5, 15.6, 3, 22, 5.2)
  b.chip(33, 29.5, 12, 12, 1.4)
  b.can(18, 12, 3.4, 6.6)
  b.usb(33, WHITE, networked)
  if (networked) {
    b.network(10.4)
    b.chip(60, 32.6, 9, 9, 0.9)
  }
  b.s.box(5, 27, -2.2, 30, 24, 2, [0.13, 0.15, 0.2], { shine: 0.4, bevel: 0.3 })
  b.lights([77, 53.4, 'power'], [73.4, 53.4, 'activity'])
  b.print(`Raspberry Pi Model ${networked ? 'B' : 'A'}`, 28, 42.8, 2.4)
  b.crumbs(70, 5)
  return b.done()
}

function computeModule(tall: boolean): Model {
  const b = tall ? new Board(55, 40, GREEN, 2) : new Board(67.6, 31, GREEN, 0.8)
  if (tall) {
    b.holes([3.5, 3.5], [51.5, 3.5], [3.5, 36.5], [51.5, 36.5])
    b.lidded(29, 21, 15)
    b.chip(43.6, 21, 9.6, 14.5, 0.9)
    b.chip(14.6, 12.6, 11, 11, 0.9)
    b.shield(14, 28.6, 12, 9)
    b.s.box(3, 20, -1.6, 4, 24, 1.6, BLACK)
    b.lights([50, 30.6, 'power'], [50, 33.6, 'activity'])
    b.print('Compute Module', 30, 35.6, 2)
  } else {
    b.chip(20, 18, 14, 14, 1.2)
    b.chip(42, 18, 12, 14, 1)
    for (let i = 0; i < 84; i++) b.s.box(3 + i * 0.74, 1.5, TOP, 0.42, 2.6, 0.06, GOLD, { shine: 0.9 })
    b.keep(33.8, 1.5, 67, 4)
    b.lights([62, 27, 'activity'])
    b.print('Compute Module', 33, 28, 2)
  }
  b.crumbs(44, 23)
  return b.done(5)
}

/** The boards that sit inside a keyboard. */
function keyboard(): Model {
  const s = new Shapes()
  const [w, d] = [286, 122]
  s.prism(rounded(w / 2, d / 2, w, d, 9), 0, 9, [0.76, 0.1, 0.3], { shine: 0.35 })
  s.prism(rounded(w / 2, d / 2, w, d, 9), 9, 19, WHITE, { shine: 0.35, bevel: 2 })
  const rows: number[][] = [
    [...Array(16).fill(1)], [...Array(13).fill(1), 2, 1], [1.5, ...Array(12).fill(1), 1.5, 1], [1.8, ...Array(11).fill(1), 2.2, 1], [1.3, ...Array(11).fill(1), 1.7, 1, 1], [1.3, 1, 1, 1.2, 5.6, 1.2, 1, 1, 1, 1, 0.7],
  ]
  rows.forEach((row, r) => {
    const unit = (w - 14) / row.reduce((a, b) => a + b, 0)
    let x = 7
    row.forEach((k) => {
      s.box(x + (k * unit) / 2, d - 13 - r * 18.4, 19, k * unit - 2.6, (r ? 18.4 : 13) - 2.6, 4, [0.95, 0.95, 0.95], { shine: 0.3, bevel: 1.4 })
      x += k * unit
    })
  })
  for (const x of [w - 26, w - 14]) s.box(x, d - 4, 19, 3, 1.6, 0.6, GREEN_LIGHT)
  return { shapes: s, width: w, depth: d, height: 24, boardEnd: s.count, board: null }
}

function server(): Model {
  const s = new Shapes()
  const [w, d, h] = [430, 330, 132]
  const [CASE, FACE, BAY]: Color[] = [[0.27, 0.29, 0.32], [0.12, 0.13, 0.15], [0.21, 0.225, 0.25]]
  s.box(w / 2, d / 2, 0, w, d, h, CASE!, { shine: 0.55, bevel: 3 })
  s.box(w / 2, d * 0.62, h, w - 30, d * 0.66, 1.2, [0.31, 0.33, 0.36], { shine: 0.55, bevel: 1 })
  for (let i = 0; i < 26; i++) s.box(40 + i * 14, 52, h, 7, 44, 0.5, DARK, { shine: 0 })
  // The front: three rows of four disks between two handles.
  s.onFront(w / 2, 0, h / 2, w + 34, h - 2, 7, FACE!, { shine: 0.4, bevel: 2 })
  for (const x of [-9, w + 9]) s.onFront(x, -7, h / 2, 9, h - 34, 12, [0.5, 0.52, 0.55], { shine: 0.85, bevel: 3 })
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 4; col++) {
      const [x, z] = [56 + col * 91, 25 + row * 41]
      s.onFront(x, -7, z, 86, 36, 3, BAY!, { shine: 0.45, bevel: 1.2 })
      for (let i = 0; i < 9; i++) s.onFront(x - 27 + i * 7, -10, z, 3.6, 24, 0.4, DARK, { shine: 0 })
      s.onFront(x + 35, -10, z, 6, 28, 3, [0.55, 0.57, 0.6], { shine: 0.8, bevel: 1.2 })
      s.onFront(x - 37, -10, z + 9, 4.5, 4.5, 1, GREEN_LIGHT)
    }
  }
  s.prism(circle(w - 13, h - 26, 8), 7, 9, METAL, { shine: 0.9, smooth: true, bevel: 0.8 }, TO_FRONT)
  s.prism(circle(w - 13, h - 26, 5), 9, 9.4, [0.35, 0.7, 1], {}, TO_FRONT)
  return { shapes: s, width: w, depth: d, height: h, boardEnd: s.count, board: null }
}

export function build(kind: BoardKind, name = ''): Model {
  switch (kind) {
    case 'zero': case 'zeroW': case 'zero2': return zero(kind)
    case 'aOld': return old(false)
    case 'bOld': return old(true)
    case 'aPlus': return full({ name: 'Raspberry Pi A+', short: true })
    case 'bPlus': return full({ name: 'Raspberry Pi B+' })
    case 'two': return full({ name: 'Raspberry Pi 2 Model B' })
    case 'three': return full({ name: 'Raspberry Pi 3 Model B', radio: 'chip' })
    case 'threeA': return full({ name: 'Raspberry Pi 3 A+', short: true, lid: true, radio: 'shield' })
    case 'threePlus': return full({ name: 'Raspberry Pi 3 Model B+', lid: true, radio: 'shield' })
    case 'four': return four()
    case 'five': return five()
    case 'keyboard': return keyboard()
    case 'module': return computeModule(true)
    case 'moduleOld': return computeModule(false)
    case 'other': return full({ name: name.slice(0, 26), generic: true, radio: 'shield' })
    case 'server': return server()
  }
}
