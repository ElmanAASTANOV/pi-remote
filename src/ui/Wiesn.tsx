/**
 * The wallpaper Oktoberfest, by day in the light look and by night in the dark one. The Ferris wheel turns as the processor
 * works, and fireworks go up when it is busy for long. The sky turns red with its heat. The giant mug fills like memory and
 * foams over when memory is full, the swing carousel is the disk, and the trains of the roller coaster are the network.
 */
import { memo, type ReactNode } from 'react'
import type { Paces } from '../living'
import { fixed, Living, many, own, some, type LivingProps } from './Living'
import { At, Blocks, box, Bushes, Cloud, dots, Fireworks, parts, Stars } from './scenery'

const wheel = (l: { cpu: number }) => 0.25 + l.cpu * 5
const swings = (l: { read: number; write: number }) => 0.15 + Math.max(l.read, l.write) * 2
const PACES: Paces = {
  'wi-wheel': { rate: wheel }, 'wi-level': { rate: wheel },
  'wi-chain': { rate: swings }, 'wi-seat': { rate: swings },
  'wi-come': { rate: (_, of) => 0.4 + of * 2, hidden: (_, of) => of < 0.1 },
  'wi-go': { rate: (_, of) => 0.4 + of * 2, hidden: (_, of) => of < 0.1 },
  'wi-cheer': { rate: () => 1 },
  'wi-blink': { rate: () => 1 },
  'town-twinkle': { rate: () => 1 },
  'town-burst': { rate: () => 1, hidden: (l) => l.lava < 0.02 },
  'town-drift': { rate: () => 1 },
}
type Id = (name: string) => string
const url = (id: string) => `url(#${id})`
const round = (i: number, n: number, r: number) => [Math.cos(i / n * Math.PI * 2) * r, Math.sin(i / n * Math.PI * 2) * r] as const
const spot = (i: number, n: number, r: number) => round(i, n, r).map(fixed).join(' ')

const CARS = ['#e0483c', '#f2b63c', '#3f9ac4', '#4fa667', '#f4efe2', '#e87f38']
/** The Ferris wheel, 580 wide. Its cars stay level while it turns. */
const Wheel = () => <>
  <path d="M0 0L-162 354M0 0L162 354M-104 226H104" stroke="var(--legs)" strokeWidth="14" /><path d="M0 0L-162 354M0 0L162 354" stroke="#ffd98a" strokeWidth="8" strokeDasharray="2 17" strokeLinecap="round" />
  <g className="wi-wheel" fill="none">
    <circle r="290" stroke="var(--rim)" strokeWidth="5" /><circle r="270" stroke="var(--rim)" strokeWidth="3" /><circle r="145" stroke="var(--rim2)" strokeWidth="2" />
    <path d={parts(16, (i) => `M${spot(i, 16, 145)}L${spot(i + .5, 16, 270)}L${spot(i + 1, 16, 145)}`)} stroke="var(--rim2)" strokeWidth="1.6" /><path d={parts(16, (i) => `M0 0L${spot(i, 16, 290)}`)} stroke="var(--rim)" strokeWidth="3" />
    <g strokeLinecap="round"><path d={dots(many(32, (i) => round(i, 32, 290)))} stroke="#ffe08a" strokeWidth="9" /><path d={dots(many(32, (i) => round(i + .5, 32, 290)))} stroke="#ff8a5c" strokeWidth="9" /><path d={dots(many(64, (i) => round(i % 16, 16, 70 + Math.floor(i / 16) * 52)))} stroke="#ffe9ae" strokeWidth="6" /></g>
    {many(16, (i) => { const [x, y] = round(i, 16, 290), fill = CARS[i % 6]; return <g key={i} transform={`translate(${fixed(x)} ${fixed(y)})`}><g className="wi-level"><path d="M0 0V14M-20 16V34M20 16V34" stroke="var(--rim)" strokeWidth="2.5" /><path d="M-18 18H18V34H-18z" fill="#ffe4a0" opacity=".55" /><path d="M-24 16Q0-6 24 16zM-25 34H25L19 52H-19z" fill={fill} /><path d="M-24 38H24" stroke="#fff4d6" strokeWidth="2.5" /></g></g> })}
  </g>
  <circle r="26" fill="#e0483c" /><circle r="16" fill="#ffe08a" />
