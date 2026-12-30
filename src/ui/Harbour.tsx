/**
 * The wallpaper Harbour. The lighthouse is the processor, a storm its heat, the tide is memory, the cranes are the disk,
 * and the ships are the network. Waves break over the wall when the processor is busy for long.
 */
import { memo, type CSSProperties } from 'react'
import type { Paces } from '../living'
import { fixed, Living, many, own, some, type LivingProps } from './Living'

const PACES: Paces = {
  'ha-turn': { rate: (l) => 0.45 + l.cpu * 3.2 },
  'ha-lamp': { rate: (l) => 0.45 + l.cpu * 3.2 },
  'ha-drift': { rate: (l) => 0.5 + l.heat * 1.6 },
  'ha-bolt': { rate: () => 1, hidden: (l) => l.heat < 0.55 },
  'ha-rain': { rate: () => 1, hidden: (l) => l.heat < 0.35 },
  'ha-come': { rate: (_, of) => 0.35 + of * 1.5, hidden: (_, of) => of < 0.1 },
  'ha-go': { rate: (_, of) => 0.35 + of * 1.5, hidden: (_, of) => of < 0.1 },
  'ha-trolley': { rate: (_, of) => of * 1.9, hidden: (_, of) => of < 0.04 },
  'ha-rope': { rate: (_, of) => of * 1.9, hidden: (_, of) => of < 0.04 },
  'ha-hook': { rate: (_, of) => of * 1.9, hidden: (_, of) => of < 0.04 },
  'ha-box': { rate: (_, of) => of * 1.9, hidden: (_, of) => of < 0.04 },
  'ha-crash': { rate: () => 1, hidden: (l) => l.lava < 0.02 },
  'ha-drop': { rate: () => 1, hidden: (l) => l.lava < 0.02 },
  'ha-swell': { rate: (l) => 0.7 + l.heat * 0.7 + l.lava },
  'ha-bob': { rate: (l) => 0.8 + l.lava * 0.8 },
  'ha-shine': { rate: () => 1 },
  'ha-glide': { rate: () => 1, hidden: (l) => l.heat > 0.6 },
  'ha-flap': { rate: () => 1, hidden: (l) => l.heat > 0.6 },
}

const BOX = ['#c8553d', '#e0a03c', '#3f7f8c', '#d8d3c4', '#4f8a63', '#8c4a5e']
const colour = (i: number) => BOX[Math.floor(some(i, 21) * BOX.length)]!
const Box = ({ x, y, w = 34, h = 17, i }: { x: number; y: number; w?: number; h?: number; i: number }) => (
  <g><path fill={colour(i)} d={`M${x} ${y}h${w}v${h}h-${w}z`} /><path className="ha-ribs" d={many(4, (n) => `M${fixed(x + (w / 5) * (n + 1))} ${y + 3}v${h - 6}`).join('')} /></g>
)

/** A container ship that looks to the right. The water is at 0. */
const Cargo = ({ seed }: { seed: number }) => (
  <g>
    {many(9, (c) => many(1 + Math.round(some(seed + c, 3) * 1.6 + .4), (r) => <Box key={`${c}-${r}`} x={-92 + c * 24} y={-48 - r * 13} w={23} h={12} i={seed * 31 + c * 5 + r} />))}
    <path className="ha-white" d="M-140-34V-92H-106V-34zM-146-92H-98V-84H-146z" /><path className="ha-funnel" d="M-136-92V-112H-120V-92z" /><path className="ha-lit" d="M-134-78h22v6h-22zM-134-64h22v5h-22z" />
    <path className="ha-hull" d="M-156-36H118L160-52 138 6H-146z" /><path className="ha-keel" d="M-150-10H144L138 6H-146z" />
    <path className="ha-wake" d="M-190 2H-150M-166 9H150M168 2H196" />
  </g>
)
const Sail = () => (
  <g>
    <path className="ha-white" d="M4-130V-22H70C62-62 40-104 4-130z" /><path className="ha-sail" d="M-4-118V-22H-52C-46-58-30-92-4-118z" />
    <path className="ha-hull" d="M-62-18H78L58 5H-46z" /><path className="ha-wake" d="M-96 4H-54M-60 10H70" />
  </g>
)
/** Ships that sail in or out, one after the other. */
const Ships = ({ way }: { way: 'come' | 'go' }) => many(3, (i) => (
  <g key={i} className={`ha-${way}`} style={own({}, i * 11.4 + (way === 'come' ? 7 : 3))}><g transform={way === 'come' ? 'scale(-1 1)' : undefined}>{i === 1 ? <Sail /> : <Cargo seed={i + (way === 'come' ? 2 : 7)} />}</g></g>
))

