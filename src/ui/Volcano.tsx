/** The wallpaper Volcano. The volcano is the processor and its heat, the lake is memory, the river and the dam are the disk, and the wind is the network. */
import { memo } from 'react'
import type { Paces } from '../living'
import { fixed, Living, many, own, some, type LivingProps } from './Living'

const PACES: Paces = {
  'vo-rise': { rate: (l) => 0.55 + l.cpu * 1.4 },
  'vo-spark': { rate: (l) => 0.7 + l.cpu * 0.6, hidden: (l) => l.cpu < 0.55 },
  'vo-drift': { rate: (l) => 0.35 + l.up ** 2 * 7 },
  'vo-flow': { rate: (_, water) => 0.4 + water * 3.4, hidden: (_, water) => water < 0.02 },
  'vo-bubble': { rate: () => 1, hidden: (_, water) => water < 0.07 },
  'vo-shine': { rate: () => 1 },
  'vo-sway': { rate: (_, wind) => 0.5 + wind ** 2 * 2.4 },
  'vo-gust': { rate: (_, wind) => 0.5 + wind ** 2 * 1.3, hidden: (_, wind) => wind < 0.12 },
  'vo-come': { rate: (_, wind) => 0.4 + wind ** 2 * 1.1, hidden: (_, wind) => wind < 0.12 },
  'vo-leave': { rate: (_, wind) => 0.4 + wind ** 2 * 1.1, hidden: (_, wind) => wind < 0.12 },
  'vo-turn': { rate: () => 1, hidden: (_, wind) => wind < 0.12 },
}

type Tree = [x: number, y: number, size: number, tall: 0 | 1]
const FAR: Tree[] = [[1062, 642, .26, 1], [1090, 640, .3, 1], [1150, 630, .32, 0], [1190, 618, .34, 1], [1215, 610, .3, 1], [1300, 596, .34, 1], [1345, 592, .3, 0], [1390, 590, .36, 1], [1500, 580, .36, 1], [1535, 578, .3, 1]]
const BACK: Tree[] = [[90, 722, .42, 1], [130, 716, .5, 1], [168, 714, .4, 1], [1240, 702, .46, 1], [1280, 696, .54, 1], [1420, 680, .5, 0], [1470, 674, .56, 1], [400, 718, .42, 0], [1120, 722, .42, 1], [700, 724, .36, 1], [728, 728, .42, 1], [790, 738, .38, 0]]
const MIDDLE: Tree[] = [[205, 836, .8, 1], [262, 830, .95, 1], [330, 822, .7, 0], [428, 798, .6, 1], [1216, 790, .6, 1], [1262, 794, .76, 1], [1335, 800, .7, 0], [1500, 812, .9, 1]]
const FRONT: Tree[] = [[70, 850, 1.4, 1], [165, 846, 1.15, 0], [290, 848, .85, 1], [1320, 922, 1.1, 1], [1420, 900, 1.3, 0], [1530, 882, 1.5, 1]]
const GRASS = [[120, 832], [215, 834], [290, 836], [770, 858], [850, 896], [940, 920], [1040, 930], [1130, 936], [1230, 928], [1370, 908], [1465, 888]] as const
const TALL = 'M-4 0V-40H4V0zM0-168c30 40 37 84 22 118q-22 16-44 0c-15-34-8-78 22-118z'
const ROUND = 'M-5 0V-56H5V0zM-48-74c-14-26 8-46 24-42 2-30 48-30 52-2 26-2 34 30 16 44-20 16-76 18-92 0z'

const Trees = ({ list, fill }: { list: Tree[]; fill: string }) => list.map(([x, y, size, tall], i) => (
  <g key={x} transform={`translate(${x} ${y}) scale(${size})`}><path className="vo-tree" style={own({ fill }, some(i + x, 7) * 3)} d={tall ? TALL : ROUND} /></g>
))

