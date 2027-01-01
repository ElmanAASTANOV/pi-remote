/**
 * The wallpaper Munich, by day in the light look and in the evening in the dark one. Light climbs the Olympic Tower as the
 * processor works, and fireworks go up when it is busy for long. The sky turns red with its heat. Light fills the halls
 * below the tents like memory, the two clocks of the Frauenkirche are the disk, and the swans are the network.
 * The wallpaper Olympic Park shows its tents alone, from close by. There, two pedal boats are the disk.
 */
import { memo } from 'react'
import type { Paces } from '../living'
import { fixed, Living, many, own, some, type LivingProps } from './Living'
import { At, box, Bush, Bushes, Cloud, Fireworks, Gleam, Gull, paint, parts, Stars, Trees, Veil, type Spot } from './scenery'

const PACES: Paces = {
  'mu-climb': { rate: (l) => 0.25 + l.cpu * 3 },
  'town-burst': { rate: () => 1, hidden: (l) => l.lava < 0.02 },
  'mu-hand': { rate: (_, of) => of * 5 },
  'mu-come': { rate: (_, of) => 0.3 + of * 1.5, hidden: (_, of) => of < 0.1 },
  'mu-go': { rate: (_, of) => 0.3 + of * 1.5, hidden: (_, of) => of < 0.1 },
  'mu-pedal': { rate: (_, of) => of * 3 },
  'mu-float': { rate: () => 1 },
  'town-twinkle': { rate: () => 1 },
  'town-glide': { rate: () => 1 },
  'town-flap': { rate: () => 1 },
  'town-bob': { rate: () => 0.8 },
  'town-shine': { rate: () => 1 },
  'town-drift': { rate: () => 1 },
}
type Id = (name: string) => string
type Point = [number, number]
const url = (id: string) => `url(#${id})`

// ---- the Alps

/** Mountains with light, shade and snow, from left to right. The first and the last peak lie outside the picture. */
function Alps({ peaks, base, snow }: { peaks: Point[]; base: number; snow: number }) {
  const between = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
  const valleys = peaks.slice(1).map((r, i): Point => { const l = peaks[i]!, low = Math.max(l[1], r[1]); return [(l[0] + r[0]) / 2 + (some(i, 4) - .5) * 30, low + (base - low) * (.36 + some(i, 8) * .2)] })
  const to = (...at: Point[]) => at.map(([x, y]) => `L${fixed(x)} ${fixed(y)}`).join('')
  let shade = '', light = '', dim = ''
  peaks.slice(1, -1).forEach((peak, i) => {
    const [x, y] = peak, down = (t: number) => y + (base - y) * t
    const t = snow * (.8 + some(i + 1, 3) * .5), l = between(peak, valleys[i]!, t), r = between(peak, valleys[i + 1]!, t), low = Math.max(l[1], r[1])
    shade += `M${x} ${y}${to(valleys[i + 1]!, [valleys[i + 1]![0] - 10, base], [x - 6, base], [x + 14, down(.62)], [x - 9, down(.36)], [x + 7, down(.18)])}z`
    light += `M${x} ${y}${to(l, [l[0] + (x - l[0]) * .3, l[1] - 4], [l[0] + (x - l[0]) * .5, low + 16], [l[0] + (x - l[0]) * .75, low - 10], [x + 1, low + 22], [x + 7, down(.18)])}z`
    dim += `M${x} ${y}${to(r, [r[0] + (x - r[0]) * .35, r[1] - 6], [r[0] + (x - r[0]) * .6, low + 12], [x + 1, low + 22], [x + 7, down(.18)])}z`
  })
  return <><path d={`M${peaks[0]![0]} ${base}${peaks.map((at, i) => to(at, ...(valleys[i] ? [valleys[i]!] : []))).join('')}V${base}z`} fill="var(--rock)" /><path d={shade} fill="var(--rock-side)" /><path d={light} fill="var(--snow)" /><path d={dim} fill="var(--snow-side)" /></>
}

// ---- the town