/** A crane. Its load goes from `from` to `to`, or the other way for `read`. */
function Crane({ of, legs, boom, end, from, to, deep, seed }: { of: 'read' | 'write'; legs: [number, number]; boom: number; end: number; from: number; to: number; deep: number; seed: number }) {
  const [a, b] = legs
  const top = boom - 92
  const middle = (a + b) / 2
  return (
    <g data-of={of} className={`ha-crane ha-${of}`}>
      <path className="ha-stay" d={`M${middle} ${top}L${a - 88} ${boom - 4}M${middle} ${top}L${fixed(b + (end - b) * .5)} ${boom - 4}M${middle} ${top}L${end - 20} ${boom - 4}`} />
      <path className="ha-steel" d={`M${a} 800V${boom}M${b} 800V${boom}M${a} 640H${b}M${a} 800L${b} 640M${a} 640L${b} ${boom + 8}M${a + 10} ${boom}L${middle} ${top}L${b - 10} ${boom}`} />
      <path className="ha-beam-steel" d={`M${a - 96} ${boom - 7}H${end}V${boom + 7}H${a - 96}z`} />
      <path className="ha-truss" d={many(Math.floor((end - a + 80) / 24), (i) => `M${a - 80 + i * 24} ${boom + 5}l12-10 12 10`).join('')} />
      <path className="ha-white" d={`M${b + 4} ${boom + 8}h34v24h-34z`} /><path className="ha-lit" d={`M${b + 18} ${boom + 13}h16v11h-16z`} />
      <circle className="ha-red" cx={middle} cy={top - 3} r="4" />
      <g className="ha-trolley" style={{ '--way': `${to - from}px` } as CSSProperties}>
        <path className="ha-dark" d={`M${from - 20} ${boom + 6}h40v9h-40z`} />
        <path className="ha-rope" style={{ '--deep': deep / 40, transformOrigin: `${from}px ${boom + 14}px` } as CSSProperties} d={`M${from - 11} ${boom + 14}h2v40h-2zM${from + 9} ${boom + 14}h2v40h-2z`} />
        <g className="ha-hook" style={{ '--deep': `${deep - 40}px` } as CSSProperties}>
          <path className="ha-dark" d={`M${from - 19} ${boom + 52}h38v5h-38z`} />
          <g className="ha-box"><Box x={from - 20} y={boom + 57} w={40} h={21} i={seed} /></g>
        </g>
      </g>
    </g>
  )
}

/** Heavy clouds, with their round side down. */
const CLOUD = 'M-20-200H350C372-60 368 10 330 26 318 66 258 70 238 42 214 84 146 86 124 46 100 74 44 68 36 32-6 34-30-20-20-200z'
const STORM = [[-70, 96, 1.15], [250, 50, 1], [560, 104, 1.2], [900, 58, 1.05], [1190, 100, 1.2], [1440, 54, 1]] as const
const SPRAY = 'M-64 40C-72 6-92-14-84-40-78-60-60-58-56-48-64-84-44-108-30-98-34-138-14-166 4-160 24-156 34-126 28-104 46-114 66-88 54-54 66-66 86-50 80-26 76-4 66 12 62 40z'
/** One wave after the other. It goes on left and right, so it can move by its own length. */
const swell = (y: number, high: number, long: number) => `M${-long} ${y}${many(Math.ceil(1600 / long) + 2, () => `q${long / 4} ${-high * 2} ${long / 2} 0t${long / 2} 0`).join('')}V1300H${-long}z`

