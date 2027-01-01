/**
 * The wallpaper Baku, by day in the light look and by night in the dark one. Fire runs up the Flame Towers as the processor
 * works. When it is busy for long, it reaches the tips, and fireworks go up. The sky turns red with its heat. Light fills the Crescent like
 * memory, the Ferris wheel is the disk, and the boats are the network.
 */
import { memo } from 'react'
import type { Paces } from '../living'
import { fixed, Living, many, own, some, type LivingProps } from './Living'
import { At, Blocks, box, Bush, Bushes, Cloud, dots, Fireworks, Gleam, paint, parts, Stars } from './scenery'

const PACES: Paces = {
  'bk-lick': { rate: (l) => 0.3 + l.cpu * 2.2 },
  'town-burst': { rate: () => 1, hidden: (l) => l.lava < 0.02 },
  'bk-wheel': { rate: (l) => 0.15 + (l.read + l.write) * 4 },
  'bk-come': { rate: (_, of) => 0.3 + of * 1.5, hidden: (_, of) => of < 0.1 },
  'bk-go': { rate: (_, of) => 0.3 + of * 1.5, hidden: (_, of) => of < 0.1 },
  'bk-sway': { rate: (l) => 1 + l.heat },
  'town-twinkle': { rate: () => 1 },
  'town-bob': { rate: (l) => 0.8 + l.heat * 0.6 },
  'town-shine': { rate: () => 1 },
  'town-drift': { rate: () => 1 },
}
type Id = (name: string) => string
const url = (id: string) => `url(#${id})`

// ---- the Flame Towers, after photos: a blade with one almost straight side, and one that swells and bends over to the tip

const TOWERS = {
  left: { shape: 'M-64 0C-66-70-60-160-48-246C-44-282-40-316-37-344Q-35-349-29-346C-2-332 20-300 34-246C50-180 62-84 66 0z', shade: 'M-34-347C-4-330 16-296 26-240C38-176 44-84 44 0H66C62-84 50-180 34-246C20-300-2-332-29-346z', edge: 'M-64 0C-66-70-60-160-48-246C-44-282-40-316-37-344', tip: -33 },
  middle: { shape: 'M-54 0C-56-84-50-190-37-262C-33-290-26-314-16-322Q0-331 16-322C26-314 33-290 37-262C50-190 56-84 54 0z', shade: 'M12-325C22-300 26-240 28-180C31-110 32-50 32 0H54C56-84 50-190 37-262C33-290 26-314 12-325z', edge: 'M-54 0C-56-84-50-190-37-262C-33-290-26-314-16-322', tip: 0 },
  right: { shape: 'M-66 0C-66-76-58-166-38-236C-24-282 2-318 30-337Q36-340 37-333C42-240 56-110 60 0z', shade: 'M34-337C24-262 18-120 22 0H60C56-110 42-240 37-333z', edge: 'M60 0C56-110 42-240 37-333', tip: 33 },
}
type Kind = keyof typeof TOWERS
/** A floor as it looks from below: bent, and more so further up. */
const floor = (high: number) => { const bow = 3 + high / 38; return `M-72 ${fixed(-high + bow / 2)}Q0 ${fixed(-high - bow)} 72 ${fixed(-high + bow / 2)}` }
const FLOORS = parts(39, (i) => floor(i * 9))
const uprights = (tip: number) => parts(13, (i) => { const u = -66 + i * 11; return `M${u} 4C${fixed(u * 1.02)}-120 ${fixed(u * 0.8 + tip * 0.2)}-240 ${fixed(u * 0.42 + tip)}-348` })
const tongue = (x: number, w: number, h: number) => `M${x - w} 10C${fixed(x - w * 1.1)} ${fixed(-h * 0.35)} ${fixed(x - w * 0.35)} ${fixed(-h * 0.55)} ${fixed(x + w * 0.1)} ${-h}C${fixed(x + w * 0.3)} ${fixed(-h * 0.6)} ${fixed(x + w * 1.15)} ${fixed(-h * 0.4)} ${x + w} 10z`
const gap = (x: number, w: number, h: number) => `M${x - w}-352H${x + w}C${fixed(x + w * 0.7)} ${h * 0.5 - 352} ${fixed(x + w * 0.2)} ${fixed(h * 0.7 - 352)} ${x} ${h - 352}C${fixed(x - w * 0.3)} ${fixed(h * 0.7 - 352)} ${fixed(x - w * 0.8)} ${h * 0.5 - 352} ${x - w}-352z`
const TONGUES = [[-58, 16, 170], [-26, 20, 268], [14, 20, 226], [48, 17, 180], [-44, 13, 110], [0, 15, 140], [32, 13, 104]] as const