/** A tower of the Frauenkirche. Its clock turns while the disk reads or writes. */
const DomTower = ({ of }: { of: 'read' | 'write' }) => <>
  <path d="M-37-318H37V0H-37zM-31-352H31V-322H-31z" fill="var(--dom-a)" /><path d="M14-318H37V0H14zM10-352H31V-322H10z" fill="var(--dom-b)" opacity=".6" />
  <path d="M-39-64H39v5H-39zM-39-128H39v5H-39zM-39-192H39v5H-39zM-39-256H39v5H-39zM-41-322H41v8H-41zM-35-356H35v6H-35z" fill="var(--dom-trim)" />
  <path d={parts(3, (i) => `M-22 ${-76 - i * 64}v-30q7-12 14 0v30zM8 ${-76 - i * 64}v-30q7-12 14 0v30z`) + 'M-20-326v-16q5-8 10 0v16zM10-326v-16q5-8 10 0v16zM-5-326v-16q5-8 10 0v16z'} fill="var(--dom-hole)" />
  <circle cy="-285" r="19" fill="var(--dom-trim)" /><circle cy="-285" r="15.5" fill="#26364a" />
  <g transform="translate(0 -285)" data-of={of} fill="none" stroke="#f3d27a" strokeLinecap="round"><path d="M0 0L7 5" strokeWidth="3" /><path className="mu-hand" d="M0 0V-12" strokeWidth="2.2" /></g>
  <path d="M-33-356C-48-380-42-404-20-416-11-421-9-426-9-432H9C9-426 11-421 20-416 42-404 48-380 33-356z" fill="var(--dom-dome)" /><path d="M8-356C20-380 16-404 4-420 2-426 2-432 2-432H9C9-426 11-421 20-416 42-404 48-380 33-356zM-11-432H11L7-440H-7zM-6-440C-10-450-4-454 0-460 4-454 10-450 6-440z" fill="var(--dom-dome2)" />
  <circle cy="-464" r="5" fill="#f0c04c" /><path d="M0-468V-482M-4-476H4" stroke="#f0c04c" strokeWidth="2" />
</>
const Dom = () => <>
  <path d="M140-150L172-286H452L492-150z" fill="var(--dom-roof)" /><path d="M452-286L492-150H440L424-286zM220-236l9-16 9 16v10h-18zM300-236l9-16 9 16v10h-18zM380-236l9-16 9 16v10h-18z" fill="var(--dom-roof2)" />
  <path d="M146-152H486V0H146zM37-196H87V0H37z" fill="var(--dom-a)" /><path d={parts(7, (i) => box(146 + i * 46, -150, 8, 150))} fill="var(--dom-b)" opacity=".7" /><path d="M146-154H490v8H146z" fill="var(--dom-trim)" />
  <path d={parts(7, (i) => `M${164 + i * 46}-14v-92q12-22 24 0v92z`) + 'M46 0V-70Q62-98 78-70V0zM49-140a13 13 0 1 1 26 0 13 13 0 1 1-26 0z'} fill="var(--dom-hole)" /><path d="M34-196L62-262 90-196z" fill="var(--dom-roof)" />
  <DomTower of="read" /><At x={124} y={0}><DomTower of="write" /></At>
</>
const spike = (x: number, y: number, h: number, w = 7) => `M${x - w} ${y}L${x} ${y - h}L${x + w} ${y}z`
/** The New Town Hall, with a short piece of its long front. */
const TownHall = () => <>
  {[-160, 40].map((x) => <g key={x}>
    <path d={box(x, -128, 120, 128) + parts(3, (i) => `M${x + i * 40}-128l20-40 20 40z`)} fill="var(--hall-a)" /><path d={parts(4, (i) => spike(x + i * 40, -126, 50, 5)) + box(x, -88, 120, 3) + box(x, -52, 120, 3)} fill="var(--hall-b)" />
    <path d={parts(3, (i) => parts(3, (f) => `M${x + 8 + i * 40} ${-92 + f * 36}v-18q5-8 10 0v18zM${x + 22 + i * 40} ${-92 + f * 36}v-18q5-8 10 0v18z`) + `M${x + 16 + i * 40}-128v-12q4-6 8 0v12z`)} fill="var(--hall-hole)" />
  </g>)}
  <path d="M-40-270H40V0H-40zM-25-330H25V-270H-25z" fill="var(--hall-a)" /><path d="M14-270H40V0H14zM8-330H25V-270H8z" fill="var(--hall-b)" opacity=".55" />
  <path d={`M-42-152H42v4H-42zM-42-212H42v4H-42zM-42-272H42v4H-42z${spike(-40, -268, 66)}${spike(40, -268, 66)}${spike(-22, -270, 42, 5)}${spike(22, -270, 42, 5)}${spike(-25, -328, 40, 5)}${spike(25, -328, 40, 5)}`} fill="var(--hall-b)" />
  <path d="M-26-226v-30q7-12 14 0v30zM-7-226v-30q7-12 14 0v30zM12-226v-30q7-12 14 0v30zM-24-100v-36q8-14 16 0v36zM8-100v-36q8-14 16 0v36zM-15-278v-32q5-9 10 0v32zM5-278v-32q5-9 10 0v32zM-28-30v-36q8-10 16 0v36zM-8-30v-36q8-10 16 0v36zM12-30v-36q8-10 16 0v36z" fill="var(--hall-hole)" />
  <circle cy="-180" r="19" fill="var(--hall-b)" /><circle cy="-180" r="15" fill="#26364a" /><path d="M0-180V-191M0-180L-7-175" stroke="#f3d27a" strokeWidth="2.4" strokeLinecap="round" />
  <path d="M-20-330L0-422 20-330z" fill="var(--hall-dome)" /><path d="M0-422L20-330H4z" fill="var(--hall-dome2)" /><path d="M0-424V-438" stroke="#f0c04c" strokeWidth="3.5" strokeLinecap="round" />