const Paints = ({ id }: { id: (name: string) => string }) => (
  <defs>
    <linearGradient id={id('sky')} x1="0" y1="0" x2="0" y2="1"><stop offset=".08" className="sky-top" /><stop offset=".36" className="sky-mid" /><stop offset=".56" className="sky-low" /></linearGradient>
    <linearGradient id={id('storm')} x1="0" y1="0" x2="0" y2="1"><stop offset="0" className="ha-storm1" /><stop offset=".56" className="ha-storm2" /></linearGradient>
    <linearGradient id={id('sea')} x1="0" y1="0" x2="0" y2="1"><stop offset="0" className="ha-sea1" /><stop offset=".6" className="ha-sea2" /></linearGradient>
    <linearGradient id={id('front')} x1="0" y1="0" x2="0" y2="1"><stop offset="0" className="ha-sea2" /><stop offset=".35" className="ha-sea3" /></linearGradient>
    <linearGradient id={id('tower')}><stop offset="0" className="ha-tower1" /><stop offset=".4" className="ha-tower2" /><stop offset="1" className="ha-tower3" /></linearGradient>
    <linearGradient id={id('ray')}><stop offset="0" stopColor="#fff3b8" stopOpacity="0" /><stop offset="1" stopColor="#fff3b8" stopOpacity=".95" /></linearGradient>
    <radialGradient id={id('halo')}><stop offset="0" stopColor="#fff8d6" stopOpacity="1" /><stop offset=".25" stopColor="#ffe9a0" stopOpacity=".6" /><stop offset="1" stopColor="#ffe9a0" stopOpacity="0" /></radialGradient>
    <clipPath id={id('tower-shape')}><path d="M1302 412L1313 222H1347L1358 412z" /></clipPath>
  </defs>
)
const Bolts = () => (
  <g className="ha-bolts">
    <path className="ha-bolt" d="M520 190L474 330 506 326 452 452 492 446 440 556 548 416 508 420 562 304 528 308 566 190z" />
    <path className="ha-bolt" style={own({}, 3.7)} d="M1010 170L980 290 1008 286 962 420 1000 414 966 540 1052 384 1016 388 1050 268 1022 272 1048 170z" />
  </g>
)
const StormClouds = () => (
  <g className="ha-storm-clouds">{STORM.map(([x, y, size], i) => <g key={x} transform={`translate(${x} ${y}) scale(${size})`}><path className={i % 2 ? 'ha-cloud1' : 'ha-cloud2'} d={CLOUD} /><path className="ha-cloud3" transform="translate(60 -52) scale(.74)" d={CLOUD} /></g>)}<path className="ha-cloud3" d="M-10-300H1610V46C1400 86 1180 20 940 56S420 24 200 62 40 50-10 66z" /></g>
)
/** On its rock, with the house beside it. */
const Lighthouse = ({ id }: { id: (name: string) => string }) => {
  const paint = (name: string) => `url(#${id(name)})`
  return <>
    <g className="ha-ray"><path className="ha-turn" fill={paint('ray')} d="M1330 202L230 92V336L1330 212z" /></g>
    <path className="ha-cliff" d="M1150 668C1176 628 1190 590 1214 566S1236 470 1262 438 1310 402 1370 404 1500 424 1600 400V668z" />
    <path className="ha-cliff2" d="M1262 438C1258 500 1282 540 1262 590S1290 640 1280 668H1150C1176 628 1190 590 1214 566S1236 470 1262 438zM1420 412C1408 470 1444 520 1424 580S1450 640 1440 668H1520C1500 610 1530 540 1508 480S1520 430 1512 418z" />
    <path className="ha-cliff" d="M1082 672L1092 656 1112 650 1128 660 1140 636 1168 630 1186 648 1196 672zM1296 674L1310 652 1340 648 1356 662 1364 674zM1466 674L1480 646 1512 640 1536 658 1546 674z" />
    <path className="ha-cliff2" d="M1112 650L1128 660 1124 672H1106zM1168 630L1186 648 1196 672H1172zM1340 648L1356 662 1364 674H1342zM1512 640L1536 658 1546 674H1516z" />
    <path className="ha-wake ha-surf" d="M1060 672q24-9 48 0t48 0 48 0 48 0 48 0 48 0 48 0 48 0 48 0 48 0 48 0 48 0" />
    <path className="ha-grass" d="M1256 446C1270 420 1312 400 1370 402S1500 422 1600 398V424C1520 444 1450 434 1380 422S1290 428 1256 446z" />
    <g fill={paint('tower')}><path d="M1302 412L1313 222H1347L1358 412z" /></g>
    <g className="ha-red" clipPath={paint('tower-shape')}><path d="M1290 262h80v38h-80zM1290 340h80v38h-80z" /><path className="ha-shade" d="M1338 200h40v220h-40z" /></g>
    <path className="ha-dark" d="M1304 214H1356V222H1304zM1314 186H1346V190H1314zM1316 186C1318 172 1326 166 1330 158 1334 166 1342 172 1344 186zM1329 148h2v12h-2z" /><path className="ha-glass" d="M1316 190h28v24h-28z" />
    <circle className="ha-lamp" cx="1330" cy="202" r="120" fill={paint('halo')} />
    <path className="ha-lit" d="M1325 316h9v13h-9zM1325 392h10v20h-10z" />
    <g><path className="ha-white" d="M1402 384H1478V424H1402z" /><path className="ha-red" d="M1394 386L1410 358H1470L1486 386z" /><path className="ha-lit" d="M1414 396h13v13h-13zM1446 396h13v13h-13z" /><path className="ha-dark" d="M1454 346h10v16h-10z" /></g>
  </>
}
const Gulls = () => (
  <g className="ha-gulls">{([[420, 330, 0], [500, 372, 1.3], [980, 300, 2.4], [1090, 350, .7]] as const).map(([x, y, ahead]) => <g key={x} transform={`translate(${x} ${y})`}><g className="ha-gull" style={own({}, ahead * 4)}><path className="ha-wing" style={own({}, ahead)} d="M-20-7Q-9-13 0 0 9-13 20-7" /></g></g>)}</g>
)
/** Both cranes, and the ship they load. */
const Quay = () => <>
  <Crane of="read" legs={[34, 146]} boom={442} end={776} from={664} to={64} deep={258} seed={4} />
  <Crane of="write" legs={[176, 296]} boom={532} end={640} from={492} to={236} deep={168} seed={9} />
  <g className="ha-docked">
    {many(10, (c) => c === 3 || c === 9 ? null : many(1 + Math.round(some(c, 14) * 1.8), (r) => <Box key={`${c}-${r}`} x={418 + c * 29} y={724 - r * 16} w={28} h={15} i={c * 7 + r + 60} />))}
    <path className="ha-white" d="M366 744V656H408V744zM358 648H416V658H358z" /><path className="ha-funnel" d="M368 648V622H388V648z" /><path className="ha-lit" d="M373 668h28v7h-28zM373 685h28v6h-28zM373 701h28v6h-28z" />
    <path className="ha-hull" d="M344 738H720L768 718 734 850H360z" /><path className="ha-keel" d="M354 786H751L734 850H360z" /><path className="ha-stripe" d="M346 748H758L756 755H347z" />
  </g>