/** Glass, and over it the lights of its floors: thin lines, which the fire runs through. */
function FlameTower({ id, kind, x, y, s, seed }: { id: Id; kind: Kind; x: number; y: number; s: number; seed: number }) {
  const { shade, edge, tip } = TOWERS[kind]
  const posts = uprights(tip)
  const line = { fill: 'none', stroke: 'var(--dark)' }
  return (
    <At x={x} y={y} s={s}>
      <g clipPath={url(id(kind))}>
        <path d="M-80-350H80V6H-80z" fill={url(id('glass'))} /><path d={shade} fill="var(--tower-side)" opacity=".62" />
        <path className="bk-day" d={`M-34 0C-40-110-34-220 ${tip - 8}-340H${tip + 2}C-10-220-14-110-10 0z`} fill="#fff" opacity=".34" />
        <path d={FLOORS} fill="none" stroke="var(--tower-line)" strokeWidth="1.2" opacity=".42" /><path d={posts} fill="none" stroke="var(--tower-line)" opacity=".34" />
        <path d={floor(282)} fill="none" stroke="var(--tower-side)" strokeWidth="8" />
        <g className="bk-burn">
          <path d="M-80-350H80V6H-80z" fill={url(id('lights'))} />
          <path className="bk-dim" d={gap(-44, 15, 250) + gap(-6, 13, 300) + gap(36, 14, 260)} fill={url(id('cold'))} />
          <g className="bk-tongues">{TONGUES.map(([at, w, h], i) => <path key={at} className="bk-lick" style={own({}, some(seed + i, 4) * 4)} d={tongue(at, w, Math.round(h * (0.86 + some(seed + i, 2) * 0.3)))} fill={url(id('hot'))} />)}</g>
          <path {...line} d={FLOORS} strokeWidth="5.9" opacity=".9" /><path {...line} d={posts} opacity=".45" />
          <path d={shade} fill="var(--dark)" opacity=".4" /><path {...line} d={floor(282)} strokeWidth="8" />
          <path d={parts(14, (i) => box(-40 + some(seed + i, 11) * 78, -13 - Math.floor(some(seed + i, 12) * 27) * 9, 3 + some(seed + i, 13) * 4, 2.8))} fill="#fff4d8" opacity=".75" />
        </g>
      </g>
      <path d={edge} fill="none" stroke="var(--edge)" strokeWidth="1.8" opacity=".55" />
    </At>
  )
}
/** As seen from the boulevard: one on each side, and the third behind, in the middle. */
const FlameTowers = ({ id }: { id: Id }) => <><FlameTower id={id} kind="middle" x={8} y={-12} s={0.8} seed={31} /><FlameTower id={id} kind="left" x={-142} y={0} s={1.08} seed={7} /><FlameTower id={id} kind="right" x={150} y={6} s={0.99} seed={52} /></>

// ---- the town

