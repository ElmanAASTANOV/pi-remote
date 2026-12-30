/**
 * The wallpaper Motherboard: the parts of a computer and the lines between them. The processor shows its temperature, and
 * light runs along each line as fast as that line is busy. The disk and the network card are those the device has.
 */
import { memo, type CSSProperties, type ReactNode } from 'react'
import type { Paces } from '../living'
import { useApp } from '../store'
import { fixed, Living, many, own, some, type LivingProps } from './Living'

const PACES: Paces = {
  'mb-run': { rate: (_, of) => 0.35 + of * 2.2, hidden: (_, of) => of < 0.03 },
  'mb-fan': { rate: (_, of) => of * 3.4, hidden: (_, of) => of < 0.03 },
  'mb-disc': { rate: (l) => 0.35 + Math.max(l.read, l.write) * 2 },
  'mb-seek': { rate: (l) => Math.max(l.read, l.write) * 1.6, hidden: (l) => Math.max(l.read, l.write) < 0.03 },
  'mb-blink': { rate: (_, of) => 0.4 + of * 2.6, hidden: (_, of) => of < 0.03 },
  'mb-in': { rate: (_, of) => 0.4 + of, hidden: (_, of) => of < 0.03 },
  'mb-out': { rate: (_, of) => 0.4 + of, hidden: (_, of) => of < 0.03 },
  'mb-rise': { rate: (l) => 0.6 + l.heat, hidden: (l) => l.heat < 0.12 },
  'mb-pulse': { rate: () => 1, hidden: (l) => l.lava < 0.02 },
}

export type DiskShape = 'card' | 'ssd' | 'nvme' | 'hdd'
export type Cable = 'wifi' | 'cable'

// ---- the board is flat, and we look at it from above at an angle. x goes down to the right, y down to the left, z up.

type Flat = [x: number, y: number]
const COS = 0.866
const at = (x: number, y: number, z = 0): Flat => [800 + (x - y) * COS, 500 + (x + y) / 2 - z]
const point = (x: number, y: number, z = 0) => at(x, y, z).map(fixed).join(' ')
const face = (...points: [number, number, number][]) => `M${points.map((p) => point(...p)).join('L')}z`

/** What lies on the board or on top of a part, drawn as if seen from straight above. */
const Lying = ({ x, y, z = 0, children }: { x: number; y: number; z?: number; children: ReactNode }) => <g transform={`matrix(.866 .5 -.866 .5 ${at(x, y, z).map(fixed).join(' ')})`}>{children}</g>
/** What is on the side that looks down to the left. Its top left corner is at 0. */
const OnSide = ({ x, y, z, children }: { x: number; y: number; z: number; children: ReactNode }) => <g transform={`matrix(.866 .5 0 1 ${at(x, y, z).map(fixed).join(' ')})`}>{children}</g>

function Block({ x, y, z = 0, w, d, h, className }: { x: number; y: number; z?: number; w: number; d: number; h: number; className: string }) {
  const [X, Y, Z] = [x + w, y + d, z + h]
  return (
    <g className={className}>
      <path d={face([x, y, Z], [X, y, Z], [X, Y, Z], [x, Y, Z])} />
      <path d={face([x, Y, Z], [X, Y, Z], [X, Y, z], [x, Y, z])} /><path className="mb-dim1" d={face([x, Y, Z], [X, Y, Z], [X, Y, z], [x, Y, z])} />
      <path d={face([X, y, Z], [X, Y, Z], [X, Y, z], [X, y, z])} /><path className="mb-dim2" d={face([X, y, Z], [X, Y, Z], [X, Y, z], [X, y, z])} />
    </g>
  )
}
/** A round part that stands on the board. */
function Can({ x, y, r, h, className }: { x: number; y: number; r: number; h: number; className: string }) {
  const [cx, cy] = at(x, y)
  const [rx, ry] = [r * 1.22, r * .71]
  return <g className={className}><path d={`M${fixed(cx - rx)} ${fixed(cy - h)}V${fixed(cy)}A${fixed(rx)} ${fixed(ry)} 0 0 0 ${fixed(cx + rx)} ${fixed(cy)}V${fixed(cy - h)}z`} /><path className="mb-dim1" d={`M${fixed(cx)} ${fixed(cy - h)}V${fixed(cy + ry)}A${fixed(rx)} ${fixed(ry)} 0 0 0 ${fixed(cx + rx)} ${fixed(cy)}V${fixed(cy - h)}z`} /><ellipse className="mb-can-top" cx={fixed(cx)} cy={fixed(cy - h)} rx={fixed(rx)} ry={fixed(ry)} /></g>
}