</>
const Crash = () => (
  <g className="ha-crash-group">{([[1090, .8, 0], [1200, 1.1, 2.1], [1330, .95, .9], [1450, 1.2, 2.9], [1560, .9, 1.6]] as const).map(([x, size, ahead]) => (
    <g key={x} transform={`translate(${x} 800) scale(${size})`}><g className="ha-crash" style={own({}, ahead)}><path className="ha-foam1" d={SPRAY} /><path className="ha-foam2" transform="translate(6 24) scale(.66)" d={SPRAY} /></g>
      {many(7, (i) => <circle key={i} className="ha-drop" style={own({ '--dx': Math.round(some(i + x, 2) * 190 - 95), '--high': Math.round(120 + some(i + x, 3) * 110) }, ahead)} cx="0" cy="0" r={fixed(3 + some(i, 6) * 4)} />)}</g>
  ))}</g>
)
const Boat = () => (
  <g className="ha-boat">
    <path className="ha-mast" d="M6-24V-96M6-92L-58-26M6-92L66-26" /><path className="ha-white" d="M-6-22V-62H38V-22z" /><path className="ha-lit" d="M2-54h12v13h-12zM19-54h12v13h-12z" /><path className="ha-red" d="M-12-68H44V-61H-12z" /><path className="ha-hull" d="M-82-34C-60-24 40-22 82-40L62 14H-62z" /><path className="ha-stripe" d="M-78-25C-50-16 40-14 78-30L76-24C40-8-50-10-76-19z" />
  </g>
)