const TvTower = () => <><path d="M-9 0L-4-210H4L9 0zM-13-204H13L10-226H-10zM-9-226H9L7-240H-7zM-3-240H3L1.5-330H-1.5z" fill="var(--tv)" /><path d="M-3-262H3V-274H-3zM-2.5-296H2.5V-308H-2.5zM-3-332a3 3 0 1 1 6 0 3 3 0 1 1-6 0z" fill="#e2604e" /></>
function Wheel({ size }: { size: number }) {
  const at = (i: number, r: number) => [Math.cos(i * Math.PI / 10) * r, Math.sin(i * Math.PI / 10) * r] as const
  return <>
    <path d={`M0 0L${fixed(size * -0.62)} ${fixed(size * 1.18)}M0 0L${fixed(size * 0.62)} ${fixed(size * 1.18)}`} stroke="var(--wheel-legs)" strokeWidth={size * 0.05} />
    <g className="bk-wheel" fill="none" stroke="var(--wheel)">
      <circle r={size} strokeWidth={size * 0.035} /><circle r={size * 0.9} strokeWidth={size * 0.014} /><path d={parts(20, (i) => `M0 0L${at(i, size).map(fixed).join(' ')}`)} strokeWidth={size * 0.012} opacity=".8" />
      {['#ff8a5c', '#ffd36b', '#7fd6e0', '#f4efe2'].map((fill, n) => <path key={fill} d={dots(many(5, (i) => at(i * 4 + n, size * 1.05)))} stroke={fill} strokeWidth={size * 0.13} strokeLinecap="round" />)}
    </g>
    <circle r={size * 0.07} fill="var(--wheel)" />
  </>
}
/** The Carpet Museum looks like a carpet that is rolled up. */
const Museum = () => <><path d="M-74 0L-66-14H66L74 0z" fill="#5b4a5a" /><path d="M-62-14C-74-60-40-84 0-84S74-60 62-14z" fill="#c9854f" /><path d="M-62-14C-74-60-40-84-22-84C-46-62-46-34-40-14z" fill="#8e4f43" /><path d="M-52-30H58M-50-46H60M-42-62H50M-26-74H32" stroke="#f3cf94" strokeWidth="4" strokeDasharray="9 6" /><path d="M-52-38H60M-46-54H56" stroke="#8e3f3a" strokeWidth="4" strokeDasharray="5 7" /></>
/** The Maiden Tower is small here, so its rows of stone are few. */
const Maiden = ({ id }: { id: Id }) => <>
  <path d="M21 0V-111Q33-114 43-111 47-110 47-106V0z" fill="var(--maiden-side)" /><path d="M-33 0L-30-123Q-2-120 26-123L28 0z" fill={url(id('maiden'))} />
  <path d={parts(17, (i) => `M${fixed(-30 - i * 0.12)} ${-117 + i * 4.4}Q-2 ${fixed(-115 + i * 4.4)} ${fixed(26 + i * 0.1)} ${-117 + i * 4.4}`) + 'M-32-36H28M-32-28H28M-32-20H28M-33-12H28'} fill="none" stroke="var(--maiden-line)" strokeWidth="1.1" opacity=".6" />
  <path d="M-31-123Q-2-120 27-123V-128Q-2-132-31-128z" fill="var(--maiden-top)" /><path d="M-6-101v-5q2-3 4 0v5zM-9-83v-5q2-3 4 0v5zM-5-64v-5q2-3 4 0v5zM-9-44v-5q2-3 4 0v5zM-9 0V-11Q-4-17 0-11V0z" fill="var(--maiden-hole)" />