</>
/** The Olympic Tower. Lights run up its shaft. */
const OlympicTower = ({ id }: { id: Id }) => <>
  <circle className="mu-halo" cy="-500" r="150" fill={url(id('halo'))} />
  <path d="M-15 0L-9-470H9L15 0zM-34-470H34L40-486H-40zM-40-486H40V-500H-40zM-30-500H30V-508H-30zM-42-508H42V-524H-42zM-36-524H36L28-536H-28zM-7-536H7L5-600H-5z" fill="var(--tower)" /><path d="M3 0L2-470H9L15 0z" fill="var(--tower-side)" /><path d="M6-470H34L40-486V-500H30V-508H42V-524H36L28-536H6z" fill="var(--tower-side)" opacity=".7" />
  <path className="mu-rings" d="M-38-497H38v7H-38zM-40-520H40v7H-40z" fill="var(--rings)" />
  <g className="mu-run" clipPath={url(id('shaft'))}>{many(5, (i) => <path key={i} className="mu-climb" style={own({}, i * 1.6)} d="M-15 0H15V-46H-15z" fill={url(id('climb'))} />)}</g>
  <path d="M-3-700H3V-600H-3z" fill="#f4efe6" /><path d="M-3-644H3v18H-3zM-3-680H3v18H-3z" fill="#d1483b" /><circle cy="-702" r="4.500" fill="#ff6a55" />
</>

// ---- the tents of the Olympic Park

const bend = (a: Point, c: Point, b: Point, t: number): Point => [(1 - t) ** 2 * a[0] + 2 * t * (1 - t) * c[0] + t * t * b[0], (1 - t) ** 2 * a[1] + 2 * t * (1 - t) * c[1] + t * t * b[1]]
const at = (p: Point) => `${fixed(p[0])} ${fixed(p[1])}`
/** One sail of the roof: a net that hangs from `top` and is held at `left` and `right`. */
function Tent({ top, left, right, up, n, fill }: { top: Point; left: Point; right: Point; up: number; n: number; fill: string }) {
  const hang = (end: Point): Point => [top[0] + (end[0] - top[0]) * .26, top[1] + (end[1] - top[1]) * .84]
  const [cl, cr] = [hang(left), hang(right)]
  const row = (s: number): [Point, Point, Point] => { const a = bend(top, cl, left, s), b = bend(top, cr, right, s); return [a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - up * s * s + 104 * s * (1 - s)], b] }
  const net = parts(n, (i) => { const [a, m, b] = row((i + 1) / (n + 1)); return `M${at(a)}Q${at(m)} ${at(b)}` }) + parts(n, (i) => parts(7, (s) => `${s ? 'L' : 'M'}${at(bend(...row(s / 6), (i + 1) / (n + 1)))}`))
  const edge = `M${at(top)}Q${at(cl)} ${at(left)}Q${at(row(1)[1])} ${at(right)}Q${at(cr)} ${at(top)}z`
  return <><path d={edge} fill={fill} /><path className="mu-show" d={edge} fill="#b27cff" /><path d={net} fill="none" stroke="#3f6672" strokeWidth="1.3" opacity=".42" /><path d={edge} fill="none" stroke="#f7fbf8" strokeWidth="3.5" /></>
}
const MASTS = [[100, 750, 60, 430, 9], [520, 756, 486, 372, 11], [786, 752, 812, 350, 11], [1040, 756, 1076, 470, 9]] as const
const HALLS = 'M120 764V666Q295 618 470 666V764zM560 764V646Q770 598 980 646V764z'
/** All the roofs of the park, as one sees them across the lake. */
const ManyTents = ({ id }: { id: Id }) => <>
  <path d={HALLS} fill="var(--dim)" /><g clipPath={url(id('halls'))}><path className="mu-fill mu-fill-wide" d="M110 610H990V764H110z" fill={url(id('light'))} /></g>
  <path d={parts(17, (i) => `M${130 + i * 20} 764V662`) + parts(20, (i) => `M${570 + i * 20} 764V642`) + 'M120 712H470M560 704H980'} stroke="var(--frame)" strokeWidth="2" opacity=".6" />
  <path d={MASTS.map(([x, y, a, b, w]) => `M${x - w} ${y}L${a - 3} ${b}H${a + 3}L${x + w} ${y}z`).join('')} fill="#dfe6e4" /><path d={MASTS.map(([x, y, a, b, w]) => `M${x + 1} ${y}L${a} ${b}H${a + 3}L${x + w} ${y}z`).join('')} fill="#8ba3ab" />
  <path d="M60 430L-40 720M486 372L290 540M486 372L640 548M812 350L640 548M1076 470L1190 722" stroke="#f0f4ee" strokeWidth="2" opacity=".75" />
  <Tent top={[60, 440]} left={[-60, 690]} right={[250, 640]} up={30} n={7} fill={url(id('tent2'))} /><Tent top={[290, 540]} left={[110, 700]} right={[520, 690]} up={60} n={8} fill={url(id('tent1'))} /><Tent top={[486, 384]} left={[330, 690]} right={[680, 664]} up={70} n={9} fill={url(id('tent2'))} />
  <Tent top={[1076, 480]} left={[890, 690]} right={[1190, 722]} up={44} n={7} fill={url(id('tent2'))} /><Tent top={[812, 362]} left={[590, 700]} right={[1010, 690]} up={74} n={11} fill={url(id('tent1'))} /><Tent top={[640, 548]} left={[500, 716]} right={[800, 716]} up={46} n={7} fill={url(id('tent1'))} />
