/**
 * The wallpaper Space station. The engines are the processor, the sun comes closer with its heat, lit rooms are memory, the
 * robot arms are the disk, and the shuttles are the network. Alarm lights turn when the processor is busy for long.
 */
import { memo } from 'react'
import type { Paces } from '../living'
import { fixed, Living, many, own, some, type LivingProps } from './Living'

const PACES: Paces = {
  'st-burn': { rate: (l) => 0.6 + l.cpu * 0.8 },
  'st-ion': { rate: (l) => 0.5 + l.cpu * 2.5, hidden: (l) => l.cpu < 0.1 },
  'st-rays': { rate: (l) => 0.5 + l.heat * 2 },
  'st-ring': { rate: () => 1 },
  'st-spin': { rate: () => 1 },
  'st-float': { rate: () => 1 },
  'st-tumble': { rate: () => 1 },
  'st-twinkle': { rate: () => 1 },
  'st-blink': { rate: () => 1 },
  'st-upper': { rate: (_, of) => of * 1.9, hidden: (_, of) => of < 0.04 },
  'st-fore': { rate: (_, of) => of * 1.9, hidden: (_, of) => of < 0.04 },
  'st-hand': { rate: (_, of) => of * 1.9, hidden: (_, of) => of < 0.04 },
  'st-crate': { rate: (_, of) => of * 1.9, hidden: (_, of) => of < 0.04 },
  'st-land': { rate: (_, of) => 0.4 + of * 1.3, hidden: (_, of) => of < 0.1 },
  'st-start': { rate: (_, of) => 0.4 + of * 1.3, hidden: (_, of) => of < 0.1 },
  'st-alarm': { rate: () => 1, hidden: (l) => l.lava < 0.02 },
  'st-pulse': { rate: () => 1, hidden: (l) => l.lava < 0.02 },
}

/** Rooms, from the front of the station to its engines. More of them are lit the more memory is in use. */
const ROOMS = [...rooms(462, 13, 408), ...rooms(716, 8, 392), ...rooms(918, 9, 408)]
function rooms(from: number, across: number, top: number) {
  return many(across * 3, (i): [number, number] => [from + (i % across) * (across === 8 ? 22 : 18), top + Math.floor(i / across) * (across === 8 ? 36 : 24)])
}

/** A shuttle that looks to the right. */
const Shuttle = () => (
  <g>
    <path className="st-jet" d="M-70-9L-138 0-70 9z" /><path className="st-jet2" d="M-70-5L-108 0-70 5z" />
    <path className="st-dark" d="M-66-14L-86-48H-66L-26-14z" />
    <path className="st-white" d="M-74-15H26C56-14 78-4 84 4 74 13 50 16 24 16H-74z" /><path className="st-under" d="M-74 6H83C74 14 50 16 24 16H-74z" />
    <path className="st-dark" d="M-52 6H14L-40 32H-68z" /><path className="st-glass" d="M36-10C50-8 60-4 66 0H40z" /><path className="st-orange" d="M-22-15h10v21h-10z" />
  </g>
)

/** A robot arm that carries crates from the pallet, on its left, into the hatch. */
const Arm = ({ of, x, flip }: { of: 'read' | 'write'; x: number; flip?: boolean }) => (
  <g data-of={of} className={of === 'read' ? 'st-out' : undefined} transform={`translate(${x} 388)${flip ? ' scale(-1 1)' : ''}`}>
    <path className="st-dark" d="M-146-4H-84V2H-146z" /><path className="st-orange" d="M-142-30h26v26h-26z" /><path className="st-blue" d="M-138-54h24v24h-24z" />
    <g className="st-upper">
      <path className="st-limb" d="M0 0V-105" /><path className="st-limb2" d="M0-12V-94" />
      <g transform="translate(0 -105)"><g className="st-fore">
        <path className="st-limb" d="M0 0V-95" /><path className="st-limb2" d="M0-10V-86" />
        <g transform="translate(0 -95)"><g className="st-hand"><path className="st-claw" d="M-14 14V2H14V14M0 2V-4" /><g className="st-crate"><path className={of === 'read' ? 'st-blue' : 'st-orange'} d="M-14 6h28v26h-28z" /><path className="st-seam" d="M-14 19h28M0 6v26" /></g></g><circle className="st-joint" r="7" /></g>
        <circle className="st-joint" r="10" />
      </g></g>
    </g>
    <path className="st-dark" d="M-22 4V-8Q0-22 22-8V4z" /><circle className="st-joint" r="8" cy="-3" />
  </g>
)