</>
/** The large pale houses on the slope, lit from below at night. */
function Palace({ x, y, s, w, floors }: { x: number; y: number; s: number; w: number; floors: number }) {
  const across = Math.floor((w - 8) / 12)
  const top = -floors * 19
  const windows = (lit: boolean) => parts(floors, (f) => parts(across, (i) => some(i * 3 + f * 7, floors) > 0.3 === lit ? `M${fixed(across * -6 + 2.5 + i * 12)} ${-7 - f * 19}v-8q3.5-5 7 0v8z` : ''))
  return <At x={x} y={y} s={s}>
    <path d={box(-w / 2, top - 8, w, 8 - top) + box(-w * 0.2, top - 26, w * 0.4, 20)} fill="var(--house)" /><path d={box(w * 0.22, top - 8, w * 0.28, 8 - top)} fill="var(--house-side)" opacity=".55" />
    <path d={windows(true)} fill="var(--house-lit)" /><path d={windows(false)} fill="var(--house-dark)" />
    <path d={parts(Math.ceil(floors / 2), (f) => box(-w / 2 - 2, -4 - f * 38, w + 4, 2.4)) + box(-w / 2 - 4, top - 13, w + 8, 5) + box(-w * 0.2 - 3, top - 30, w * 0.4 + 6, 5)} fill="var(--house-rim)" />
  </At>
}
const RING = 'M-88-12C-112-50-114-104-88-146C-66-182-34-200 0-200S66-182 88-146C114-104 112-50 88-12H56V-78C56-116 34-138 0-138S-56-116-56-78V-12z'
const OUTLINE = 'M-88-12C-112-50-114-104-88-146C-66-182-34-200 0-200S66-182 88-146C114-104 112-50 88-12'
const SPOKES = parts(20, (i) => `M-116 ${-14 - i * 10}H116`) + parts(25, (i) => { const t = Math.PI * i / 24; return `M${fixed(-Math.cos(t) * 52)} ${fixed(-76 - Math.sin(t) * 60)}L${fixed(-Math.cos(t) * 116)} ${fixed(-92 - Math.sin(t) * 112)}` })
/** The Crescent, with its points down, on terraces by the water. */
const Crescent = ({ id }: { id: Id }) => <>
  <path d="M-64-12V-82C-64-124-38-146 0-146S64-124 64-82V-12H46V-76C46-106 28-126 0-126S-46-106-46-76V-12z" fill="var(--glass-in)" /><path d={RING} fill="var(--glass)" />
  <g clipPath={url(id('ring'))}>
    <path d="M10-206C50-198 82-176 100-140S112-40 90-6H130V-210z" fill="var(--glass-side)" opacity=".5" />
    <path className="bk-fill" d="M-120-200H120V-8H-120z" fill="var(--fill)" />
    <path d={SPOKES} fill="none" stroke="var(--glass-line)" strokeWidth="1.1" opacity=".55" />
  </g>
  <path d={OUTLINE} fill="none" stroke="var(--glass-rim)" strokeWidth="2.6" /><path d="M-56-12V-78C-56-116-34-138 0-138S56-116 56-78V-12" fill="none" stroke="var(--glass-rim)" strokeWidth="2" /><path className="bk-full" d={OUTLINE} fill="none" stroke="#ff5a3c" strokeWidth="6" />
  <path d="M-112-4C-96-20-60-24-20-18S60-14 112-22L122-4V8H-122z" fill="var(--terrace)" /><path d="M-116-2C-70-12-30-10 0-6S70-4 118-10M-120 5H120" fill="none" stroke="var(--glass-rim)" strokeWidth="2.2" />
</>
/** The round tower with its slanted roof, and the slab next to it. Their windows are the graphics chip. */
const GlassTowers = () => <>
  <path d="M-26 0C-32-90-32-170-24-246Q0-262 24-254C32-170 32-90 26 0zM38 0V-196L92-184V0z" fill="var(--glass)" /><path d="M8-256C14-170 14-90 10 0H26C32-90 32-170 24-254zM72 0V-188L92-184V0z" fill="var(--glass-side)" opacity=".6" />
  <ellipse cy="-250" rx="24" ry="7" transform="rotate(-8 0 -250)" fill="var(--glass-in)" /><path d="M-18 0C-23-90-23-170-17-240H-9C-14-170-14-90-10 0z" fill="#fff" opacity=".2" />
  <path d={parts(24, (i) => { const w = fixed(25.5 + Math.sin((6 + i * 10) / 260 * Math.PI) * 4.5); return `M-${w} ${-6 - i * 10}H${w}` }) + parts(18, (i) => `M38 ${-8 - i * 10}H92`)} fill="none" stroke="var(--glass-line)" opacity=".5" />
  <path className="bk-work" d={parts(30, (i) => box(-22 + some(i, 31) * 38, -12 - Math.floor(some(i, 32) * 22) * 10, 5, 4) + box(42 + some(i, 41) * 42, -12 - Math.floor(some(i, 42) * 16) * 10, 5, 4))} fill="var(--glass-lit)" />
</>

// ---- the shore