</>
const HALL = 'M60 776V676Q310 628 560 676V776z'
const Tents = ({ id }: { id: Id }) => <>
  <path d={HALL} fill="var(--dim)" /><g clipPath={url(id('hall'))}><path className="mu-fill" d="M50 640H570V776H50z" fill={url(id('light'))} /></g>
  <path d={parts(24, (i) => `M${72 + i * 21} 776V668`) + 'M60 724H560'} stroke="var(--frame)" strokeWidth="2" opacity=".6" />
  <path d="M179 776L147 420H153L201 776zM448 776L487 386H493L472 776z" fill="#dfe6e4" /><path d="M192 776L150 420H153L201 776zM461 776L490 386H493L472 776z" fill="#8ba3ab" />
  <path d="M150 420L-60 708M150 420L320 600M490 386L320 600" stroke="#f0f4ee" strokeWidth="2" opacity=".75" />
  <Tent top={[150, 430]} left={[-60, 708]} right={[340, 690]} up={66} n={8} fill={url(id('tent2'))} /><Tent top={[490, 396]} left={[250, 716]} right={[690, 716]} up={80} n={10} fill={url(id('tent1'))} /><Tent top={[320, 600]} left={[150, 738]} right={[500, 738]} up={46} n={6} fill={url(id('tent1'))} />
</>

// ---- the lake, and the sky

const Swan = ({ back = false }: { back?: boolean }) => <g transform={back ? 'scale(-1 1)' : undefined}><g className="town-bob"><path d="M-30 0C-36-18-22-26-6-22 6-20 10-24 8-36 6-50 14-58 24-54 30-52 30-46 26-44 20-46 17-42 19-34 22-18 20 0 4 2H-22z" fill="#fdfaf2" /><path d="M25-52L36-46 26-45z" fill="#e8833a" /><path d="M-28-8C-20-20-6-20 4-10-6-6-18-4-28-8z" fill="#d6dfe2" /></g><path d="M-44 5H40" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" opacity=".6" /></g>
/** Swans that come or go, one after the other. */
const Swans = ({ of, ahead }: { of: 'down' | 'up'; ahead: number }) => <g className="mu-lane" data-of={of}>{[0, 1].map((i) => <g key={i} className={of === 'down' ? 'mu-come' : 'mu-go'} style={own({}, ahead + i * 30)}><Swan back={of === 'down'} /></g>)}</g>
/** One of the two boats that go to and fro while the disk reads or writes. */
const PedalBoat = ({ of, fill }: { of: 'read' | 'write'; fill: string }) => <g data-of={of}><g className="mu-pedal"><path d="M-14-34h0M12-34h0" stroke="#3a3340" strokeWidth="13" strokeLinecap="round" /><path d="M-22-8C-22-26-8-28-7-8zM4-8C4-26 19-28 20-8z" fill="#3a3340" /><path d="M-46-12H46L38 4H-36z" fill={fill} /><path d="M-46-12H46L44-7H-43z" fill="#fff" opacity=".7" /><path d="M-58 6H54" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" opacity=".6" /></g></g>
/** A balloon with the lozenges of Bavaria. */
const Balloon = ({ id, x, y, s }: { id: Id; x: number; y: number; s: number }) => <At x={x} y={y} s={s}><g className="mu-float">
  <g clipPath={url(id('balloon'))}><path d="M-90-156H90V24H-90z" fill="#fbf8ee" /><path d={parts(5, (j) => parts(7, (i) => `M${-75 + i * 30 - 15} ${-160 + j * 50}l15 25-15 25-15-25z`))} fill="#2f7fc1" /><path d="M20-156C64-120 52-40 8 24H90V-156z" fill="#12324f" opacity=".18" /></g>
  <path d="M-16 20L-11 44M16 20L11 44M0 20V44" stroke="#6b4a35" strokeWidth="2" /><path d="M-14 44H14L11 64H-11z" fill="#9a6238" />