const Grass = ({ list }: { list: readonly (readonly [number, number])[] }) => list.map(([x, y], i) => (
  <g key={x} transform={`translate(${x} ${y + 6}) scale(${(.8 + some(i, 6) * .5).toFixed(2)})`}><path className="vo-tree h4" style={own({}, some(i, 8) * 3)} d="M-16 0C-20-20-26-32-32-42-18-32-10-20-7-6-8-28-6-46 0-62 5-44 6-26 5-6 10-22 18-34 30-44 24-30 19-16 17 0z" /></g>
))

/** Leaves fly to `x y` when they come, and from there when they leave. */
const Leaf = ({ i, x, y }: { i: number; x: number; y: number }) => (
  <g className="vo-leaf" style={own({ '--x': Math.round(x), '--y': Math.round(y) }, some(i, 9) * 5)}><path style={own({}, some(i, 5))} d="M-11 0C-5-9 6-8 12 0 5 7-6 8-11 0z" /></g>
)

type Gust = [x: number, y: number, size: number, curls: 0 | 1]
const NEAR_GUSTS: Gust[] = [[150, 800, 1.15, 1], [560, 905, 1.2, 0], [960, 860, 1.1, 1], [380, 965, 1, 0], [1180, 960, .9, 0]]
const FAR_GUSTS: Gust[] = [[880, 612, .42, 1], [1080, 582, .46, 0], [1230, 556, .42, 1], [960, 680, .4, 0], [700, 690, .36, 1], [1330, 640, .44, 0]]
const Gusts = ({ list }: { list: Gust[] }) => list.map(([x, y, size, curls], i) => (
  <path key={x} className="vo-gust" pathLength="1" style={own({}, i * .83)} transform={`translate(${x} ${y}) scale(${size})`}
    d={curls ? 'M0 0C90-26 170 22 262 0S372-62 330-82s-62 26-26 38' : 'M0 0C80-22 150 20 240 0S380-16 440 4'} />
))

type Point = [x: number, y: number]
/** Points along curves, each given as four points, at even distances. */
function along(curves: [Point, Point, Point, Point][], count: number): Point[] {
  const fine = curves.flatMap(([a, b, c, d]) => many(100, (i): Point => {
    const t = i / 99, u = 1 - t
    const at = (k: 0 | 1) => u ** 3 * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t ** 3 * d[k]
    return [at(0), at(1)]
  }))
  const far = [0]
  fine.slice(1).forEach((p, i) => far.push(far[i]! + Math.hypot(p[0] - fine[i]![0], p[1] - fine[i]![1])))
  return many(count + 1, (i) => fine[far.findIndex((f) => f >= (far.at(-1)! * i) / count - 1e-6)]!)
}

/** A river, which gets wider the nearer it is. `side` is 0 in the middle and 1 or -1 at the banks. */
function river(curves: [Point, Point, Point, Point][], from: number, to: number, flat: number) {
  const N = 60
  const points = along(curves, N)
  const at = (i: number, side: number) => {
    const [p, q, o] = [points[i]!, points[Math.min(N, i + 1)]!, points[Math.max(0, i - 1)]!]
    const turn = Math.atan2(q[1] - o[1], q[0] - o[0])
    const t = i / N
    const width = (from + (to - from) * t * (.25 + .75 * t)) * side
    return [fixed(p[0] - Math.sin(turn) * width), fixed(p[1] + Math.cos(turn) * width * flat)] as const
  }
  const line = (side: number) => many(N + 1, (i) => at(i, side).join(' '))
  return { at, line: (side: number) => `M${line(side).join('L')}`, shape: (side: number) => `M${line(side).join('L')}L${line(-side).reverse().join('L')}z` }
}
const DOWN = river([[[1000, 640], [930, 662], [905, 682], [950, 704]], [[950, 704], [995, 726], [1090, 735], [1050, 765]], [[1050, 765], [1010, 795], [925, 795], [872, 890]]], 3, 44, .8)
const BELOW = river([[[530, 920], [528, 952], [500, 980], [400, 1090]]], 56, 150, .5)
const STREAKS = [[-.66, 2.5, '26 54'], [-.2, 3.5, '44 76'], [.25, 3, '18 42'], [.68, 2.5, '34 86']] as const