const Wing = () => (
  <g><path className="st-panel" d="M-56 0H56V200H-56z" /><path className="st-cells" d={`M-28 0V200M28 0V200${many(9, (i) => `M-56 ${20 + i * 20}H56`).join('')}`} /><path className="st-gleam" d="M-56 0H8L-56 116z" /><path className="st-frame" d="M-56 0H56V200H-56zM0-40V200" /></g>
)

const Bay = ({ x, of }: { x: number; of: 'down' | 'up' }) => (
  <g>
    <path className="st-hull2" d={`M${x - 78} 490H${x + 78}V558Q${x + 78} 568 ${x + 68} 568H${x - 68}Q${x - 78} 568 ${x - 78} 558z`} />
    <path className="st-dark" d={`M${x - 78} 558H${x + 78}V568H${x - 78}z`} /><path className="st-seam" d={`M${x - 40} 506V552M${x} 506V552M${x + 40} 506V552`} />
    <g className="st-guide" data-of={of}>{[-62, -31, 0, 31, 62].map((dx, i) => <circle key={dx} className="st-lamp" style={own({}, 1.4 - Math.abs(i - 2) * .35)} cx={x + dx} cy="563" r="4.5" />)}</g>
  </g>
)

const Siren = ({ x, y, light, glow }: { x: number; y: number; light: string; glow: string }) => (
  <g transform={`translate(${x} ${y})`}>
    <g className="st-siren"><circle className="st-pulse" fill={glow} r="110" /><g className="st-alarm"><path fill={light} d="M0-3L260-74V74L0 3z" /><path fill={light} d="M0-3L-260-74V74L0 3z" /></g></g>
    <path className="st-dark" d="M-11 7H11V13H-11z" /><path className="st-bulb" d="M-8 7V-1Q0-13 8-1V7z" />
  </g>
)

const PLANET = 2560
/** On the planet, at an angle, and how far below its edge. */
const place = (turn: number, deep: number) => `rotate(${turn.toFixed(1)}) translate(0 ${deep - 1760})`
const LAND = 'M-150 20C-120-24-60-6-20-28S70-40 110-14 190-4 170 34 90 40 60 70-10 60-50 80-90 50-120 62-180 50-150 20z'
const VEIL = 'M-170 0C-110-16-50-4 10-14S120-10 180 0C120 12 60 4 0 14S-110 14-170 0z'