const Drawing = memo(function Drawing({ small }: { small: boolean }) {
  const id = (name: string) => `ha-${name}${small ? '-small' : ''}`
  const paint = (name: string) => `url(#${id(name)})`
  return <>
    <Paints id={id} />
    <rect width="1600" height="1000" fill={paint('sky')} />
    <g className="ha-stars">{many(46, (i) => <circle key={i} cx={fixed(some(i) * 1600)} cy={fixed(some(i, 2) * 380)} r={fixed(.8 + some(i, 3) * 1.4)} />)}</g>
    <circle className="sun" cx="760" cy="452" r="58" />
    {([[250, 5, .8], [330, 52, .6], [200, 80, .7]] as const).map(([y, ahead, size]) => <g key={y} className="ha-cloud" style={own({}, ahead)}><path transform={`translate(0 ${y}) scale(${size})`} d="M0 40c0-24 26-34 46-26 10-34 66-40 84-8 26-12 62 2 62 34z" /></g>)}
    <path className="ha-farthest" d="M0 562V486C80 452 150 470 220 494S330 482 400 512 520 536 590 562zM820 562c60-22 110-34 170-30s110 6 190 30z" />
    <path className="ha-far" d="M0 562V526C70 508 150 516 230 534S350 546 420 562z" />
    <rect className="ha-storm" width="1600" height="1000" fill={paint('storm')} />
    <Bolts />
    <StormClouds />

    <rect y="560" width="1600" height="440" fill={paint('sea')} />
    <path className="ha-shine" d="M690 576h140M712 592h70M730 610h120M668 630h100M740 654h70M640 676h130M750 700h120" />
    <path className="ha-glints" d="M120 590h60M420 606h80M930 584h70M1040 622h90M560 660h60M980 690h110M90 640h70" />
    <rect className="ha-gloom" y="560" width="1600" height="440" />
    <g className="ha-lane" data-of="up"><Ships way="go" /></g>
    <g className="ha-lane" data-of="down"><Ships way="come" /></g>

    <Lighthouse id={id} />
    <Gulls />

    <path className="ha-band1" d={swell(764, 5, 320)} />

    <Quay />
    <path className="ha-band2" d={swell(806, 5, 400)} />

    <Crash />

    <g>
      <path className="ha-stone" d="M0 800H336V1000H0zM1010 800Q984 800 984 826V1000H1600V800z" />
      <path className="ha-joints" d={`M0 850H336M0 900H336M0 950H336M984 850H1600M984 900H1600M984 950H1600${many(4, (i) => `M${40 + i * 80} 806V850M${76 + i * 80} 850V900M${40 + i * 80} 900V950`).join('')}${many(9, (i) => `M${1030 + i * 68} 806V850M${1062 + i * 68} 850V900M${1030 + i * 68} 900V950`).join('')}`} />
      <path className="ha-top" d="M0 792H342V808H0zM1008 792H1600V808H990Q992 792 1008 792z" />
      {[300, 1130, 1290, 1520].map((x) => <g key={x}><path className="ha-wood" d={`M${x} 784h16v216h-16z`} /><path className="ha-wet" d={`M${x} 868h16v132h-16z`} /></g>)}
      <g><path className="ha-white" d="M1206 812h14v188h-14z" /><path className="ha-red" d={many(5, (i) => `M1206 ${830 + i * 36}h14v18h-14z`).join('')} /></g>
      <path className="ha-ladder" d={`M228 798V1000M250 798V1000${many(12, (i) => `M228 ${814 + i * 15}H250`).join('')}`} />
      <path className="ha-white" d="M1030 716h26v78h-26z" /><path className="ha-red" d="M1030 738h26v22h-26zM1026 710h34v7h-34zM1032 710q11-22 22 0z" /><path className="ha-lit" d="M1036 700h14v10h-14z" />
      {[[178, 771], [214, 771], [18, 771], [54, 771], [90, 771], [36, 750], [72, 750], [1392, 771], [1430, 771], [1411, 750]].map(([x, y], i) => <Box key={`${x}-${y}`} x={x!} y={y!} w={35} h={20} i={i + 90} />)}
      <path className="ha-dark" d="M1100 780h18v6h-5v8h-8v-8h-5zM1340 780h18v6h-5v8h-8v-8h-5z" />
    </g>
    <g className="ha-tide">
      <g transform="translate(1452 866)"><Boat /></g>
      <path fill={paint('front')} className="ha-front" d={swell(870, 7, 400)} />
      <path className="ha-crest" d={swell(870, 7, 400)} />
      <path className="ha-glints ha-near" d="M80 906h110M410 922h90M880 912h120M1180 900h70M1330 930h150M640 940h120" />
    </g>
    <g className="ha-rain-group">{many(120, (i) => <path key={i} className="ha-rain" style={own({}, some(i, 5) * 1.1)} d={`M${fixed(some(i, 6) * 1900 - 40)} ${fixed(some(i, 7) * 900 - 220)}l-14 54`} />)}</g>
    <rect className="ha-flash" width="1600" height="1000" />
  </>
})

// ---- for a phone: the lighthouse above, the ships below it, and the cranes in front