/** A dry bed, a thin stream that is always there, and the full river. */
const River = ({ of, water }: { of: typeof DOWN; water: string }) => <>
  <path className="vo-bed" d={of.shape(1.12)} />
  <path fill={water} d={of.shape(.32)} />
  <path className="vo-full" fill={water} d={of.shape(1)} />
  {STREAKS.map(([side, width, dashes]) => <path key={side} className="vo-flow" strokeWidth={width} strokeDasharray={dashes} d={of.line(side)} />)}
</>

const LAVA = [['M628 354c-8 50 14 80-6 130s18 90-4 150-34 70-22 130', 19, 1], ['M662 354c14 44 6 80 34 120s22 80 58 120 40 60 78 96', 14, .92], ['M606 354c-10 50-34 70-46 116s-46 70-62 120', 11, .8]] as const
const LAKE = 'M372 925C350 850 420 812 560 806S860 796 1080 800 1440 826 1462 872 1390 955 1100 965 440 975 372 925z'
const WALL = 'M336 846Q530 824 724 846L700 880 608 936Q530 925 452 936L360 880z'
/** Down the wall of the dam, which gets narrower. */
const fall = (x: number, from = 846, to = 932) => `M${x} ${from}L${fixed(530 + (x - 530) * .42)} ${to}`

/** `below` is the river that leaves it, and `floor` the ground beside that. */
function Dam({ id, below = BELOW, floor = 'M330 846H730V1000H200z' }: { id: (name: string) => string; below?: typeof BELOW; floor?: string }) {
  const water = `url(#${id('water')})`
  return (
    <g>
      <path className="vo-floor" d={floor} />
      <g className="vo-out" data-of="read"><River of={below} water={water} /></g>
      <path fill={`url(#${id('wall')})`} d={WALL} />
      <path className="vo-joints" d={`${[368, 400, 430, 630, 660, 692].map((x) => fall(x)).join('')}M352 868Q530 846 708 868M388 898Q530 880 672 898M424 920Q530 906 636 920`} />
      <path className="vo-dark" d="M456 850H604L586 933Q530 926 474 933z" />
      {[482, 530, 578].map((x) => {
        const low = 530 + (x - 530) * .75
        return (
          <g key={x}>
            <clipPath id={id(`gate${x}`)}><path d={`M${x - 20} 830h40v36h-40z`} /></clipPath>
            <g clipPath={`url(#${id(`gate${x}`)})`}>
              <path fill={water} d={`M${x - 20} 830h40v36h-40z`} />
              <g className="vo-gate"><path d={`M${x - 20} 830h40v36h-40z`} /><path className="vo-ribs" d={`M${x - 20} 846h40v2h-40zM${x - 20} 854h40v2h-40zM${x - 1} 836h2v28h-2z`} /></g>
            </g>
            <g className="vo-jet vo-out" data-of="read">
              <path fill={water} d={`M${x - 20} 864h40L${low + 18} 936h-36z`} />
              <path className="vo-flow" strokeWidth="3.5" strokeDasharray="24 16" d={`M${x - 12} 866L${low - 11} 934M${x} 866L${low} 934M${x + 12} 866L${low + 11} 934`} />
            </g>
          </g>
        )
      })}
      <path className="vo-edge" d="M457 842V866L474 934M603 842V866L586 934" />
      <path className="vo-light" d="M501 836h10v34l-5 9-5-9zM549 836h10v34l-5 9-5-9z" />
      <g className="vo-over" data-of="swap">
        <path fill={water} d={WALL} />
        <path className="vo-flow" strokeWidth="2.5" strokeDasharray="64 16" d={[352, 378, 405, 432, 460, 488, 516, 544, 572, 600, 628, 655, 682, 708].map((x, i) => fall(x, 848 + (i % 3) * 3, i < 2 || i > 11 ? 884 : 932)).join('')} />
      </g>
      <path className="vo-dark" d="M334 846Q530 822 726 846V851Q530 827 334 851z" />
      <path className="vo-light" d="M330 837Q530 813 730 837V847Q530 823 330 847z" />
      {[450, 506, 554, 610, 666].map((x) => {
        const t = (x - 330) / 400
        const y = 837 - 48 * t * (1 - t)
        return <g key={x}><path className="vo-dark" d={`M${x - 1.2} ${fixed(y - 13)}h2.4v13h-2.4z`} /><circle className="vo-lit" cx={x} cy={fixed(y - 15)} r="3.6" /></g>
      })}
      <path className="vo-stone" d="M380 794H412V836H380z" /><path className="vo-dark" d="M402 794H412V836H402z" /><path className="vo-light" d="M375 788H417V796H375z" />
      <path className="vo-lit" d="M385 803h5v9h-5zM394 803h5v9h-5zM385 819h5v9h-5zM394 819h5v9h-5z" />
      <g className="vo-spray vo-out" data-of="read">{many(18, (i) => <ellipse key={i} cx={fixed(468 + i * 7.4)} cy={fixed(934 + some(i) * 13)} rx={fixed(9 + some(i, 2) * 10)} ry={fixed(5 + some(i, 3) * 5)} style={own({}, some(i, 4))} />)}</g>
      <path className="vo-rock" d="M312 840L346 836 364 878 408 906 458 938 436 962 372 1000H200L262 900zM748 840L714 836 696 878 652 906 602 938 622 960 668 1000H860L800 900z" />
      <path className="vo-rock2" d="M346 836L364 878 408 906 372 928 326 880zM408 906L458 938 436 962 398 946zM714 836L696 878 706 912 742 872zM652 906L602 938 622 960 660 940z" />
    </g>
  )
}