const Paints = ({ id, tall = false }: { id: (name: string) => string; tall?: boolean }) => <>
  <defs>
    <linearGradient id={id('sky')} x1="0" y1="0" x2="0" y2="1"><stop offset="0" className="sky-top" /><stop offset=".45" className="sky-mid" /><stop offset=".85" className="sky-low" /></linearGradient>
    <linearGradient id={id('hull')} x1="0" y1="0" x2="0" y2="1"><stop offset="0" className="st-hull-a" /><stop offset=".45" className="st-hull-b" /><stop offset="1" className="st-hull-c" /></linearGradient>
    <linearGradient id={id('plume')}><stop offset="0" stopColor="#d9f3ff" stopOpacity=".95" /><stop offset=".25" stopColor="#6cc4ff" stopOpacity=".75" /><stop offset="1" stopColor="#4a78ff" stopOpacity="0" /></linearGradient>
    <linearGradient id={id('core')}><stop offset="0" stopColor="#fff" /><stop offset="1" stopColor="#bfe8ff" stopOpacity="0" /></linearGradient>
    <radialGradient id={id('nozzle')}><stop offset="0" stopColor="#bfe6ff" stopOpacity=".9" /><stop offset=".4" stopColor="#5fb2ff" stopOpacity=".35" /><stop offset="1" stopColor="#5fb2ff" stopOpacity="0" /></radialGradient>
    <radialGradient id={id('sun')}><stop offset="0" stopColor="#fffdf0" /><stop offset=".6" stopColor="#ffe28a" /><stop offset="1" stopColor="#ffab3d" /></radialGradient>
    <radialGradient id={id('halo')}><stop offset="0" stopColor="#ffd873" stopOpacity=".9" /><stop offset=".3" stopColor="#ff9f45" stopOpacity=".42" /><stop offset="1" stopColor="#ff7a2e" stopOpacity="0" /></radialGradient>
    <radialGradient id={id('warm')} gradientUnits="userSpaceOnUse" cx={tall ? 130 : 250} cy={tall ? 480 : 230} r="1300"><stop offset="0" stopColor="#ff8a3c" stopOpacity=".8" /><stop offset=".5" stopColor="#ff6a35" stopOpacity=".3" /><stop offset="1" stopColor="#ff5a35" stopOpacity="0" /></radialGradient>
    <radialGradient id={id('red')} gradientUnits="userSpaceOnUse" cx="0" cy="0" r="260"><stop offset="0" stopColor="#ff5a48" /><stop offset=".3" stopColor="#ff3b30" stopOpacity=".6" /><stop offset="1" stopColor="#ff3b30" stopOpacity="0" /></radialGradient>
    <radialGradient id={id('alarm')}><stop offset="0" stopColor="#ff3b30" stopOpacity=".9" /><stop offset="1" stopColor="#ff3b30" stopOpacity="0" /></radialGradient>
    <radialGradient id={id('air')} gradientUnits="userSpaceOnUse" cx="800" cy={PLANET} r="1860"><stop offset=".945" className="st-air" stopOpacity=".85" /><stop offset=".962" className="st-air" stopOpacity=".32" /><stop offset="1" className="st-air" stopOpacity="0" /></radialGradient>
    <linearGradient id={id('planet')} x1="0" y1="0" x2="0" y2=".12"><stop offset="0" className="st-sea1" /><stop offset="1" className="st-sea2" /></linearGradient>
    <clipPath id={id('globe')}><circle cx="800" cy={PLANET} r="1760" /></clipPath>
  </defs>