// ---- the lines

/** The same way, `off` to the side of it. */
function beside(way: Flat[], off: number): Flat[] {
  const dir = ([ax, ay]: Flat, [bx, by]: Flat): Flat => { const long = Math.hypot(bx - ax, by - ay); return [(bx - ax) / long, (by - ay) / long] }
  return way.map((p, i) => {
    const before = i ? dir(way[i - 1]!, p) : dir(p, way[1]!)
    const after = i < way.length - 1 ? dir(p, way[i + 1]!) : before
    const k = off / (1 + before[0] * after[0] + before[1] * after[1])
    return [p[0] - (before[1] + after[1]) * k, p[1] + (before[0] + after[0]) * k]
  })
}
const line = (way: Flat[], off = 0) => `M${beside(way, off).map(([x, y]) => point(x, y)).join('L')}`

type Level = 'cpu' | 'gpu' | 'read' | 'write' | 'down' | 'up'
/** Lines next to each other, with light that runs along them: forwards, or back for `back`. */
function Lines({ way, lanes }: { way: Flat[]; lanes: { of: Level; count: number; back?: boolean }[] }) {
  const all = lanes.flatMap((l) => many(l.count, () => l))
  const off = (i: number) => (i - (all.length - 1) / 2) * 13
  let from = 0
  return <>
    <path className="mb-copper" d={all.map((_, i) => line(way, off(i))).join('')} />
    {lanes.map(({ of, count, back }) => {
      const first = (from += count) - count
      return (
        <g key={`${of}${back}`} data-of={of} className={`mb-lane mb-${of}`}>
          {many(count, (i) => {
            const d = line(back ? [...way].reverse() : way, back ? -off(first + i) : off(first + i))
            const ahead = own({}, some(first + i, way.length + way[0]![0]) * 2.4)
            return <g key={i}><path className="mb-run mb-halo" style={ahead} d={d} /><path className="mb-run" style={ahead} d={d} /></g>
          })}
        </g>
      )
    })}
  </>
}

/** Thin lines without a job, as on any board. They go on beyond the parts, for windows that are wider or higher. */
const IDLE = many(110, (i) => {
  const [x, y] = [some(i, 71) * 3200 - 1600, some(i, 72) * 3200 - 1600]
  const long = 60 + some(i, 73) * 190
  const [dx, dy]: Flat = i % 2 ? [1, 0] : [0, 1]
  const slant = (some(i, 74) > .5 ? 1 : -1) * (26 + some(i, 75) * 40)
  const way: Flat[] = [[x, y], [x + dx * long, y + dy * long], [x + dx * (long + Math.abs(slant)) + dy * slant, y + dy * (long + Math.abs(slant)) + dx * slant], [x + dx * (long * 2) + dy * slant, y + dy * (long * 2) + dx * slant]]
  return { way, count: 1 + Math.floor(some(i, 76) * 4) }
})
const SMALL = many(150, (i): [number, number, boolean] => [some(i, 81) * 3000 - 1500, some(i, 82) * 3000 - 1500, some(i, 83) > .5])
/** Where the big parts are, so that small ones keep away. */
const TAKEN = [[-280, -330, 380, 420], [-230, -580, 520, 300], [250, -60, 520, 170], [-140, 330, 360, 380], [-620, -40, 300, 300], [-240, 40, 460, 300], [170, 170, 200, 200], [300, -360, 170, 240], [40, -140, 260, 220], [-300, -110, 160, 260]]
const free = ([x, y]: readonly [number, number, boolean]) => !TAKEN.some(([a, b, w, d]) => x > a! - 24 && x < a! + w! + 10 && y > b! - 24 && y < b! + d! + 10)