const Paints = ({ id }: { id: (name: string) => string }) => (
  <defs>
    <linearGradient id={id('sky')} x1="0" y1="0" x2="0" y2="1"><stop offset=".15" className="sky-top" /><stop offset=".5" className="sky-mid" /><stop offset=".72" className="sky-low" /></linearGradient>
    <linearGradient id={id('red')} x1="0" y1="0" x2="0" y2="1"><stop offset=".1" stopColor="#7c1f2a" stopOpacity=".5" /><stop offset=".65" stopColor="#ff6a2b" stopOpacity=".9" /></linearGradient>
    <radialGradient id={id('glow')}><stop offset="0" stopColor="#ffb04a" stopOpacity=".95" /><stop offset=".35" stopColor="#ff6d2e" stopOpacity=".45" /><stop offset="1" stopColor="#ff5a2a" stopOpacity="0" /></radialGradient>
    <linearGradient id={id('water')} x1="0" y1="0" x2="0" y2="1"><stop offset="0" className="vo-water1" /><stop offset="1" className="vo-water2" /></linearGradient>
    <linearGradient id={id('wall')}><stop offset="0" className="vo-wall1" /><stop offset=".3" className="vo-wall2" /><stop offset=".72" className="vo-wall3" /><stop offset="1" className="vo-wall2" /></linearGradient>
    <clipPath id={id('cone')}><path d="M150 800C360 720 500 560 584 350q14 12 30 4t28 5 27-6 27-3C760 540 900 700 1120 800z" /></clipPath>
    <clipPath id={id('ground')}><path d="M790 762C850 706 940 652 1010 646S1130 640 1230 602 1450 588 1600 570V1000H0V746z" /></clipPath>
  </defs>
)