</>
/** The swing carousel. Seen from the side, a seat on its circle goes to and fro. */
const Swings = () => <>
  <path d="M-60 0L-46-34H46L60 0z" fill="#8f2f3a" /><path d="M-20-34L-15-250H15L20-34z" fill="#c9463c" /><path d={parts(6, (i) => `M-18 ${-60 - i * 34}L17 ${-76 - i * 34}`)} stroke="#f7e3b0" strokeWidth="7" />
  {many(8, (i) => <g key={i}><path className="wi-chain" style={own({}, i * 1.5)} d="M118-236L186-106" stroke="var(--chain)" strokeWidth="2" opacity=".8" /><g className="wi-seat" style={own({}, i * 1.5)}><path d="M-9-104H9V-92H-9z" fill={CARS[i % 4]} /><path d="M0-118h0" stroke="var(--crowd2)" strokeWidth="12" strokeLinecap="round" /><path d="M-5-112H5V-101H-5zM-5-92H-1V-80H-5zM1-92H5V-80H1z" fill="var(--crowd2)" /></g></g>)}
  <path d="M-132-236Q0-206 132-236L112-262H-112z" fill="#f7e3b0" /><path d={parts(6, (i) => `M${-124 + i * 44}-238q11 18 22 3l-3-25h-15z`) + 'M-112-262C-60-282-20-310 0-344 20-310 60-282 112-262z'} fill="#c9463c" /><path d="M-36-262C-22-290-8-318 0-344 8-318 22-290 36-262z" fill="#f7e3b0" />
  <path d={dots([[0, -350]])} stroke="#ffd36b" strokeWidth="16" strokeLinecap="round" /><path d={dots(many(15, (i) => [-126 + i * 18, -236 + (1 - ((i - 7) / 7) ** 2) * 14]))} stroke="#ffe9ae" strokeWidth="8" strokeLinecap="round" />
</>
/** The giant mug on its tower: memory. */
const Mug = ({ id }: { id: Id }) => <>
  <path d="M-15 0L-11-96H11L15 0z" fill="#8a5a3c" /><path d="M-40-96H40V-108H-40z" fill="#f7e3b0" />
  <path d="M38-206H66V-138H38" fill="none" stroke="var(--mug)" strokeWidth="11" strokeLinejoin="round" /><path d="M-42-236H42L38-108H-38z" fill="var(--mug)" opacity=".75" />
  <g clipPath={url(id('mug'))}><g className="wi-beer"><path d="M-44-228H44V-90H-44z" fill="#f2a62e" /><path d="M-44-228H-18V-90H-44z" fill="#ffc65a" /><path d="M-46-226C-40-246-24-246-16-238-8-250 12-250 18-238 28-246 42-242 46-226V-214H-46z" fill="#fffaf0" /></g></g>
  <path className="wi-foam" d="M-46-226C-54-250-30-264-16-252-8-272 22-270 26-252 44-258 56-240 46-226L44-190C44-178 32-178 32-190V-212H-20L-22-168C-22-156-34-156-34-168L-36-212z" fill="#fffaf0" />
  <path d="M-24-218V-122M0-218V-122M24-218V-122" stroke="#fff" strokeWidth="4" opacity=".4" strokeLinecap="round" />