const Boat = ({ back = false }: { back?: boolean }) => <g className="town-bob"><g transform={back ? 'scale(-1 1)' : undefined}><path d="M4-130V-22H70C62-62 40-104 4-130z" fill="var(--sail1)" /><path d="M-4-118V-22H-52C-46-58-30-92-4-118z" fill="var(--sail2)" /><path d="M-62-18H78L58 5H-46z" fill="var(--hull)" /></g></g>
/** Boats that come in or go out, one after the other. */
const Boats = ({ of, ahead }: { of: 'down' | 'up'; ahead: number }) => <g className="bk-lane" data-of={of}>{[0, 1].map((i) => <g key={i} className={of === 'down' ? 'bk-come' : 'bk-go'} style={own({}, ahead + i * 22)}><Boat back={of === 'down'} /></g>)}</g>
const FRONDS = [-176, -148, -118, -88, -58, -30, -2, 24, 156]
const Palm = ({ x, y, s, back = false, leaf = 1 }: { x: number; y: number; s: number; back?: boolean; leaf?: 1 | 2 }) => (
  <g transform={`translate(${x} ${y}) scale(${back ? -s : s} ${s})`}>
    <path d="M0 0C6-60-4-130 14-196" fill="none" stroke="var(--palm)" strokeWidth="11" strokeLinecap="round" /><path d={parts(11, (i) => `M${fixed(-4 + Math.sin(i) * 3)} ${-14 - i * 16}l12-4`)} stroke="#000" strokeWidth="2" opacity=".25" />
    <g transform="translate(14 -198)" fill={paint(`leaf${leaf}`)}><g className="bk-sway" style={own({}, x % 5)}>{FRONDS.map((a) => <path key={a} transform={`rotate(${a})${a === -88 ? ' scale(.8)' : ''}`} d={a < -90 || a > 90 ? 'M0 0C24 20 66 22 96-16 66 2 30 6 0 0z' : 'M0 0C24-20 66-22 96 16 66-2 30-6 0 0z'} />)}</g></g>
    <path d="M10-192h0M21-191h0" stroke="var(--palm)" strokeWidth="11" strokeLinecap="round" />
  </g>
)
const Lamp = ({ id, x, y, s = 1 }: { id: Id; x: number; y: number; s?: number }) => <At x={x} y={y} s={s}><circle className="bk-night" cy="-128" r="60" fill={url(id('lamp'))} /><path d="M-3 0V-112H3V0zM-9 0H9V-8H-9zM-14-112H14V-117H-14z" fill="var(--pole)" /><path d="M-13-126h0M13-126h0M0-136h0" stroke="#ffeab6" strokeWidth="17" strokeLinecap="round" /></At>
/** The railing of the boulevard. */
const Rail = ({ w, y }: { w: number; y: number }) => <><path d={parts(Math.ceil(w / 18), (i) => `M${i * 18 + 4} ${y + 9}h6q5 12 0 22t0 20h-6q-5-12 0-22t0-20z`)} fill="var(--rail)" /><path d={`M0 ${y}H${w}v9H0zM0 ${y + 50}H${w}v12H0z`} fill="var(--rail-top)" /></>
const Lights = ({ at, s = 1 }: { at: (readonly [number, number])[]; s?: number }) => <g className="bk-night" fill="none" strokeLinecap="round"><path d={dots(at)} stroke="#ffb04a" strokeWidth={17 * s} opacity=".28" /><path d={dots(at)} stroke="#ffe2a0" strokeWidth={5 * s} /></g>
/** What the fire throws on the water. */
const Red = (light: Omit<Parameters<typeof Gleam>[0], 'fill'>) => <Gleam {...light} fill="#f04a2e" />