// ---- the parts

/** The seven strokes of a digit, as on a clock radio. */
const STROKES: Record<string, string> = { a: 'M7 0H35', b: 'M42 7V33', c: 'M42 47V73', d: 'M7 80H35', e: 'M0 47V73', f: 'M0 7V33', g: 'M7 40H35' }
const DIGITS = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg', 'acdfg', 'acdefg', 'abc', 'abcdefg', 'abcdfg']
const wordOf = (degrees: number | null) => degrees === null ? ['g', 'g'] : String(Math.min(99, Math.max(0, Math.round(degrees)))).padStart(2, '0').split('').map((n) => DIGITS[Number(n)]!)

function showDegrees(svg: SVGSVGElement, degrees: number | null) {
  const lit = wordOf(degrees)
  for (const stroke of svg.querySelectorAll<SVGElement>('[data-stroke]')) {
    const [digit, name] = stroke.dataset.stroke!
    stroke.classList.toggle('on', lit[Number(digit)]!.includes(name!))
  }
}

const Processor = ({ small }: { small: boolean }) => (
  <g>
    <Block className="mb-socket" x={-190} y={-190} w={240} d={240} h={12} />
    <Lying x={-190} y={-190} z={12}><path className="mb-gold" d={many(17, (i) => `M${14 + i * 13} 6h5v5h-5zM${14 + i * 13} 229h5v5h-5zM6 ${14 + i * 13}h5v5h-5zM229 ${14 + i * 13}h5v5h-5z`).join('')} /></Lying>
    <Block className="mb-carrier" x={-172} y={-172} z={12} w={204} d={204} h={7} />
    <Block className="mb-lid" x={-156} y={-156} z={19} w={172} d={172} h={24} />
    <Lying x={-156} y={-156} z={43}>
      <rect className="mb-lid-hot" width="172" height="172" />
      <rect className="mb-lid-edge" x="5" y="5" width="162" height="162" rx="7" />
      <rect className="mb-ring" x="13" y="13" width="146" height="146" rx="8" /><rect className="mb-ring mb-load" pathLength="1" x="13" y="13" width="146" height="146" rx="8" />
      <rect className="mb-glass" x="25" y="33" width="122" height="104" rx="8" />
      <g transform="translate(35 45)">{[0, 1].map((n) => <g key={n} transform={`translate(${n * 56 + (n ? -2 : 0)} 0)`}>{Object.entries(STROKES).map(([k, d]) => <path key={k} className={small && wordOf(58)[n]!.includes(k) ? 'mb-stroke on' : 'mb-stroke'} data-stroke={`${n}${k}`} d={d} />)}</g>)}<circle className="mb-degree" cx="107" cy="0" r="4.6" /></g>
    </Lying>
    <g className="mb-heat">{[-110, -62, -14, 30].map((x, i) => <path key={x} className="mb-rise" style={own({}, i * .9)} d={`M${point(x - 20, x * .3 - 60, 60)}q-13-18 0-36t0-36 0-36`} />)}</g>
  </g>
)

const STICKS = [-520, -430, -340]
const LIGHTS = 12
const Memory = () => STICKS.map((y, s) => (
  <g key={y}>
    <Block className="mb-slot" x={-150} y={y - 9} w={380} d={30} h={12} />
    <Block className="mb-stick" x={-138} y={y} z={8} w={356} d={11} h={80} />
    <OnSide x={-138} y={y + 11} z={88}>
      {many(8, (i) => <path key={i} className="mb-chip" d={`M${15 + i * 42} 26h31v36h-31z`} />)}<path className="mb-gold" d={many(30, (i) => `M${10 + i * 11.4} 70h7v10h-7z`).join('')} />
      <path className="mb-bar" d="M8 4H348V16H8z" />
      {many(LIGHTS, (i) => <path key={i} className="mb-light" style={{ '--from': ((s * LIGHTS + i) / (STICKS.length * LIGHTS)).toFixed(3) } as CSSProperties} d={`M${11 + i * 28.2} 6h25v8h-25z`} />)}
    </OnSide>
  </g>
))