</>
const Lozenges = ({ x, y, w }: { x: number; y: number; w: number }) => <><path d={box(x, y, w, 26)} fill="#fbf6e8" /><path d={parts(Math.floor(w / 26), (i) => `M${fixed(x + 13 + i * 26)} ${y}l11 13-11 13-11-13z`)} fill="#2f7fc1" /></>
/** A beer tent, `w` wide and 200 high, with its sign on the gable. */
function BeerTent({ w, wall, roof, children }: { w: number; wall: string; roof: string; children: ReactNode }) {
  const n = Math.floor(w / 56), middle = (i: number) => -w / 2 + w / n * (i + .5)
  return <>
    <path d={`M${-w / 2 - 16}-100L${-w * .3}-200H${w * .3}L${w / 2 + 16}-100z`} fill={roof} /><Lozenges x={-w / 2 - 12} y={-100} w={w + 24} /><path d={box(-w / 2, -74, w, 74)} fill={wall} />
    <path d={parts(n, (i) => `M${fixed(middle(i) - 17)} 0V-54q17-22 34 0V0z`)} fill="var(--pane)" /><path d={parts(n, (i) => `M${fixed(middle(i))} 0V-64M${fixed(middle(i) - 17)}-32h34`)} stroke={wall} strokeWidth="3" />
    <path d="M-58-74V-172L0-252 58-172V-74z" fill={wall} /><path d="M-70-168L0-268 70-168 62-152 0-240-62-152z" fill="#f7e3b0" /><g transform="translate(0 -150)">{children}</g>
  </>
}
const Heart = () => <><path d="M0 34C-50-2-38-36-16-34-4-33 0-23 0-18 0-23 4-33 16-34 38-36 50-2 0 34z" fill="#8a4526" /><path d="M0 25C-38-3-29-27-15-26-4-25 0-15 0-10 0-15 4-25 15-26 29-27 38-3 0 25z" fill="none" stroke="#fff2e0" strokeWidth="3" strokeDasharray="5 3" /></>
const Pretzel = () => <path d="M-16 20C-8 7 5 1 5-11 5-33 34-31 30-7 27 11 12 24 0 26-12 24-27 11-30-7-34-31-5-33-5-11-5 1 8 7 16 20" fill="none" stroke="#d98a3c" strokeWidth="7" strokeLinecap="round" />
const Stall = ({ a, b }: { a: string; b: string }) => <><path d="M-60-84H60V0H-60z" fill="#5b2f3c" /><path d="M-52-78H52V-34H-52z" fill="var(--pane)" /><path d={parts(6, (i) => `M${-69 + i * 23}-108h23v24q-11.5 14-23 0z`) + 'M-64-108L-48-130H48L64-108z'} fill={a} /><path d={parts(3, (i) => `M${-69 + i * 46}-108h23v24q-11.5 14-23 0z`)} fill={b} /><path d="M-60-36H60V-28H-60z" fill="#f7e3b0" /><path d={parts(5, (i) => `M${-40 + i * 20}-53c-13-10-10-18-4-18 3 0 4 3 4 4 0-1 1-4 4-4 6 0 9 8-4 18z`)} fill="#8a4526" /></>
/** Saint Paul's stands right behind the fair. */
const Church = () => <><path d="M-34 0V-230H34V0zM-40-230L0-420 40-230zM-34-226l-6-46-6 46zM46-226l-6-46-6 46zM34 0V-110L60-170H190L210-110V0zM-2-440H2V-418H-2zM-7-434H7V-430H-7z" fill="var(--church)" /><path d={`M-16-150v-44q7-12 14 0v44zM4-150v-44q7-12 14 0v44zM-8-60v-44q8-14 16 0v44z${parts(4, (i) => `M${62 + i * 36}-24v-46q8-12 16 0v46z`)}`} fill="var(--lit)" opacity=".75" /></>
/** A straight piece of the roller coaster, with its loops. */
const Track = ({ w }: { w: number }) => <><path d={`M-20 0H${w}${parts(5, (i) => `M${150 + i * 84} 0a${46 - i * 3} ${46 - i * 3} 0 1 1 .1 0`)}`} fill="none" stroke="var(--track)" strokeWidth="6" /><path d={parts(Math.ceil(w / 52), (i) => `M${i * 52} 2V110`)} stroke="var(--track)" strokeWidth="3" /></>
const Train = ({ fill }: { fill: string }) => <>{many(4, (i) => <g key={i} transform={`translate(${i * 31} 0)`}><path d="M7-22h0M19-22h0" stroke="var(--crowd2)" strokeWidth="9" strokeLinecap="round" /><path d="M0-17H26Q29-4 24-3H2Q-3-4 0-17z" fill={fill} /></g>)}</>
/** Trains that come are a download, trains that go an upload. */
const Trains = ({ of, ahead }: { of: 'down' | 'up'; ahead: number }) => <g className="wi-lane" data-of={of}><g className={of === 'down' ? 'wi-come' : 'wi-go'} style={own({}, ahead)}><Train fill={of === 'down' ? '#3f9ac4' : '#e0793c'} /></g></g>