const Paints = ({ id }: { id: Id }) => {
  const down = (name: string, stops: readonly (readonly [number, string, number?])[]) => <linearGradient id={id(name)} x1="0" y1="0" x2="0" y2="1">{stops.map(([at, color, o]) => <stop key={at} offset={at} stopColor={color} stopOpacity={o} />)}</linearGradient>
  return (
    <defs>
      {down('sky', [[0, paint('sky1')], [.34, paint('sky2')], [.56, paint('sky3')], [.68, paint('sky4')], [.74, paint('sky5')]])}
      {down('sea', [[0, paint('sea1')], [.24, paint('sea2')], [1, paint('sea3')]])}
      {down('heat', [[0, '#7a1020', .5], [.55, '#e0452a', .7], [.74, '#ff8a3c', .8]])}
      {down('glass', [[0, paint('tower1')], [.3, paint('tower2')], [.72, paint('tower3')], [1, paint('tower4')]])}
      {down('lights', [[0, '#4a1230'], [.16, '#8a162a'], [.42, '#de2a20'], [.66, '#f65a2c'], [.84, '#ffa04c'], [1, '#ffedc8']])}
      {down('hot', [[0, '#ff7a2e', 0], [.35, '#ff8a36', .75], [.75, '#ffc566', .95], [1, '#fff3d6', 1]])}
      {down('cold', [[0, '#0c1130', .9], [.5, '#3a0f2a', .55], [1, '#7d1428', 0]])}
      <linearGradient id={id('maiden')}><stop offset="0" stopColor="var(--maiden1)" /><stop offset=".5" stopColor="var(--maiden2)" /><stop offset="1" stopColor="var(--maiden3)" /></linearGradient>
      <radialGradient id={id('glow')}><stop offset="0" stopColor="#ff9a4a" stopOpacity=".75" /><stop offset=".4" stopColor="#f0663a" stopOpacity=".3" /><stop offset="1" stopColor="#f0663a" stopOpacity="0" /></radialGradient>
      <radialGradient id={id('lamp')}><stop offset="0" stopColor="#ffe2a0" stopOpacity=".75" /><stop offset=".35" stopColor="#ffc870" stopOpacity=".28" /><stop offset="1" stopColor="#ffc870" stopOpacity="0" /></radialGradient>
      {Object.entries(TOWERS).map(([kind, t]) => <clipPath key={kind} id={id(kind)}><path d={t.shape} /></clipPath>)}<clipPath id={id('ring')}><path d={RING} /></clipPath>
    </defs>
  )
}
const Moon = ({ x, y }: { x: number; y: number }) => <path d={`M${x} ${y}a42 42 0 1 0 31 71 48 48 0 0 1-31-71z`} fill="#ffeec9" />
const TOWN = { lit: 'var(--lit)' }