const Fan = () => (
  <g><circle className="mb-well" r="66" /><g className="mb-fan">{many(9, (i) => <path key={i} transform={`rotate(${i * 40})`} d="M10-12C22-40 32-52 26-62 8-66-6-62-12-54-2-44-4-26 2-13z" />)}</g><circle className="mb-hub" r="17" /><circle className="mb-hub-ring" r="66" /></g>
)
const Graphics = () => (
  <g>
    <Block className="mb-slot" x={280} y={14} w={420} d={34} h={12} />
    <Block className="mb-card-back" x={272} y={8} z={8} w={446} d={10} h={164} />
    <Block className="mb-card" x={280} y={18} z={18} w={430} d={38} h={148} />
    <OnSide x={280} y={56} z={166}>
      <path className="mb-card-line" d="M8 8H422V140H8z" /><path className="mb-dim1" d="M196 8h38l-10 132h-38z" />
      <g data-of="gpu"><g transform="translate(102 74)"><Fan /></g><g transform="translate(320 74)"><Fan /></g></g>
      <path className="mb-gpu-light" d="M205 26h16l-7 94h-16z" />
    </OnSide>
  </g>
)

/** A small light that blinks as fast as its part works. */
const Lamp = ({ x, y, z, of }: { x: number; y: number; z: number; of: Level }) => { const [cx, cy] = at(x, y, z); return <><circle className="mb-lamp-off" cx={fixed(cx)} cy={fixed(cy)} r="5" /><g data-of={of} className={`mb-lane mb-${of}`}><circle className="mb-blink" style={own({}, .3)} cx={fixed(cx)} cy={fixed(cy)} r="5" /></g></> }