const Pole = ({ x, y, h }: { x: number; y: number; h: number }) => <At x={x} y={y}><path d={`M-6 ${-h}H6V0H-6z`} fill="#fbf6e8" /><path d={parts(Math.floor(h / 40), (i) => `M-6 ${-i * 40 - 4}L6 ${-i * 40 - 20}V${-i * 40 - 36}L-6 ${-i * 40 - 20}z`)} fill="#2f7fc1" /><circle cy={-h - 7} r="10" fill="#f0c04c" /></At>
/** Strings of lights from pole to pole. */
function Garland({ at, s = 1 }: { at: (readonly [number, number])[]; s?: number }) {
  let string = ''
  const bulbs: (readonly [number, number])[] = []
  at.slice(1).forEach(([u, v], i) => {
    const [x, y] = at[i]!, [mx, my] = [(x + u) / 2, (y + v) / 2 + Math.abs(u - x) * .32], n = Math.round(Math.abs(u - x) / (34 * s))
    string += `M${x} ${y}Q${mx} ${my} ${u} ${v}`
    for (let j = 1; j < n; j++) { const t = j / n, bend = (a: number, b: number, c: number) => (1 - t) ** 2 * a + 2 * t * (1 - t) * b + t * t * c; bulbs.push([bend(x, mx, u), bend(y, my, v) + 7 * s]) }
  })
  return <g fill="none" strokeLinecap="round"><path d={string} stroke="var(--string)" strokeWidth="3" /><path className="wi-night wi-shine" d={dots(bulbs)} stroke="#ffcf6b" strokeWidth={26 * s} opacity=".2" />{['#ffe9ae', '#ff9a6b', '#9fdcf0'].map((color, c) => <path key={color} className="wi-blink" style={own({}, c * .8)} d={dots(bulbs.filter((_, i) => i % 3 === c))} stroke={color} strokeWidth={11 * s} />)}</g>
}
/** The crowd: heads, some hats with a feather, and here and there a mug in the air. */
function Crowd({ w, y, s, seed, fill }: { w: number; y: number; s: number; seed: number; fill: string }) {
  let bodies = `M0 0H${fixed(w / s)}V90H0z`, mugs = '', foam = ''
  const heads: [number, number][] = []
  for (let i = 0; i < w / (27 * s); i++) {
    const x = (i * 27 + some(i, seed) * 12), up = -some(i, seed + 1) * 18
    heads.push([x, up - 58]); bodies += `M${fixed(x - 15)} 70V${fixed(up - 34)}c0-11 7-14 15-14s15 3 15 14V70z`
    if (some(i, seed + 2) > .62) bodies += `M${fixed(x - 16)} ${fixed(up - 62)}h32l-7-4-3-12h-13l-2 12z`
    if (some(i, seed + 3) > .78) { bodies += `M${fixed(x + 9)} ${fixed(up - 32)}l11-26 7 3-11 26z`; mugs += box(x + 18, up - 76, 13, 18); foam += box(x + 17, up - 81, 15, 7) }
  }
  return <At x={0} y={y} s={s}><g className="wi-cheer" style={own({}, seed)}><path d={mugs} fill="#f2a93c" /><path d={foam} fill="#fffaf0" /><path d={bodies} fill={fill} /><path d={dots(heads)} stroke={fill} strokeWidth="18" strokeLinecap="round" /></g></At>
}