const Drawing = memo(function Drawing({ small }: { small: boolean }) {
  const id = (name: string) => `bk-${name}${small ? '-small' : ''}`
  return <>
    <Paints id={id} />
    <path d="M0 0H1600V1000H0z" fill={url(id('sky'))} />
    <g className="bk-day"><circle cx="1120" cy="150" r="54" fill="#fff8e0" /><Cloud x={430} y={84} s={.7} /><Cloud x={820} y={110} s={.9} o={.9} /><Cloud x={1290} y={220} s={.7} /><Cloud x={900} y={300} s={.45} o={.7} /></g>
    <g className="bk-night"><Stars n={100} w={1600} h={430} /><Moon x={1092} y={110} /></g>
    <path className="bk-heat" d="M0 0H1600V720H0z" fill={url(id('heat'))} /><circle className="bk-glow" cx="600" cy="460" r="400" fill={url(id('glow'))} />
    <path d="M0 720V580C90 550 170 516 260 506S470 522 590 528 800 560 900 606 1120 660 1600 664V720z" fill="var(--hill3)" />
    <At x={212} y={516} s={1.18}><TvTower /></At>
    <Blocks {...TOWN} seed={41} from={700} to={1600} base={690} low={40} high={104} fill="var(--town3)" chance={.26} />
    <At x={570} y={560} s={1.16}><FlameTowers id={id} /></At>
    <path d="M0 720V612C120 584 250 560 400 556S700 556 800 578 960 650 1100 694V720z" fill="var(--hill2)" />
    <Bushes at={[[300, 592, .5], [372, 590, .46], [470, 596, .4], [660, 600, .4], [800, 604, .5], [870, 630, .5]]} />
    <Palace x={498} y={622} s={1} w={84} floors={5} /><Palace x={650} y={624} s={1} w={84} floors={5} /><Palace x={574} y={622} s={.9} w={70} floors={2} /><Palace x={762} y={634} s={.9} w={76} floors={3} /><Palace x={392} y={624} s={.9} w={78} floors={2} />
    <path d="M0 720V640C120 610 240 606 380 616S660 620 800 636 960 680 1080 708V720z" fill="var(--hill1)" />
    <Bushes at={[[30, 660, .7], [180, 640, .6], [270, 642, .7], [350, 648, .6], [450, 648, .6], [540, 650, .7], [620, 652, .6], [710, 654, .7], [800, 664, .6], [890, 690, .6]]} />
    <Lights at={many(16, (i) => [200 + i * 44, 634 + Math.max(0, i - 11) * 9 + some(i, 2) * 8] as const)} s={.7} />
    <Blocks {...TOWN} seed={12} from={880} to={1600} base={704} low={34} high={112} fill="var(--town2)" chance={.33} />
    <At x={1104} y={706} s={1.02}><GlassTowers /></At>
    <Blocks {...TOWN} seed={5} from={0} to={1600} base={712} low={16} high={46} fill="var(--town1)" chance={.42} />
    <At x={112} y={618}><Wheel size={74} /></At><At x={420} y={712} s={.84}><Museum /></At><At x={900} y={712}><Maiden id={id} /></At>
    <Lights at={many(34, (i) => [20 + i * 47 + some(i, 4) * 16, 704] as const)} />
    <path d="M0 714H1600V1000H0z" fill={url(id('sea'))} /><path d="M0 708H1600v8H0z" fill="var(--shore)" opacity=".7" />
    <path d="M1176 726C1206 708 1266 702 1316 702S1446 708 1476 726L1460 734H1192z" fill="var(--quay)" /><At x={1326} y={714} s={1.08}><Crescent id={id} /></At>
    <g className="bk-red"><Red x={405} y={724} w={100} h={170} seed={3} n={20} o={.9} /><Red x={579} y={724} w={70} h={130} seed={9} n={15} o={.75} /><Red x={744} y={724} w={96} h={160} seed={7} n={19} o={.9} /></g>
    <Gleam x={1326} y={742} w={200} h={140} fill="var(--gleam)" seed={6} n={14} o={.55} /><Gleam x={112} y={724} w={110} h={90} fill="var(--gleam)" seed={5} n={8} o={.45} /><Gleam x={900} y={722} w={60} h={50} fill="var(--gleam2)" seed={2} n={7} />
    <At x={560} y={744} s={.2}><Boat /></At>
    <g transform="translate(0 776) scale(.42)"><Boats of="up" ahead={17} /></g><g transform="translate(0 842) scale(.78)"><Boats of="down" ahead={6} /></g>
    <path d="M0 940H1600V1000H0z" fill="var(--ground)" /><path className="bk-night" d="M0 890H1600V940H0z" fill="#0a0f28" opacity=".8" /><Rail w={1600} y={882} /><path d="M0 966H1600" stroke="var(--seam)" strokeWidth="2" />
    {[70, 410, 1190, 1400].map((x) => <Lamp key={x} id={id} x={x} y={946} />)}
    <Palm x={196} y={952} s={1.1} /><Palm x={296} y={956} s={.8} leaf={2} /><Palm x={1590} y={952} s={1.2} back /><Palm x={1524} y={956} s={.72} back leaf={2} />
    <Bush at={[250, 962, .9]} fill="var(--bush)" /><Bush at={[1556, 964, .9]} fill="var(--bush)" />
    <Fireworks spots={[[940, 250, 1.1, '#ff7a5c'], [1240, 300, 1, '#ffd36b'], [1380, 150, .8, '#7fd6e0'], [90, 260, .8, '#f59ad0']]} />
  </>
})