const Storage = ({ kind }: { kind: DiskShape }) => {
  if (kind === 'hdd') return (
    <g>
      <Block className="mb-metal" x={-120} y={376} w={236} d={310} h={44} />
      <Lying x={-120} y={376} z={44}>
        <rect className="mb-tray" x="10" y="10" width="216" height="290" rx="14" /><path className="mb-gold" d="M20 14h4v4h-4zM212 14h4v4h-4zM20 288h4v4h-4zM212 288h4v4h-4z" />
        <circle className="mb-platter" cx="118" cy="118" r="98" />
        <g transform="translate(118 118)"><g className="mb-disc"><path d="M0 0L-30-93A98 98 0 0 1 30-93zM0 0L30 93A98 98 0 0 1-30 93z" /><circle cx="0" cy="-74" r="3" /></g><circle className="mb-tracks" r="82" /><circle className="mb-tracks" r="64" /><circle className="mb-tracks" r="46" /><circle className="mb-spindle" r="24" /><circle className="mb-hub" r="10" /></g>
        <g transform="translate(186 252)"><g className="mb-seek"><path className="mb-arm" d="M-15 12L-9-6-70-126-62-130 14-8 16 14z" /><path className="mb-dark" d="M-76-136h16v14h-16z" /></g><circle className="mb-spindle" r="17" /></g>
      </Lying>
      <Lamp x={-96} y={664} z={44} of="read" /><Lamp x={-76} y={664} z={44} of="write" />
    </g>
  )
  if (kind === 'ssd') return (
    <g>
      <Block className="mb-slot" x={-60} y={364} w={120} d={26} h={26} />
      <Block className="mb-case" x={-110} y={388} w={220} d={286} h={24} />
      <Lying x={-110} y={388} z={24}><rect className="mb-case-edge" x="9" y="9" width="202" height="268" rx="10" /><rect className="mb-label" x="30" y="60" width="160" height="112" rx="8" /><path className="mb-stripe" d="M30 142h160v14H30z" /><path className="mb-gold" d="M20 18h5v5h-5zM195 18h5v5h-5zM20 262h5v5h-5zM195 262h5v5h-5z" /></Lying>
      <Lamp x={-74} y={620} z={24} of="read" /><Lamp x={-52} y={620} z={24} of="write" />
    </g>
  )
  if (kind === 'card') return (
    <g>
      <Block className="mb-sd" x={-62} y={480} z={8} w={148} d={176} h={9} />
      <Lying x={-62} y={480} z={17}><rect className="mb-label" x="16" y="40" width="116" height="92" rx="8" /><path className="mb-stripe" d="M16 104h116v14H16z" /><path className="mb-sd-line" d="M10 154h128M10 162h128" /></Lying>
      <Block className="mb-metal" x={-84} y={372} w={192} d={150} h={24} />
      <Lying x={-84} y={372} z={24}><rect className="mb-tray" x="16" y="16" width="160" height="76" rx="6" /><path className="mb-gold" d={many(9, (i) => `M${27 + i * 16} 28h9v50h-9z`).join('')} /><path className="mb-case-edge" d="M60 150V122H132V150" /></Lying>
      <Lamp x={-62} y={500} z={24} of="read" /><Lamp x={-40} y={500} z={24} of="write" />
    </g>
  )
  return (
    <g>
      <Block className="mb-slot" x={-46} y={364} w={132} d={30} h={24} />
      <Block className="mb-m2" x={-36} y={390} z={12} w={112} d={282} h={6} />
      <Lying x={-36} y={390} z={18}><path className="mb-gold" d={many(12, (i) => `M${6 + i * 8.6} 2h5v13h-5z`).join('')} /><circle className="mb-spindle" cx="56" cy="282" r="13" /></Lying>
      <Block className="mb-chip" x={-20} y={420} z={18} w={80} d={56} h={8} /><Block className="mb-chip" x={-22} y={490} z={18} w={84} d={66} h={8} /><Block className="mb-chip" x={-22} y={568} z={18} w={84} d={66} h={8} />
      <Lying x={-20} y={420} z={26}><path className="mb-stripe" d="M10 14h36v6H10zM10 28h52v5H10z" /></Lying>
      <Lamp x={-16} y={652} z={18} of="read" /><Lamp x={4} y={652} z={18} of="write" />
    </g>
  )
}

const Rings = ({ of, x, y, z }: { of: 'down' | 'up'; x: number; y: number; z: number }) => (
  <g data-of={of} className={`mb-air mb-${of}`} transform={`translate(${at(x, y, z).map(fixed).join(' ')})`}>{many(3, (i) => <path key={i} className={of === 'down' ? 'mb-in' : 'mb-out'} style={own({}, i * 1.1)} d="M-70 0A70 40 0 0 1 70 0 70 40 0 0 1-70 0z" />)}</g>
)
const Network = ({ kind }: { kind: Cable }) => (
  <g>
    <Block className="mb-module" x={-590} y={-10} w={222} d={220} h={8} />
    <Lying x={-590} y={-10} z={8}><path className="mb-gold" d={many(13, (i) => `M210 ${14 + i * 15}h10v7h-10z`).join('')} /></Lying>
    <Block className="mb-metal" x={-490} y={26} z={8} w={92} d={112} h={18} /><Lying x={-490} y={26} z={26}><rect className="mb-case-edge" x="8" y="8" width="76" height="96" rx="5" /></Lying>
    <Lamp x={-470} y={176} z={8} of="down" /><Lamp x={-446} y={176} z={8} of="up" />
    {kind === 'wifi' ? <>
      {([[-566, 24, 'down'], [-566, 176, 'up']] as const).map(([x, y, of]) => {
        const [cx, cy] = at(x, y, 8)
        return <g key={y}><Can className="mb-gold-can" x={x} y={y} r={11} h={16} /><path className="mb-antenna" d={`M${fixed(cx)} ${fixed(cy - 14)}V${fixed(cy - 112)}`} /><path className="mb-antenna-light" d={`M${fixed(cx - 3)} ${fixed(cy - 24)}V${fixed(cy - 108)}`} /><Rings of={of} x={x} y={y} z={130} /></g>
      })}
    </> : <>
      <Block className="mb-plug" x={-690} y={56} z={24} w={90} d={52} h={34} /><path className="mb-cord" d={`M${point(-690, 82, 41)}C${point(-760, 82, 41)} ${point(-800, 60, 10)} ${point(-1150, 40, 0)}L${point(-3000, 40, 0)}`} />
      <g data-of="down" className="mb-lane mb-down"><path className="mb-run mb-in-cord" d={`M${point(-3000, 40, 6)}L${point(-1150, 40, 6)}C${point(-800, 60, 16)} ${point(-760, 82, 47)} ${point(-690, 82, 47)}`} /></g>
      <g data-of="up" className="mb-lane mb-up"><path className="mb-run mb-in-cord" d={`M${point(-690, 82, 36)}C${point(-760, 82, 36)} ${point(-800, 60, 5)} ${point(-1150, 40, -5)}L${point(-3000, 40, -5)}`} /></g>
      <Block className="mb-metal" x={-604} y={34} z={8} w={96} d={98} h={66} />
    </>}
  </g>
)

