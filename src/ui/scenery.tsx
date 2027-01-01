/** What the towns share, see Baku.tsx and Munich.tsx: trees, clouds, houses and light on water. Each colour is a variable of the drawing, so the styles turn day into night. */
import type { ReactNode } from 'react'
import { fixed, many, own, some } from './Living'

export const paint = (name: string) => `var(--${name})`
/** One text from many parts, as a path takes it. */
export const parts = (n: number, make: (i: number) => string) => many(n, make).join('')
export const At = ({ x, y, s = 1, children }: { x: number; y: number; s?: number | string; children: ReactNode }) => <g transform={`translate(${x} ${y}) scale(${s})`}>{children}</g>
/** Dots as one path. With a round cap, a line without a length is a dot. */
export const dots = (at: readonly (readonly [number, number])[]) => at.map(([x, y]) => `M${fixed(x)} ${fixed(y)}h0`).join('')
export const box = (x: number, y: number, w: number, h: number) => `M${fixed(x)} ${fixed(y)}h${fixed(w)}v${fixed(h)}h${fixed(-w)}z`

/** Small stars and larger ones. */
export const Stars = ({ n, w, h }: { n: number; w: number; h: number }) => {
  const sky = many(n, (i) => [some(i) * w, some(i, 2) * h] as const)
  return <g fill="none" stroke="#fff" strokeLinecap="round"><path d={dots(sky.filter((_, i) => i % 3))} strokeWidth="2.2" opacity=".55" />{[0, 1].map((n) => <path key={n} className="town-twinkle" style={own({}, n * 2.4)} d={dots(sky.filter((_, i) => i % 6 === n * 3))} strokeWidth="3.8" />)}</g>
}
export const Cloud = ({ x, y, s, o = 0.8 }: { x: number; y: number; s: number; o?: number }) => <At x={x} y={y} s={s}><path className="town-drift" d="M0 40c0-24 26-34 46-26 10-34 66-40 84-8 26-12 62 2 62 34z" fill="#fff" opacity={o} /></At>
export const Veil = ({ d }: { d: string }) => <path d={d} fill="#ffd0b0" opacity=".45" />

/** Light on water: short lines that get wider and fainter towards us. */
export const Gleam = ({ x, y, w, h, fill, seed, n = 12, o = 0.7 }: { x: number; y: number; w: number; h: number; fill: string; seed: number; n?: number; o?: number }) => (
  <g className="town-shine" stroke={fill} strokeLinecap="round">{many(n, (i) => {
    const t = (i + 0.4) / n
    const long = w * (0.35 + some(i, seed) * 0.75) * (0.6 + t * 0.6)
    const middle = x + (some(i, seed + 9) - 0.5) * w * 0.35
    return <path key={i} d={`M${fixed(middle - long / 2)} ${fixed(y + h * t ** 1.25)}h${fixed(long)}`} strokeWidth={fixed(2 + t * 3.5)} opacity={(o * (1 - t * 0.7)).toFixed(2)} />
  })}</g>
)

/** A row of plain houses, with some windows lit. */
export function Blocks({ seed, from, to, base, low, high, fill, lit, chance = 0.35, wide = [26, 58], size = 1 }: { seed: number; from: number; to: number; base: number; low: number; high: number; fill: string; lit: string; chance?: number; wide?: [number, number]; size?: number }) {
  let walls = '', windows = ''
  for (let x = from, i = 0; x < to; i++) {
    const w = wide[0] + some(i, seed) * (wide[1] - wide[0])
    const h = low + some(i, seed + 3) ** 1.6 * (high - low)
    walls += box(x, base - h, w, h)
    if (some(i, seed + 5) > 0.7) walls += box(x + w * 0.4, base - h - 14, 3, 14)
    for (let a = 6 * size; a < w - 6 * size; a += 9 * size) for (let b = 9 * size; b < h - 8; b += 12 * size) if (some(a * 3.1 + b * 1.7 + i * 13, seed) < chance) windows += box(x + a, base - h + b, 4 * size, 5 * size)
    x += w + (some(i, seed + 7) > 0.75 ? 5 : 0)
  }
  return <><path d={walls} fill={fill} /><path d={windows} fill={lit} opacity=".85" /></>
}

export type Spot = readonly [x: number, y: number, size: number]
export const Bush = ({ at: [x, y, s], fill, side }: { at: Spot; fill: string; side?: string }) => (
  <At x={x} y={y} s={s}><path d="M-90 0C-104-40-70-66-44-58-40-100 20-110 34-72 66-90 104-50 88 0z" fill={fill} />{side && <path d="M10 0C20-30 50-50 88-40 94-26 94-12 88 0z" fill={side} opacity=".5" />}</At>
)
export const Bushes = ({ at, side }: { at: readonly Spot[]; side?: string }) => at.map((spot, i) => <Bush key={`${spot}`} at={spot} fill={paint(`tree${1 + (i % 2)}`)} side={side} />)
export const Trees = ({ at }: { at: readonly Spot[] }) => at.map(([x, y, s], i) => (
  <At key={`${x}-${y}`} x={x} y={y} s={s}><path d="M-5 0L-4-60H4L5 0z" fill={paint('trunk')} /><path d="M-46-60C-64-92-40-122-22-118-16-150 30-150 32-118 58-118 62-78 42-60 20-48-26-48-46-60z" fill={paint(`tree${1 + (i % 2)}`)} /></At>
))
export const Gull = ({ at: [x, y, s] }: { at: Spot }) => <At x={x} y={y} s={s}><g className="town-glide" style={own({}, x % 7)}><path className="town-flap" style={own({}, x % 3)} d="M-20-7Q-9-13 0 0 9-13 20-7" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" /></g></At>
/** They go up when the processor is busy for long. */
export const Fireworks = ({ spots }: { spots: readonly (readonly [number, number, number, string])[] }) => <g className="town-fireworks">{spots.map(([x, y, s, fill], n) => <At key={x} x={x} y={y} s={s}><g className="town-burst" style={own({}, n * 1.1)} stroke={fill} strokeLinecap="round"><path d={parts(14, (i) => { const a = i / 14 * Math.PI * 2; return `M${fixed(Math.cos(a) * 34)} ${fixed(Math.sin(a) * 34)}L${fixed(Math.cos(a) * 78)} ${fixed(Math.sin(a) * 78)}` })} strokeWidth="4" /><path d={parts(14, (i) => { const a = (i + .5) / 14 * Math.PI * 2; return `M${fixed(Math.cos(a) * 62)} ${fixed(Math.sin(a) * 62)}h0` })} stroke="#fff3c4" strokeWidth="7" /></g></At>)}</g>