</>
const Moon = () => (
  <g><circle className="st-moon" cx="1420" cy="190" r="46" /><path className="st-moon2" d="M1452 157A46 46 0 1 1 1393 227 52 52 0 0 0 1452 157z" /><circle className="st-moon2" cx="1405" cy="176" r="9" /><circle className="st-moon2" cx="1428" cy="196" r="6" /></g>
)
const Sun = ({ id }: { id: (name: string) => string }) => {
  const paint = (name: string) => `url(#${id(name)})`
  return <>
    <g className="st-sun">
      <circle r="190" fill={paint('halo')} />
      <g className="st-rays">{many(12, (i) => <path key={i} transform={`rotate(${i * 30})`} d={i % 2 ? 'M-5-46L0-70 5-46z' : 'M-6-46L0-84 6-46z'} />)}</g>
      <circle r="38" fill={paint('sun')} />
    </g>
  </>
}
const Planet = ({ id }: { id: (name: string) => string }) => {
  const paint = (name: string) => `url(#${id(name)})`
  return <>
    <circle cx="800" cy={PLANET} r="1860" fill={paint('air')} />
    <circle cx="800" cy={PLANET} r="1760" fill={paint('planet')} />
    <g clipPath={paint('globe')}>
      <g transform={`translate(800 ${PLANET})`}>
        <g className="st-spin">
          {many(20, (i) => <g key={i} transform={place(i * 18 + some(i, 31) * 7, 62 + some(i, 32) * 90)}><path className="st-land" transform={`scale(${fixed(1 + some(i, 33) * .9)} ${fixed(.45 + some(i, 34) * .4)})`} d={LAND} /><g className="st-towns">{many(9, (n) => <circle key={n} cx={fixed(some(i * 9 + n, 35) * 240 - 120)} cy={fixed(some(i * 9 + n, 36) * 34)} r={fixed(1.4 + some(n, 37) * 2)} />)}</g></g>)}
          {many(26, (i) => <path key={i} className="st-veil" transform={`${place(i * 13.8 + some(i, 41) * 6, 26 + some(i, 42) * 130)} scale(${fixed(.6 + some(i, 43) * .8)})`} d={VEIL} />)}
        </g>
      </g>
      <circle className="st-rim" cx="800" cy={PLANET} r="1757" />
    </g>
  </>
}
/** All that belongs to the station and flies with it. */
const Hull = ({ id }: { id: (name: string) => string }) => {
  const paint = (name: string) => `url(#${id(name)})`
  return <>
    <g className="st-back">
      <path className="st-ring-edge" d="M800 152A74 288 0 0 1 800 728" /><path className="st-ring-body" d="M800 152A74 288 0 0 1 800 728" />
    </g>
    <path className="st-spoke" d="M800 160V720M800 440L866 300M800 440L866 580" />
    <g transform="translate(1146 356) scale(1 -1)"><Wing /></g><g transform="translate(1146 524)"><Wing /></g>
    <Arm of="write" x={586} /><Arm of="read" x={1000} flip />

    <g className="st-lane" data-of="down">{many(3, (i) => <g key={i} className="st-land-way" style={own({}, i * 6 + 4.2)}><Shuttle /></g>)}</g>
    <g className="st-lane" data-of="up">{many(3, (i) => <g key={i} className="st-start-way" style={own({}, i * 6 + 5.4)}><Shuttle /></g>)}</g>
    <Bay x={560} of="down" /><Bay x={976} of="up" />

    <circle className="st-nozzles" cx="1232" cy="440" r="150" fill={paint('nozzle')} />
    <g className="st-plumes">{[404, 440, 476].map((y, i) => (
      <g key={y} transform={`translate(1228 ${y})`}><g className="st-burn" style={own({}, i * .13)}><path fill={paint('plume')} d="M0-15C90-24 210-12 400 0 210 12 90 24 0 15z" /><path fill={paint('core')} d="M0-8C50-10 110-5 200 0 110 5 50 10 0 8z" /></g></g>
    ))}</g>
    <g className="st-ions">{many(9, (i) => <path key={i} className="st-ion" style={own({}, some(i, 51) * 2)} strokeDasharray={`${14 + i * 3} ${170 - i * 3}`} d={`M1236 ${392 + i * 12}L1610 ${fixed(330 + i * 27)}`} />)}</g>
    <path className="st-dark" d="M1196 392H1212L1230 386V422L1212 416H1196zM1196 428H1212L1230 422V458L1212 452H1196zM1196 464H1212L1230 458V494L1212 488H1196z" />

    <path fill={paint('hull')} d="M1086 386H1186Q1200 386 1200 400V480Q1200 494 1186 494H1086z" /><path className="st-hull2" d="M1100 398H1186V430H1100zM1100 450H1186V482H1100z" /><path className="st-orange" d="M1112 398h8v32h-8zM1112 450h8v32h-8z" />
    <path fill={paint('hull')} d="M900 386H1078Q1092 386 1092 400V480Q1092 494 1078 494H900z" />
    <path fill={paint('hull')} d="M452 386H704V494H452Q438 494 438 480V400Q438 386 452 386z" />
    <path fill={paint('hull')} d="M716 362H884Q904 362 904 382V498Q904 518 884 518H716Q696 518 696 498V382Q696 362 716 362z" />
    <path fill={paint('hull')} d="M440 396V484L404 470Q376 458 376 440T404 410z" /><path className="st-glass" d="M424 408V438H388Q392 424 408 414z" /><path className="st-seam" d="M406 415V438" />
    <path className="st-seam" d="M572 386V494M696 378H904M696 502H904M1010 386V494M440 392H690M910 392H1086" /><path className="st-orange" d="M452 486H696V490H452zM904 486H1086V490H904z" />
    <path className="st-shadow" d="M438 474H696V494H452Q438 494 438 480zM696 492H904V498Q904 518 884 518H716Q696 518 696 498zM904 474H1200V480Q1200 494 1186 494H904z" />
    <g className="st-windows">{ROOMS.map(([x, y], i) => <rect key={i} x={x} y={y} width="11" height="13" rx="3" />)}</g>
    <g className="st-rooms">{ROOMS.map(([x, y], i) => <rect key={i} style={{ '--from': ((i + some(i, 61) * 12) / (ROOMS.length + 12)).toFixed(3) } as never} x={x} y={y} width="11" height="13" rx="3" />)}</g>

    <g>
      <path className="st-ring-edge" d="M800 152A74 288 0 0 0 800 728" /><path className="st-ring-body" d="M800 152A74 288 0 0 0 800 728" />
      <path className="st-ring-windows" d="M800 152A74 288 0 0 0 800 728" /><path className="st-ring-full" d="M800 152A74 288 0 0 0 800 728" />
    </g>
    <g><path className="st-spoke" d="M416 408V352" /><path className="st-white" d="M386 344Q400 372 440 366 416 350 412 326 394 328 386 344z" /><path className="st-spoke" d="M414 348L398 332" /><circle className="st-blink" cx="396" cy="330" r="4" /></g>
    {[[474, 374], [870, 350], [1180, 374]].map(([x, y]) => <Siren key={x} x={x!} y={y!} light={paint('red')} glow={paint('alarm')} />)}
  </>
}
const Astronaut = () => (
  <g className="st-astronaut">
        <path className="st-under" d="M-26-22h14v46h-14z" /><path className="st-white" d="M-16-18Q0-26 16-18L20 20 24 50H8L2 26-6 52H-22L-16 20zM14-14L42 0 38 12 14 4zM-14-12L-40-26-34-38-10-24z" /><circle className="st-white" cy="-38" r="20" /><path className="st-visor" d="M-6-50Q16-54 18-38 16-24-6-28-14-38-6-50z" /><path className="st-orange" d="M-8-8h16v10h-16z" />
      </g>
)