</g></At>
const Firs = ({ spots }: { spots: readonly Spot[] }) => spots.map(([x, y, s], i) => <At key={x} x={x} y={y} s={s}><path d="M-5 0V-24H5V0z" fill="var(--trunk)" /><path d="M0-190L26-128H14L40-76H22L54-18H-54L-22-76H-40L-14-128H-26z" fill={paint(`fir${1 + (i % 2)}`)} /></At>)

const Paints = ({ id }: { id: Id }) => {
  const down = (name: string, stops: readonly (readonly [number, string, number?])[]) => <linearGradient id={id(name)} x1="0" y1="0" x2="0" y2="1">{stops.map(([at, color, o]) => <stop key={at} offset={at} stopColor={color} stopOpacity={o} />)}</linearGradient>
  const round = (name: string, color: string, o: number) => <radialGradient id={id(name)}><stop offset="0" stopColor={color} stopOpacity={o} /><stop offset="1" stopColor={color} stopOpacity="0" /></radialGradient>
  return (
    <defs>
      {down('sky', [[0, paint('sky1')], [.29, paint('sky2')], [.47, paint('sky3')], [.58, paint('sky4')], [.66, paint('sky5')]])}
      {down('haze', [[0, paint('sky5'), 0], [1, paint('sky5'), .7]])}{down('heat', [[0, '#8a1f2c', .5], [1, '#ff7a3c', .85]])}
      {down('lake', [[0, paint('lake1')], [.3, paint('lake2')], [1, paint('lake3')]])}
      {down('tent1', [[0, paint('tent1'), .96], [.5, paint('tent2'), .92], [1, paint('tent3'), .9]])}{down('tent2', [[0, paint('tent2'), .94], [1, paint('tent4'), .91]])}
      {down('light', [[0, '#ffe09a'], [1, '#f5a552']])}{down('climb', [[0, '#fff0b0', 1], [1, '#ffc24a', 0]])}
      {round('glow', '#ffe2a8', .7)}{round('halo', '#ffd98a', .8)}
      <clipPath id={id('hall')}><path d={HALL} /></clipPath><clipPath id={id('halls')}><path d={HALLS} /></clipPath><clipPath id={id('shaft')}><path d="M-15 0L-9-470H9L15 0z" /></clipPath>
      <clipPath id={id('balloon')}><path d="M0-150C60-150 84-104 78-66 72-32 34-4 18 18H-18C-34-4-72-32-78-66-84-104-60-150 0-150z" /></clipPath>
    </defs>
  )
}