const Chipset = () => (
  <g><Block className="mb-socket" x={190} y={190} w={160} d={160} h={8} />{many(8, (i) => <Block key={i} className="mb-fin" x={200} y={200 + i * 18} z={8} w={140} d={8} h={42} />)}</g>
)

const [MIDDLE_X, MIDDLE_Y] = at(-70, -70)
type Named = { id: (name: string) => string }
/** The colours, the board, and thin lines all over it. */
const Ground = ({ id }: Named) => <>
  <defs>
    <radialGradient id={id('board')} gradientUnits="userSpaceOnUse" cx={MIDDLE_X} cy={MIDDLE_Y} r="1000"><stop offset="0" className="mb-board1" /><stop offset=".55" className="mb-board2" /><stop offset="1" className="mb-board3" /></radialGradient>
    <radialGradient id={id('hot')}><stop offset="0" stopColor="#ff5a26" stopOpacity=".95" /><stop offset=".45" stopColor="#ff7a2e" stopOpacity=".5" /><stop offset="1" stopColor="#ff7a2e" stopOpacity="0" /></radialGradient>
    <radialGradient id={id('alarm')}><stop offset=".3" stopColor="#ff3222" stopOpacity=".9" /><stop offset="1" stopColor="#ff3222" stopOpacity="0" /></radialGradient>
  </defs>
  <rect x="-2000" y="-1500" width="5600" height="4000" fill={`url(#${id('board')})`} />
  <path className="mb-idle" d={IDLE.flatMap(({ way, count }) => many(count, (i) => line(way, i * 10))).join('')} />
  <path className="mb-via" d={IDLE.flatMap(({ way, count }) => many(count, (i) => beside(way, i * 10)).flatMap((w) => [w[0]!, w[3]!]).map(([x, y]) => { const [px, py] = at(x, y); return `M${fixed(px - 4.6)} ${fixed(py)}a4.6 2.7 0 0 1 9.2 0 4.6 2.7 0 0 1-9.2 0` })).join('')} />
</>
const Warmth = ({ id }: Named) => <>
  <ellipse className="mb-hot" cx={MIDDLE_X} cy={MIDDLE_Y} rx="430" ry="250" fill={`url(#${id('hot')})`} />
  <g className="mb-alarm"><ellipse className="mb-pulse" cx={MIDDLE_X} cy={MIDDLE_Y} rx="330" ry="192" fill={`url(#${id('alarm')})`} /></g>
</>
const Grain = ({ x, y, wide }: { x: number; y: number; wide: boolean }) => (
  <g><Block className="mb-solder" x={x} y={y} w={wide ? 26 : 13} d={wide ? 13 : 26} h={4} /><Block className="mb-grain" x={x + (wide ? 5 : 0)} y={y + (wide ? 0 : 5)} w={wide ? 16 : 13} d={wide ? 13 : 16} h={7} /></g>
)
const Coils = () => (
  <g className="mb-coils">{[-300, -248, -196, -144].map((y) => <Block key={y} className="mb-coil" x={-282} y={y} w={38} d={38} h={24} />)}{[-230, -178].map((x) => <Block key={x} className="mb-coil" x={x} y={-282} w={38} d={38} h={24} />)}</g>
)