const Paints = ({ id }: { id: Id }) => {
  const down = (name: string, stops: readonly (readonly [number, string, number?])[]) => <linearGradient id={id(name)} x1="0" y1="0" x2="0" y2="1">{stops.map(([at, color, o]) => <stop key={at} offset={at} stopColor={color} stopOpacity={o} />)}</linearGradient>
  return <defs>
    {down('sky', [[0, 'var(--sky1)'], [.38, 'var(--sky2)'], [.62, 'var(--sky3)'], [.8, 'var(--sky4)']])}{down('heat', [[0, '#7a1020', .5], [1, '#ff6a3c', .8]])}{down('ground', [[0, 'var(--ground1)'], [1, 'var(--ground2)']])}
    <radialGradient id={id('glow')}><stop offset="0" stopColor="#ffc86a" stopOpacity=".6" /><stop offset=".45" stopColor="#f0803f" stopOpacity=".22" /><stop offset="1" stopColor="#f0803f" stopOpacity="0" /></radialGradient>
    <clipPath id={id('mug')}><path d="M-46-262H46L38-108H-38z" /></clipPath>
  </defs>
}
const Moon = ({ x, y }: { x: number; y: number }) => <path d={`M${x} ${y}a42 42 0 1 0 31 71 48 48 0 0 1-31-71z`} fill="#ffeec9" />

const Drawing = memo(function Drawing({ small }: { small: boolean }) {
  const id = (name: string) => `wi-${name}${small ? '-small' : ''}`
  return <>
    <Paints id={id} />
    <path d="M0 0H1600V1000H0z" fill={url(id('sky'))} />
    <g className="wi-night"><Stars n={90} w={1600} h={420} /><Moon x={470} y={120} /></g>
    <g className="wi-day"><circle cx="520" cy="170" r="56" fill="#fff6dc" /><Cloud x={120} y={150} s={1} o={.9} /><Cloud x={640} y={260} s={.6} /><Cloud x={1440} y={120} s={.8} /></g>
    <path className="wi-heat" d="M0 0H1600V800H0z" fill={url(id('heat'))} /><g className="wi-night wi-shine"><circle cx="1120" cy="470" r="560" fill={url(id('glow'))} /><circle cx="420" cy="760" r="480" fill={url(id('glow'))} /></g>
    <Blocks seed={61} from={0} to={1600} base={790} low={40} high={110} fill="var(--town)" lit="var(--lit)" chance={.28} /><At x={350} y={790} s={.9}><Church /></At>
    <Bushes at={[[60, 800, .9], [470, 800, .8], [660, 800, .7], [800, 800, .8], [1260, 800, .8], [1540, 800, .9]]} />
    <At x={0} y={704}><Track w={1620} /></At><g transform="translate(0 701)"><Trains of="down" ahead={7} /><Trains of="up" ahead={4} /></g>
    <At x={1110} y={440} s={1.02}><Wheel /></At>
    <path d="M0 780H1600V1000H0z" fill={url(id('ground'))} /><At x={600} y={806} s={1.1}><Swings /></At>
    <At x={130} y={620}><Mug id={id} /></At><At x={210} y={812}><BeerTent w={400} wall="#2f6b52" roof="#b8433a"><Pretzel /></BeerTent></At><At x={1400} y={812}><BeerTent w={440} wall="#a8433a" roof="#d98a3c"><Heart /></BeerTent></At>
    <At x={880} y={818} s={.9}><Stall a="#c9463c" b="#fbf6e8" /></At><At x={1020} y={818} s={.9}><Stall a="#2f7fc1" b="#fbf6e8" /></At>
    {[[40, 420], [430, 400], [800, 360], [1170, 400], [1560, 420]].map(([x, h]) => <Pole key={x} x={x!} y={930} h={h!} />)}<Garland at={[[-120, 540], [40, 510], [430, 530], [800, 570], [1170, 530], [1560, 510], [1700, 540]]} />
    <Crowd w={1640} y={900} s={.7} seed={5} fill="var(--crowd1)" /><Crowd w={1660} y={966} s={1} seed={9} fill="var(--crowd2)" />
    <Fireworks spots={[[760, 200, 1.1, '#ff7a5c'], [300, 260, .9, '#ffd36b'], [1480, 190, .9, '#7fd6e0'], [560, 330, .8, '#f59ad0']]} />
  </>
})