const Drawing = memo(function Drawing({ small }: { small: boolean }) {
  const id = (name: string) => `mu-${name}${small ? '-small' : ''}`
  return <>
    <Paints id={id} />
    <path d="M0 0H1600V1000H0z" fill={url(id('sky'))} />
    <g className="mu-night"><Stars n={60} w={1600} h={260} /><Veil d="M560 190C700 176 820 186 960 172 880 196 690 204 560 190zM120 300C240 290 350 298 470 286 390 308 230 312 120 300z" /><circle cx="330" cy="520" r="320" fill={url(id('glow'))} /><circle cx="330" cy="520" r="52" fill="#fff2d2" /></g>
    <g className="mu-day"><circle cx="1130" cy="170" r="56" fill="#fff6dc" /><Cloud x={150} y={130} s={1.1} o={.9} /><Cloud x={760} y={96} s={.8} /><Cloud x={1210} y={290} s={.5} o={.75} /></g>
    <Alps peaks={[[-120, 520], [90, 452], [330, 530], [560, 430], [820, 516], [1060, 440], [1290, 524], [1500, 446], [1740, 520]]} base={720} snow={.4} />
    <path d="M0 500H1600V730H0z" fill={url(id('haze'))} /><path className="mu-heat" d="M0 0H1600V740H0z" fill={url(id('heat'))} />
    <path d="M0 790V690C220 664 440 682 660 674S1100 660 1320 672 1500 680 1600 670V790z" fill="var(--hill)" />
    <At x={690} y={752} s={.84}><Dom /></At><At x={1230} y={752} s={.68}><TownHall /></At>
    <Bushes at={[[610, 776, .6], [700, 776, .5], [800, 776, .54], [900, 776, .5], [1000, 776, .56], [1100, 774, .6], [1180, 774, .5], [1270, 772, .56]]} side="var(--tree3)" />
    <path d="M0 812V752C300 766 620 772 900 768S1380 752 1600 740V812z" fill="var(--bank)" />
    <At x={1450} y={776} s={.9}><OlympicTower id={id} /></At><Trees at={[[1374, 784, .7], [1540, 782, .8]]} />
    <At x={70} y={222} s={.74}><Tents id={id} /></At>
    <path d="M0 800H1600V1000H0z" fill={url(id('lake'))} /><path className="mu-flood" d="M0 776H1600v40H0z" fill="var(--lake1)" /><path d="M0 798H1600v5H0z" fill="var(--shore)" opacity=".6" />
    <Gleam x={300} y={810} w={360} h={120} fill="var(--gleam)" seed={4} n={12} /><Gleam x={1450} y={810} w={60} h={150} fill="var(--gleam)" seed={6} n={11} o={.5} /><Gleam x={860} y={814} w={280} h={100} fill="#fff" seed={8} n={6} o={.3} />
    <At x={880} y={880} s={.7}><Swan /></At>
    <g transform="translate(0 850) scale(.5)"><Swans of="up" ahead={9} /></g><g transform="translate(0 920)"><Swans of="down" ahead={2} /></g>
    <path d="M0 1000V926C90 906 210 924 330 952S560 984 700 1000zM960 1000C1120 978 1270 950 1400 932S1560 920 1600 922V1000z" fill="var(--front)" />
    <Firs spots={[[60, 962, 1], [140, 970, .74], [1530, 964, 1], [1452, 972, .7]]} /><Bush at={[20, 1004, .8]} fill="var(--bush)" /><Bush at={[1590, 1006, .9]} fill="var(--bush)" />
    <g className="mu-day"><Balloon id={id} x={470} y={340} s={.62} /><Balloon id={id} x={1000} y={330} s={.34} /></g><g className="mu-night"><Gull at={[960, 300, .8]} /><Gull at={[1016, 278, .6]} /></g>
    <Fireworks spots={[[1180, 230, 1.1, '#ff7a5c'], [940, 160, .9, '#ffd36b'], [1330, 110, .8, '#7fd6e0'], [620, 210, .8, '#f59ad0']]} />
  </>
})

/** For a phone: the two towers of the church and the Olympic Tower, with the tents in front of them. */
const Tall = memo(function Tall({ small }: { small: boolean }) {
  const id = (name: string) => `mu-${name}${small ? '-small' : ''}`
  return <>
    <Paints id={id} />
    <path d="M0 0H780V1700H0z" fill={url(id('sky'))} />
    <g className="mu-night"><Stars n={56} w={780} h={420} /><Veil d="M60 520C180 506 320 516 440 502 360 526 180 532 60 520z" /><circle cx="470" cy="850" r="340" fill={url(id('glow'))} /><circle cx="470" cy="850" r="58" fill="#fff2d2" /></g>
    <g className="mu-day"><circle cx="180" cy="440" r="58" fill="#fff6dc" /><Cloud x={250} y={370} s={.8} o={.9} /><Cloud x={520} y={590} s={.5} /></g>
    <Alps peaks={[[-150, 880], [60, 790], [270, 890], [470, 780], [690, 880], [900, 790]]} base={1170} snow={.36} />
    <path d="M0 920H780V1180H0z" fill={url(id('haze'))} /><path className="mu-heat" d="M0 0H780V1200H0z" fill={url(id('heat'))} />
    <path d="M0 1260V1130C160 1104 340 1120 500 1112S700 1106 780 1110V1260z" fill="var(--hill)" />
    <At x={130} y={1216} s={1.02}><Dom /></At>
    <Bushes at={[[30, 1226, .8], [110, 1232, .7], [200, 1232, .74], [290, 1232, .7], [560, 1230, .7], [650, 1230, .8]]} side="var(--tree3)" />
    <path d="M0 1310V1216C200 1230 400 1236 560 1228S720 1212 780 1208V1310z" fill="var(--bank)" />
    <At x={696} y={1250} s={1.1}><OlympicTower id={id} /></At><Trees at={[[756, 1266, .9], [40, 1268, .9]]} />
    <At x={170} y={700} s={.74}><Tents id={id} /></At>
    <path d="M0 1284H780V1700H0z" fill={url(id('lake'))} /><path className="mu-flood" d="M0 1256H780v50H0z" fill="var(--lake1)" /><path d="M0 1282H780v6H0z" fill="var(--shore)" opacity=".6" />
    <Gleam x={400} y={1296} w={360} h={170} fill="var(--gleam)" seed={4} n={14} /><Gleam x={696} y={1296} w={70} h={240} fill="var(--gleam)" seed={6} n={14} o={.5} />
    <At x={300} y={1420} s={.9}><Swan /></At>
    <g transform="translate(0 1360) scale(.7)"><Swans of="up" ahead={10} /></g><g transform="translate(0 1490) scale(1.3)"><Swans of="down" ahead={8} /></g>
    <path d="M0 1700V1560C100 1540 220 1566 320 1610S460 1670 560 1700zM380 1700C500 1650 620 1610 780 1592V1700z" fill="var(--front)" />
    <Firs spots={[[80, 1610, 1.5], [184, 1622, 1.1], [716, 1640, 1.2]]} /><Bush at={[20, 1696, 1.2]} fill="var(--bush)" /><Bush at={[740, 1706, 1.2]} fill="var(--bush)" />
    <g className="mu-day"><Balloon id={id} x={420} y={640} s={.8} /></g>
    <Fireworks spots={[[300, 400, 1.3, '#ffd36b'], [560, 560, 1.1, '#ff7a5c'], [130, 590, 1, '#7fd6e0']]} />
  </>
})