const Drawing = memo(function Drawing({ small, disk, net }: { small: boolean; disk: DiskShape; net: Cable }) {
  const id = (name: string) => `mb-${name}${small ? '-small' : ''}`
  return <>
    <Ground id={id} />
    <path className="mb-print" d={[[-206, -206, 272, 272], [-160, -545, 400, 236], [262, -4, 466, 68], [-602, -22, 246, 244], [180, 180, 180, 180], [-134, 356, 268, 346]].map(([x, y, w, d]) => face([x!, y!, 0], [x! + w!, y!, 0], [x! + w!, y! + d!, 0], [x!, y! + d!, 0])).join('')} />
    <Warmth id={id} />

    <Lines way={[[-70, -190], [-70, -335]]} lanes={[{ of: 'cpu', count: 6 }, { of: 'cpu', count: 6, back: true }]} />
    <Lines way={[[50, -76], [96, -76], [204, 32], [284, 32]]} lanes={[{ of: 'gpu', count: 3 }, { of: 'gpu', count: 3, back: true }]} />
    <Lines way={[[-90, 50], [-90, 190], [0, 280], [0, 380]]} lanes={[{ of: 'write', count: 4 }, { of: 'read', count: 4, back: true }]} />
    <Lines way={[[-190, -40], [-250, -40], [-330, 40], [-372, 40]]} lanes={[{ of: 'up', count: 4 }, { of: 'down', count: 4, back: true }]} />

    {SMALL.filter(free).sort((a, b) => a[0] + a[1] - b[0] - b[1]).map(([x, y, wide]) => <Grain key={x} x={x} y={y} wide={wide} />)}
    {[[-400, -400], [-290, -480], [-470, -180]].map(([x, y]) => <Can key={x} className="mb-can" x={x!} y={y!} r={19} h={38} />)}
    <Memory />
    <Coils />
    <Processor small={small} />
    <Network kind={net} />
    <Block className="mb-slot" x={380} y={-300} w={64} d={190} h={34} /><Lying x={380} y={-300} z={34}><path className="mb-holes" d={many(20, (i) => `M${9 + (i % 2) * 26} ${8 + Math.floor(i / 2) * 18}h18v12h-18z`).join('')} /></Lying>
    {[[320, -330], [320, -280], [480, -210], [480, -160]].map(([x, y]) => <Can key={`${x}${y}`} className="mb-can" x={x!} y={y!} r={16} h={34} />)}
    <Graphics />
    <Can className="mb-coin" x={-250} y={300} r={46} h={9} />
    <Chipset />
    <Storage kind={disk} />
    {[[420, 330], [470, 330], [420, 390], [-330, 470], [-330, 520]].map(([x, y]) => <Can key={`${x}${y}`} className="mb-can" x={x!} y={y!} r={17} h={36} />)}
  </>
})

// ---- for a phone: the parts come closer to each other, above and below the processor

/** How far each part moves on the board, in its own directions. */
const MOVED = { memory: [-210, -60], net: [0, -219], disk: [130, -89], gpu: [80, 230], chipset: [230, 300] } as const
const shift = ([x, y]: readonly [number, number]) => `translate(${fixed((x - y) * COS)} ${fixed((x + y) / 2)})`
const HIGH_TAKEN = [[-230, -230, 300, 300], [-380, -600, 440, 250], [-620, -250, 280, 280], [-20, 260, 290, 370], [330, 220, 480, 130], [410, 480, 190, 190], [-320, -340, 220, 260], [-320, -120, 160, 200], [-90, 30, 280, 280], [30, -50, 380, 370], [-160, -390, 180, 220], [-310, 240, 120, 120]]
const freeHigh = ([x, y]: readonly [number, number, boolean]) => !HIGH_TAKEN.some(([a, b, w, d]) => x > a! - 24 && x < a! + w! + 10 && y > b! - 24 && y < b! + d! + 10)