const Drawing = memo(function Drawing({ small }: { small: boolean }) {
  const id = (name: string) => `st-${name}${small ? '-small' : ''}`
  const paint = (name: string) => `url(#${id(name)})`
  return <>
    <Paints id={id} />
    <rect width="1600" height="1000" fill={paint('sky')} />
    <g className="st-stars">
      {many(110, (i) => <circle key={i} cx={fixed(some(i) * 1600)} cy={fixed(some(i, 2) * 820)} r={fixed(.7 + some(i, 3) ** 3 * 1.9)} opacity={fixed(.35 + some(i, 4) * .6)} />)}
      {many(12, (i) => <path key={i} className="st-twinkle" style={own({}, some(i, 5) * 8)} transform={`translate(${fixed(60 + some(i, 6) * 1500)} ${fixed(40 + some(i, 7) * 660)}) scale(${fixed(.5 + some(i, 8) * .6)})`} d="M0-11Q1-1 11 0 1 1 0 11-1 1-11 0-1-1 0-11z" />)}
    </g>
    <Moon />
    <rect className="st-warm" width="1600" height="1000" fill={paint('warm')} />
    <Sun id={id} />

    <Planet id={id} />

    <g className="st-station">
      <Hull id={id} />
      <path className="st-tether" d="M384 446C340 470 330 420 296 440" />
      <g transform="translate(284 424) scale(.62)"><Astronaut /></g>
    </g>
  </>
})

// ---- for a phone: the station stands upright, with its engines towards the planet

const Tall = memo(function Tall({ small }: { small: boolean }) {
  const id = (name: string) => `st-${name}${small ? '-small' : ''}`
  const paint = (name: string) => `url(#${id(name)})`
  return <>
    <Paints id={id} tall />
    <rect width="780" height="1700" fill={paint('sky')} />
    <g className="st-stars">
      {many(90, (i) => <circle key={i} cx={fixed(some(i) * 780)} cy={fixed(some(i, 2) * 1400)} r={fixed(.8 + some(i, 3) ** 3 * 2)} opacity={fixed(.35 + some(i, 4) * .6)} />)}
      {many(10, (i) => <path key={i} className="st-twinkle" style={own({}, some(i, 5) * 8)} transform={`translate(${fixed(40 + some(i, 6) * 700)} ${fixed(380 + some(i, 7) * 860)}) scale(${fixed(.6 + some(i, 8) * .7)})`} d="M0-11Q1-1 11 0 1 1 0 11-1 1-11 0-1-1 0-11z" />)}
    </g>
    <g transform="translate(-770 330)"><Moon /></g>
    <rect className="st-warm" width="780" height="1700" fill={paint('warm')} />
    <Sun id={id} />
    <g transform="translate(-410 640)"><Planet id={id} /></g>
    <g className="st-station"><g transform="translate(400 850) rotate(90) scale(.98 -.98) translate(-800 -440)"><Hull id={id} /></g>
      <path className="st-tether" d="M392 448C330 470 262 520 214 566" />
      <g transform="translate(192 584) scale(.95)"><Astronaut /></g>
    </g>
  </>
})

export const Station = (props: LivingProps) => <Living name="station" paces={PACES} {...props}>{props.tall ? <Tall small={!!props.small} /> : <Drawing small={!!props.small} />}</Living>