// ---- the Olympic Park alone

const Park = memo(function Park({ small }: { small: boolean }) {
  const id = (name: string) => `op-${name}${small ? '-small' : ''}`
  return <>
    <Paints id={id} />
    <path d="M0 0H1600V1000H0z" fill={url(id('sky'))} />
    <g className="mu-night"><Stars n={60} w={1600} h={240} /><Veil d="M260 300C420 284 560 296 720 280 620 306 420 314 260 300zM760 190C880 180 990 188 1110 176 1030 198 870 202 760 190z" /><circle cx="330" cy="560" r="300" fill={url(id('glow'))} /><circle cx="330" cy="566" r="54" fill="#fff2d2" /></g>
    <g className="mu-day"><circle cx="330" cy="200" r="56" fill="#fff6dc" /><Cloud x={480} y={120} s={1} o={.9} /><Cloud x={900} y={200} s={.7} /><Cloud x={1290} y={130} s={.9} /></g>
    <Alps peaks={[[-90, 600], [90, 540], [300, 596], [520, 530], [740, 590], [960, 534], [1180, 592], [1400, 544], [1680, 590]]} base={720} snow={.38} />
    <path d="M0 540H1600V730H0z" fill={url(id('haze'))} /><path className="mu-heat" d="M0 0H1600V760H0z" fill={url(id('heat'))} />
    <path d="M0 790V664C180 644 380 668 600 672S1000 654 1200 644 1480 604 1600 610V790z" fill="var(--hill)" />
    <At x={1230} y={756} s={.96}><OlympicTower id={id} /></At>
    <path d="M980 790C1120 700 1300 648 1420 642S1560 656 1600 666V790z" fill="var(--bank)" /><Trees at={[[1380, 660, .46], [1440, 656, .5], [1500, 662, .48], [1560, 672, .54], [1320, 682, .44]]} />
    <ManyTents id={id} />
    <path d="M0 800V752C260 766 520 774 760 768S1300 756 1600 758V800z" fill="var(--bank)" /><Trees at={[[40, 772, .6], [1190, 772, .6], [1310, 774, .8], [1420, 772, .7], [1540, 774, .9]]} />
    <path d="M0 786H1600V1000H0z" fill={url(id('lake'))} /><path className="mu-flood" d="M0 762H1600v40H0z" fill="var(--lake1)" /><path d="M0 784H1600v5H0z" fill="var(--shore)" opacity=".6" />
    <Gleam x={300} y={796} w={300} h={130} fill="var(--gleam)" seed={2} n={11} /><Gleam x={770} y={796} w={380} h={130} fill="var(--gleam)" seed={4} n={13} /><Gleam x={1230} y={796} w={60} h={170} fill="var(--gleam)" seed={6} n={12} o={.5} />
    <At x={430} y={838} s={.62}><PedalBoat of="read" fill="#3f86c0" /></At><At x={1060} y={846} s={.68}><PedalBoat of="write" fill="#e0793c" /></At>
    <At x={720} y={872} s={.7}><Swan /></At><g transform="translate(0 826) scale(.42)"><Swans of="up" ahead={9} /></g><g transform="translate(0 924)"><Swans of="down" ahead={14} /></g>
    <path d="M0 1000V912C90 892 210 912 330 944S560 980 700 1000zM960 1000C1120 968 1270 934 1400 912S1560 900 1600 904V1000z" fill="var(--front)" />
    <Firs spots={[[86, 950, 1.3], [186, 958, .95], [6, 958, 1], [1510, 948, 1.35], [1416, 956, .9], [1592, 956, 1]]} />{[[20, 996, .9], [316, 1006, .8], [1280, 1008, .9], [1586, 1004, .9]].map((spot) => <Bush key={`${spot}`} at={spot as unknown as Spot} fill="var(--bush)" />)}
    <g className="mu-night"><Gull at={[960, 290, .8]} /><Gull at={[1016, 266, .6]} /></g><g className="mu-day"><Balloon id={id} x={690} y={300} s={.5} /></g>
    <Fireworks spots={[[960, 200, 1.1, '#ff7a5c'], [640, 180, .9, '#ffd36b'], [1400, 300, .9, '#7fd6e0'], [330, 260, .8, '#f59ad0']]} />
  </>
})
const ParkTall = memo(function ParkTall({ small }: { small: boolean }) {
  const id = (name: string) => `op-${name}${small ? '-small' : ''}`
  return <>
    <Paints id={id} />
    <path d="M0 0H780V1700H0z" fill={url(id('sky'))} />
    <g className="mu-night"><Stars n={56} w={780} h={420} /><Veil d="M60 520C180 506 320 516 440 502 360 526 180 532 60 520zM120 740C260 724 380 736 500 720 420 746 240 752 120 740z" /><circle cx="190" cy="960" r="330" fill={url(id('glow'))} /><circle cx="190" cy="960" r="58" fill="#fff2d2" /></g>
    <g className="mu-day"><circle cx="180" cy="460" r="58" fill="#fff6dc" /><Cloud x={250} y={390} s={.8} o={.9} /><Cloud x={60} y={640} s={.6} /></g>
    <Alps peaks={[[-120, 1000], [90, 920], [290, 990], [480, 910], [680, 984], [880, 920]]} base={1160} snow={.36} />
    <path d="M0 980H780V1170H0z" fill={url(id('haze'))} /><path className="mu-heat" d="M0 0H780V1200H0z" fill={url(id('heat'))} />
    <path d="M0 1240V1090C160 1070 320 1094 480 1080S700 1040 780 1040V1240z" fill="var(--hill)" />
    <At x={640} y={1200} s={1.2}><OlympicTower id={id} /></At><path d="M420 1240C540 1130 680 1086 780 1090V1240z" fill="var(--bank)" /><Trees at={[[700, 1124, .6], [756, 1116, .7]]} />
    <At x={20} y={436}><Tents id={id} /></At>
    <path d="M0 1260V1200C160 1210 340 1220 500 1214S700 1204 780 1204V1260z" fill="var(--bank)" /><Trees at={[[660, 1222, .8], [744, 1224, 1], [26, 1222, .8]]} />
    <path d="M0 1240H780V1700H0z" fill={url(id('lake'))} /><path className="mu-flood" d="M0 1212H780v50H0z" fill="var(--lake1)" /><path d="M0 1238H780v6H0z" fill="var(--shore)" opacity=".6" />
    <Gleam x={330} y={1250} w={420} h={190} fill="var(--gleam)" seed={4} n={15} /><Gleam x={640} y={1250} w={80} h={280} fill="var(--gleam)" seed={6} n={15} o={.5} />
    <At x={250} y={1322} s={.9}><PedalBoat of="read" fill="#3f86c0" /></At><At x={540} y={1400} s={1.05}><PedalBoat of="write" fill="#e0793c" /></At>
    <At x={350} y={1420} s={.9}><Swan /></At><g transform="translate(0 1310) scale(.6)"><Swans of="up" ahead={10} /></g><g transform="translate(0 1500) scale(1.3)"><Swans of="down" ahead={8} /></g>
    <path d="M0 1700V1540C100 1520 220 1550 320 1600S460 1664 560 1700zM380 1700C500 1646 620 1600 780 1580V1700z" fill="var(--front)" />
    <Firs spots={[[86, 1590, 1.9], [200, 1604, 1.35], [716, 1626, 1.45]]} /><Bush at={[20, 1690, 1.2]} fill="var(--bush)" /><Bush at={[260, 1706, 1]} fill="var(--bush)" /><Bush at={[736, 1702, 1.2]} fill="var(--bush)" />
    <g className="mu-day"><Balloon id={id} x={360} y={690} s={.72} /></g>
    <Fireworks spots={[[300, 420, 1.3, '#ffd36b'], [520, 590, 1.1, '#ff7a5c'], [130, 640, 1, '#7fd6e0']]} />
  </>
})

export const Munich = (props: LivingProps) => <Living name="munich" paces={PACES} {...props}>{props.tall ? <Tall small={!!props.small} /> : <Drawing small={!!props.small} />}</Living>
export const OlympicPark = (props: LivingProps) => <Living name="munich" paces={PACES} {...props}>{props.tall ? <ParkTall small={!!props.small} /> : <Park small={!!props.small} />}</Living>