/** For a phone: the towers above, the Crescent by the water, and the boulevard in front. */
const Tall = memo(function Tall({ small }: { small: boolean }) {
  const id = (name: string) => `bk-${name}${small ? '-small' : ''}`
  return <>
    <Paints id={id} />
    <path d="M0 0H780V1700H0z" fill={url(id('sky'))} />
    <g className="bk-day"><circle cx="392" cy="430" r="54" fill="#fff8e0" /><Cloud x={470} y={350} s={.8} o={.9} /><Cloud x={196} y={480} s={.5} /></g>
    <g className="bk-night"><Stars n={90} w={780} h={720} /><Moon x={400} y={376} /></g>
    <path className="bk-heat" d="M0 0H780V1180H0z" fill={url(id('heat'))} /><circle className="bk-glow" cx="390" cy="780" r="480" fill={url(id('glow'))} />
    <path d="M0 1160V950C120 900 260 890 400 900S660 930 780 980V1160z" fill="var(--hill3)" />
    <At x={56} y={940} s={1.5}><TvTower /></At><At x={400} y={950} s={1.5}><FlameTowers id={id} /></At>
    <path d="M0 1180V980C140 950 300 940 440 946S680 976 780 1000V1180z" fill="var(--hill2)" />
    <Bushes at={[[60, 1000, .7], [150, 992, .6], [440, 996, .6], [720, 1010, .7]]} />
    <Palace x={306} y={1034} s={1.36} w={84} floors={5} /><Palace x={508} y={1038} s={1.36} w={84} floors={5} /><Palace x={406} y={1034} s={1.2} w={70} floors={2} /><Palace x={656} y={1044} s={1.2} w={76} floors={3} /><Palace x={160} y={1036} s={1.2} w={78} floors={2} />
    <path d="M0 1180V1046C140 1014 300 1018 440 1026S680 1040 780 1066V1180z" fill="var(--hill1)" />
    <Bushes at={[[30, 1062, .9], [230, 1056, .8], [330, 1060, .8], [430, 1062, .9], [540, 1066, .8], [650, 1072, .9], [750, 1084, .9]]} />
    <Lights at={many(11, (i) => [190 + i * 56, 1052 + some(i, 2) * 10] as const)} />
    <At x={470} y={1160} s={.78}><GlassTowers /></At>
    <Blocks {...TOWN} seed={9} from={0} to={780} base={1164} low={24} high={76} fill="var(--town1)" chance={.4} size={1.3} />
    <At x={112} y={1052}><Wheel size={92} /></At><At x={290} y={1164} s={.92}><Museum /></At><At x={404} y={1164} s={.9}><Maiden id={id} /></At>
    <Lights at={many(18, (i) => [16 + i * 44 + some(i, 4) * 14, 1154] as const)} s={1.2} />
    <path d="M0 1164H780V1700H0z" fill={url(id('sea'))} /><path d="M0 1158H780v8H0z" fill="var(--shore)" opacity=".7" />
    <path d="M476 1180C510 1160 580 1152 630 1152S750 1158 790 1176V1188H496z" fill="var(--quay)" /><At x={634} y={1168} s={1.14}><Crescent id={id} /></At>
    <g className="bk-red"><Red x={187} y={1176} w={140} h={260} seed={3} n={22} o={.9} /><Red x={412} y={1176} w={90} h={200} seed={9} n={17} o={.7} /></g>
    <Gleam x={634} y={1194} w={220} h={200} fill="var(--gleam)" seed={6} n={17} o={.55} />
    <At x={262} y={1262} s={.36}><Boat /></At>
    <g transform="translate(0 1310) scale(.52)"><Boats of="up" ahead={18} /></g><g transform="translate(0 1410) scale(.95)"><Boats of="down" ahead={17} /></g>
    <path d="M0 1566H780V1700H0z" fill="var(--ground)" /><path className="bk-night" d="M0 1518H780V1566H0z" fill="#0a0f28" opacity=".8" /><Rail w={780} y={1510} /><path d="M0 1610H780M0 1660H780" stroke="var(--seam)" strokeWidth="2" />
    <Lamp id={id} x={300} y={1576} s={1.25} /><Lamp id={id} x={556} y={1576} s={1.25} />
    <Palm x={70} y={1586} s={1.75} /><Palm x={724} y={1586} s={1.5} back /><Bush at={[90, 1600, 1.2]} fill="var(--bush)" /><Bush at={[716, 1600, 1.1]} fill="var(--bush)" />
    <Fireworks spots={[[400, 440, 1.1, '#ffd36b'], [620, 390, .9, '#7fd6e0'], [90, 390, .7, '#f59ad0']]} />
  </>
})

export const Baku = (props: LivingProps) => <Living name="baku" paces={PACES} {...props}>{props.tall ? <Tall small={!!props.small} /> : <Drawing small={!!props.small} />}</Living>