const Tall = memo(function Tall({ small }: { small: boolean }) {
  const id = (name: string) => `ha-${name}${small ? '-small' : ''}`
  const paint = (name: string) => `url(#${id(name)})`
  return <>
    <Paints id={id} />
    <rect width="780" height="1430" fill={paint('sky')} />
    <g className="ha-stars">{many(40, (i) => <circle key={i} cx={fixed(some(i) * 780)} cy={fixed(some(i, 2) * 620)} r={fixed(.9 + some(i, 3) * 1.5)} />)}</g>
    <circle className="sun" cx="150" cy="672" r="58" />
    {([[430, 24, .8], [540, 33, .6]] as const).map(([y, ahead, size]) => <g key={y} className="ha-cloud" style={own({}, ahead)}><path transform={`translate(0 ${y}) scale(${size})`} d="M0 40c0-24 26-34 46-26 10-34 66-40 84-8 26-12 62 2 62 34z" /></g>)}
    <path className="ha-farthest" transform="translate(-60 240)" d="M0 562V486C80 452 150 470 220 494S330 482 400 512 520 536 590 562z" />
    <rect className="ha-storm" width="780" height="1430" fill={paint('storm')} />
    <g transform="translate(-300 180)"><Bolts /></g>
    <g transform="translate(-200 70)"><StormClouds /></g>
    <rect y="800" width="780" height="900" fill={paint('sea')} />
    <path className="ha-shine" transform="translate(-600 246)" d="M690 576h140M712 592h70M730 610h120M668 630h100M740 654h70M640 676h130" />
    <path className="ha-glints" d="M290 846h60M60 930h80M210 962h60M330 1010h90M620 940h90M520 990h70M690 1030h60" />
    <rect className="ha-gloom" y="800" width="780" height="900" />
    <g transform="translate(-10 434) scale(.66)"><g className="ha-lane" data-of="up"><Ships way="go" /></g><g className="ha-lane" data-of="down"><Ships way="come" /></g></g>
    <g transform="translate(-690 246) scale(.95)"><Lighthouse id={id} /></g>
    <g transform="translate(-330 190)"><Gulls /></g>
    <g transform="translate(0 296)"><path className="ha-band1" d={swell(764, 5, 320)} /></g>
    <g transform="translate(-6 558) scale(.86)"><Quay /><path className="ha-band2" d={swell(806, 5, 400)} /></g>
    <g transform="translate(-880 558) scale(.86)"><Crash /></g>
    <g transform="translate(-6 558) scale(.86)">
      <path className="ha-stone" d="M0 800H336V1400H0z" />
      <path className="ha-joints" d={`${many(10, (i) => `M0 ${850 + i * 50}H336`).join('')}${many(4, (i) => `M${40 + i * 80} 806V850M${76 + i * 80} 850V900M${40 + i * 80} 900V950M${76 + i * 80} 950V1000`).join('')}`} />
      <path className="ha-top" d="M0 792H342V808H0z" /><path className="ha-wood" d="M300 784h16v500h-16z" /><path className="ha-wet" d="M300 900h16v400h-16z" />
      <path className="ha-ladder" d={`M228 798V1150M250 798V1150${many(23, (i) => `M228 ${814 + i * 15}H250`).join('')}`} />
      {[[178, 771], [214, 771], [18, 771], [54, 771], [90, 771], [36, 750], [72, 750]].map(([x, y], i) => <Box key={`${x}-${y}`} x={x!} y={y!} w={35} h={20} i={i + 90} />)}
    </g>
    <g transform="translate(0 496)"><g className="ha-tide">
      <g transform="translate(590 866) scale(1.150)"><Boat /></g>
      <path fill={paint('front')} className="ha-front" d={swell(870, 7, 400)} />
      <path className="ha-crest" d={swell(870, 7, 400)} />
      <path className="ha-glints ha-near" d="M80 916h110M410 942h90M600 912h120M240 990h120M520 1010h90" />
    </g></g>
    <g className="ha-rain-group">{many(90, (i) => <path key={i} className="ha-rain" style={own({}, some(i, 5) * 1.1)} d={`M${fixed(some(i, 6) * 900 - 40)} ${fixed(some(i, 7) * 1500 - 220)}l-14 54`} />)}</g>
    <rect className="ha-flash" width="780" height="1700" />
  </>
})

export const Harbour = (props: LivingProps) => <Living name="harbour" paces={PACES} {...props}>{props.tall ? <Tall small={!!props.small} /> : <Drawing small={!!props.small} />}</Living>