/** The volcano itself, with all that comes out of it. */
const Mountain = ({ id }: { id: (name: string) => string }) => {
  const paint = (name: string) => `url(#${id(name)})`
  return <>
    <circle className="vo-glow" cx="640" cy="345" r="330" fill={paint('glow')} />
    <g className="vo-smoke">{many(9, (i) => <circle key={i} cx={fixed(622 + some(i) * 36)} cy="340" r={fixed(17 + some(i, 2) * 9)} style={own({ '--dx': Math.round(some(i, 3) * 70 - 35) }, i)} />)}</g>
    <g clipPath={paint('cone')}>
      <path className="vo-cone" d="M100 330H1200V830H100z" />
      <path className="vo-shade" d="M100 330H606C600 470 560 560 610 640S520 760 560 830H100z" />
      <path className="vo-sunny" d="M696 340c40 140 150 300 330 420l130 60H960C800 700 720 520 672 352z" />
    </g>
    <path className="vo-fire" d="M597 354c0-26 12-34 15-60 9 8 13 18 14 32 5-28 6-52 17-78 7 24 13 42 13 66 4-10 9-16 15-28 3 22 14 38 14 68z" />
    <ellipse className="vo-pool" cx="640" cy="354" rx="55" ry="9" />
    <g className="vo-lava">{LAVA.map(([d, width, long]) => (
      <g key={d}><path pathLength="1" strokeWidth={width} style={own({ '--long': long })} d={d} /><path className="vo-hot" pathLength="1" strokeWidth={width * .42} style={own({ '--long': long * .96 })} d={d} /></g>
    ))}</g>
    <g className="vo-sparks">{many(26, (i) => <circle key={i} cx="640" cy="342" r={fixed(2.5 + some(i) * 3.5)} style={own({ '--dx': Math.round(some(i, 2) * 330 - 165), '--high': Math.round(60 + some(i, 3) * 165) }, some(i, 4) * 1.9)} />)}</g>
  </>
}

/** The drawing. How strong each part is comes from CSS variables, see living.ts and volcano.css. */
const Drawing = memo(function Drawing({ small }: { small: boolean }) {
  const id = (name: string) => `vo-${name}${small ? '-small' : ''}`
  const paint = (name: string) => `url(#${id(name)})`
  return <>
    <Paints id={id} />
    <rect width="1600" height="1000" fill={paint('sky')} />
    <rect className="vo-red" width="1600" height="1000" fill={paint('red')} />
    <circle className="sun" cx="1120" cy="400" r="62" />
    {([[300, 20, 1], [390, 55, .7], [250, 90, .85]] as const).map(([y, ahead, size]) => (
      <g key={y} className="vo-cloud" style={own({}, ahead)}><path transform={`translate(0 ${y}) scale(${size})`} d="M0 40c0-24 26-34 46-26 10-34 66-40 84-8 26-12 62 2 62 34z" /></g>
    ))}
    <path className="vo-farthest" d="M700 600C800 590 860 548 940 552S1040 588 1130 560s200-20 300-30v200H700z" />
    <path className="vo-far" d="M0 610C160 560 300 610 470 580S780 566 880 600 960 640 1010 628 1130 508 1250 494s190 74 350 40v466H0z" />
    <Mountain id={id} />
    <path className="h1" d="M790 762C850 706 940 652 1010 646S1130 640 1230 602 1450 588 1600 570V800H820z" />
    <g className="vo-away" data-of="up"><Trees list={FAR} fill="var(--h2)" /></g>
    <path className="h2" d="M0 730c200-60 380 0 600-14S840 748 960 746s240-40 360-62 180-10 280-30v346H0z" />
    <g className="vo-away" data-of="up"><Trees list={BACK} fill="var(--h3)" /></g>
    <path className="h3" d="M0 810c220-46 420-6 640-24s360-24 560-4 260-6 400-20v240H0z" />
    <g className="vo-flood">{([[240, 812, 120, 12], [1500, 806, 110, 13], [1200, 784, 90, 7], [560, 792, 100, 7]] as const).map(([x, y, rx, ry]) => <ellipse key={x} cx={x} cy={y} rx={rx} ry={ry} />)}</g>
    <path className="vo-sand" d={LAKE} />
    <g className="vo-in" data-of="write" clipPath={paint('ground')}><River of={DOWN} water={paint('water')} /></g>
    <g className="vo-lake">
      <path fill={paint('water')} d={LAKE} />
      <g transform="translate(250 -36)"><path className="vo-mirror" d="M590 846h110M612 864h130M560 882h96M690 884h40M600 902h88M634 922h60M584 924h20" /></g>
      <path className="vo-shine" d="M760 838h110M980 832h150M1130 890h170M860 905h140" />
    </g>
    <g className="vo-rapids vo-in" data-of="write">{many(12, (i) => {
      const at = 12 + Math.round(i * 2.7)
      const [x, y] = DOWN.at(at, some(i) * 1.5 - .75)
      return <ellipse key={i} cx={x} cy={y} rx={fixed(4 + at * .22)} ry={fixed(2 + at * .07)} style={own({}, some(i, 3))} />
    })}</g>
    <Trees list={MIDDLE} fill="var(--trees)" />
    <g className="vo-away" data-of="up"><g className="vo-leaves">{many(12, (i) => <Leaf key={i} i={i + 40} x={640 + some(i + 40, 11) * 640} y={690 + some(i + 40, 12) * 70} />)}</g><Gusts list={FAR_GUSTS} /></g>
    <Dam id={id} />
    <path className="h4" d="M0 842C140 826 240 824 328 838C330 880 300 940 210 1000H0zM732 838C800 850 860 902 970 920S1300 925 1600 856V1000H850C780 950 735 890 732 838z" />
    <g className="vo-near" data-of="down">
      <Trees list={FRONT} fill="var(--h4)" />
      <Grass list={GRASS} />
      <Gusts list={NEAR_GUSTS} />
      <g className="vo-leaves">{many(14, (i) => <Leaf key={i} i={i} x={-60 + i * 132} y={some(i, 2) > .5 ? 1060 : 640 + some(i, 4) * 380} />)}</g>
    </g>
  </>
})