/** For a phone: the wheel above, and the tents and the carousel below it. */
const Tall = memo(function Tall({ small }: { small: boolean }) {
  const id = (name: string) => `wi-${name}${small ? '-small' : ''}`
  return <>
    <Paints id={id} />
    <path d="M0 0H780V1700H0z" fill={url(id('sky'))} />
    <g className="wi-night"><Stars n={90} w={780} h={760} /><Moon x={110} y={372} /></g><g className="wi-day"><circle cx="120" cy="430" r="56" fill="#fff6dc" /><Cloud x={560} y={380} s={.8} o={.9} /></g>
    <path className="wi-heat" d="M0 0H780V1260H0z" fill={url(id('heat'))} /><g className="wi-night wi-shine"><circle cx="430" cy="800" r="560" fill={url(id('glow'))} /><circle cx="300" cy="1290" r="520" fill={url(id('glow'))} /></g>
    <Blocks seed={61} from={0} to={780} base={1250} low={50} high={130} fill="var(--town)" lit="var(--lit)" chance={.28} size={1.2} /><At x={90} y={1250} s={1.1}><Church /></At>
    <Bushes at={[[40, 1250, 1], [300, 1250, .9], [740, 1250, 1]]} /><At x={0} y={1140}><Track w={800} /></At><g transform="translate(0 1137)"><Trains of="down" ahead={18} /><Trains of="up" ahead={4} /></g>
    <At x={430} y={790} s={1.06}><Wheel /></At>
    <path d="M0 1220H780V1700H0z" fill={url(id('ground'))} /><At x={706} y={1104} s={.86}><Mug id={id} /></At><At x={590} y={1290} s={1.1}><BeerTent w={430} wall="#a8433a" roof="#d98a3c"><Heart /></BeerTent></At>
    <At x={170} y={1400} s={1.1}><Swings /></At><At x={500} y={1420} s={1.15}><Stall a="#2f7fc1" b="#fbf6e8" /></At><At x={690} y={1424} s={1.15}><Stall a="#c9463c" b="#fbf6e8" /></At>
    <Pole x={30} y={1570} h={430} /><Pole x={390} y={1570} h={400} /><Pole x={752} y={1570} h={430} /><Garland at={[[-120, 1160], [30, 1132], [390, 1162], [752, 1132], [900, 1160]]} s={1.1} />
    <Crowd w={840} y={1520} s={.95} seed={5} fill="var(--crowd1)" /><Crowd w={820} y={1630} s={1.4} seed={9} fill="var(--crowd2)" />
    <Fireworks spots={[[200, 400, 1.2, '#ffd36b'], [600, 430, 1.1, '#ff7a5c'], [420, 330, .9, '#7fd6e0']]} />
  </>
})

export const Wiesn = (props: LivingProps) => <Living name="wiesn" paces={PACES} {...props}>{props.tall ? <Tall small={!!props.small} /> : <Drawing small={!!props.small} />}</Living>