const Tall = memo(function Tall({ small, disk, net }: { small: boolean; disk: DiskShape; net: Cable }) {
  const id = (name: string) => `mb-${name}${small ? '-small' : ''}`
  const print = (x: number, y: number, w: number, d: number) => <path className="mb-print" d={face([x, y, 0], [x + w, y, 0], [x + w, y + d, 0], [x, y + d, 0])} />
  return <>
    <Ground id={id} />
    {print(-206, -206, 272, 272)}
    <Warmth id={id} />
    <Lines way={[[-70, -190], [-70, -395]]} lanes={[{ of: 'cpu', count: 6 }, { of: 'cpu', count: 6, back: true }]} />
    <Lines way={[[50, 8], [76, 8], [330, 262], [364, 262]]} lanes={[{ of: 'gpu', count: 3 }, { of: 'gpu', count: 3, back: true }]} />
    <Lines way={[[-20, 50], [-20, 85], [130, 235], [130, 291]]} lanes={[{ of: 'write', count: 4 }, { of: 'read', count: 4, back: true }]} />
    <Lines way={[[-190, 0], [-290, 0], [-350, -60], [-372, -60]]} lanes={[{ of: 'up', count: 4 }, { of: 'down', count: 4, back: true }]} />
    {SMALL.filter(freeHigh).sort((a, b) => a[0] + a[1] - b[0] - b[1]).map(([x, y, wide]) => <Grain key={x} x={x} y={y} wide={wide} />)}
    <Can className="mb-can" x={-560} y={-420} r={19} h={38} /><Can className="mb-can" x={-520} y={-470} r={19} h={38} />
    <g transform={shift(MOVED.memory)}>{print(-160, -545, 400, 236)}<Memory /></g>
    <Coils />
    <Processor small={small} />
    <g transform={shift(MOVED.net)}>{print(-602, -22, 246, 244)}<Network kind={net} /></g>
    {[[180, -200], [180, -150]].map(([x, y]) => <Can key={y} className="mb-can" x={x!} y={y!} r={16} h={34} />)}
    <g transform={shift(MOVED.gpu)}>{print(262, -4, 466, 68)}<Graphics /></g>
    <Can className="mb-coin" x={-250} y={300} r={46} h={9} />
    <g transform={shift(MOVED.disk)}>{print(-134, 356, 268, 346)}<Storage kind={disk} /></g>
    <g transform={shift(MOVED.chipset)}>{print(180, 180, 180, 180)}<Chipset /></g>
    {[[120, 660], [170, 700], [640, 420]].map(([x, y]) => <Can key={x} className="mb-can" x={x!} y={y!} r={17} h={36} />)}
  </>
})

/** All parts, with room for the menu bar above and the Dock below. */
const WHOLE = '30 -18 1450 958'
const HIGH = '312 -460 976 2126'
const SHAPE: Record<string, DiskShape> = { card: 'card', nvme: 'nvme', hdd: 'hdd' }

export function Board(props: LivingProps) {
  const info = useApp((s) => s.info)
  // The disk the system is on. A new one is a new drawing, since the mover only knows the animations it began with.
  const main = info?.disks.find((d) => d.parts.some((p) => p.mount === '/')) ?? info?.disks[0]
  const disk = main ? (SHAPE[main.kind] ?? 'ssd') : 'card'
  const net = info?.network?.cards.some((c) => c.kind === 'cable' && c.up && c.ipv4.length) ? 'cable' : 'wifi'
  return <Living key={`${disk} ${net}`} name="motherboard" paces={PACES} whole={WHOLE} high={HIGH} onDegrees={showDegrees} {...props}>{props.tall ? <Tall small={!!props.small} disk={disk} net={net} /> : <Drawing small={!!props.small} disk={disk} net={net} />}</Living>
}