// ---- for a phone: the river runs down from the volcano into the lake, through the dam, and on to the lower edge

const HIGH = {
  far: [[60, 806, .3, 1], [92, 800, .36, 1], [130, 800, .3, 0], [640, 782, .34, 1], [676, 778, .4, 1], [716, 776, .34, 0], [750, 778, .38, 1]] as Tree[],
  back: [[34, 868, .5, 1], [76, 860, .58, 1], [118, 860, .46, 0], [160, 868, .5, 1], [640, 862, .5, 1], [690, 856, .62, 1], [742, 860, .54, 0]] as Tree[],
  middle: [[40, 972, .72, 1], [92, 962, .62, 0], [700, 958, .66, 1], [748, 966, .8, 1]] as Tree[],
  front: [[36, 1130, 1.05, 1], [104, 1150, .8, 1], [724, 1118, 1.1, 1], [664, 1150, .76, 0], [40, 1330, 1.3, 0], [742, 1300, 1.25, 1], [150, 1560, 1.4, 1], [690, 1580, 1.5, 0]] as Tree[],
  grass: [[150, 1176], [196, 1262], [250, 1330], [628, 1190], [584, 1270], [566, 1350], [230, 1500], [596, 1500], [80, 1230], [712, 1240]] as const,
  far_gusts: [[430, 806, .4, 1], [90, 850, .42, 0], [520, 884, .4, 1]] as Gust[],
  near_gusts: [[60, 1060, .8, 1], [470, 1130, .8, 0], [120, 1420, 1, 1]] as Gust[],
  down: river([[[548, 812], [500, 832], [410, 838], [452, 862]], [[452, 862], [500, 886], [580, 892], [548, 916]], [[548, 916], [520, 936], [470, 940], [440, 990]]], 2, 30, .7),
  below: river([[[530, 920], [528, 985], [600, 1040], [570, 1130]], [[570, 1130], [520, 1250], [430, 1310], [450, 1560]]], 56, 120, .5),
  lake: 'M64 1004C70 946 220 932 380 932S700 936 720 1000 650 1086 390 1092 58 1072 64 1004z',
}

const Tall = memo(function Tall({ small }: { small: boolean }) {
  const id = (name: string) => `vo-${name}${small ? '-small' : ''}`
  const paint = (name: string) => `url(#${id(name)})`
  return <>
    <Paints id={id} />
    <rect width="780" height="1150" fill={paint('sky')} />
    <rect className="vo-red" width="780" height="1150" fill={paint('red')} />
    <circle className="sun" cx="640" cy="500" r="56" />
    {([[430, 14, .9], [560, 26, .7], [330, 9, .8]] as const).map(([y, ahead, size]) => (
      <g key={y} className="vo-cloud" style={own({}, ahead + 14)}><path transform={`translate(0 ${y}) scale(${size})`} d="M0 40c0-24 26-34 46-26 10-34 66-40 84-8 26-12 62 2 62 34z" /></g>
    ))}
    <path className="vo-far" transform="translate(-760 232)" d="M0 610C160 560 300 610 470 580S780 566 880 600 960 640 1010 628 1130 508 1250 494s190 74 350 40v466H0z" />
    <g transform="translate(-109 207) scale(.78)"><Mountain id={id} /></g>
    <path className="h1" d="M0 806C110 768 230 812 380 806S640 752 780 776V1200H0z" />
    <g className="vo-away" data-of="up"><Trees list={HIGH.far} fill="var(--h2)" /></g>
    <path className="h2" d="M0 866C120 838 280 886 430 872S680 836 780 856V1300H0z" />
    <g className="vo-away" data-of="up"><Trees list={HIGH.back} fill="var(--h3)" /></g>
    <path className="h3" d="M0 934C150 900 260 934 400 922S660 902 780 924V1300H0z" />
    <path className="vo-sand" d={HIGH.lake} />
    <g className="vo-in" data-of="write"><River of={HIGH.down} water={paint('water')} /></g>
    <g className="vo-lake">
      <path fill={paint('water')} d={HIGH.lake} />
      <g transform="translate(-255 112)"><path className="vo-mirror" d="M590 846h110M612 864h130M560 882h96M690 884h40M600 902h88" /></g>
      <path className="vo-shine" d="M130 978h110M520 966h120M560 1016h110M170 1032h120M400 1052h120" />
    </g>
    <g className="vo-flood"><ellipse cx="80" cy="1010" rx="110" ry="14" /><ellipse cx="700" cy="1000" rx="110" ry="14" /></g>
    <Trees list={HIGH.middle} fill="var(--trees)" />
    <g className="vo-away" data-of="up"><g transform="translate(-440 200)"><g className="vo-leaves">{many(8, (i) => <Leaf key={i} i={i + 40} x={560 + some(i + 40, 11) * 560} y={640 + some(i + 40, 12) * 90} />)}</g></g><Gusts list={HIGH.far_gusts} /></g>
    <g transform="translate(-113.500 257) scale(.95)"><Dam id={id} below={HIGH.below} floor="M330 846H730L1010 1540H-160z" /></g>
    <path className="h4" d="M0 1104C60 1092 116 1100 142 1136C166 1200 180 1262 262 1318S330 1480 236 1700H0zM780 1090C720 1088 668 1104 650 1140C628 1204 612 1256 552 1312S560 1490 660 1700H780z" />
    <g className="vo-near" data-of="down">
      <Trees list={HIGH.front} fill="var(--h4)" />
      <Grass list={HIGH.grass} />
      <Gusts list={HIGH.near_gusts} />
      <g transform="translate(-440 340)"><g className="vo-leaves">{many(9, (i) => <Leaf key={i} i={i} x={430 + i * 88} y={420 + some(i, 4) * 700} />)}</g></g>
    </g>
  </>
})

export const Volcano = (props: LivingProps) => <Living name="volcano" paces={PACES} {...props}>{props.tall ? <Tall small={!!props.small} /> : <Drawing small={!!props.small} />}</Living>
