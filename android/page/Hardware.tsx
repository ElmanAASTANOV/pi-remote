/** The speed of the processor, the interfaces of the board and its pins. */
import { useEffect, useState, type ReactNode } from 'react'
import type { Speed } from '../../src/backend'
import { allowSwitching, followPins, loadHardware, setPin, setWay, useHardware, WAYS } from '../../src/hardware'
import { HEADER, isFree, meaningOf, pinCount, type PinState, type WayName } from '../../src/probe/hardware'
import { backToNormal, faster, loadSpeed, onTrial, TEST_SECONDS, test, trySpeed, useSpeed } from '../../src/speed'
import { useApp } from '../../src/store'
import { Icon, type IconName } from '../../src/ui/icons'
import { askToRestart, sureOfSpeed } from './careful'
import { Badge, Bar, Chips, Empty, Group, Scroll, Sheet, Spinner, SwitchRow, type Tint } from './parts'

const SIGNS: Record<WayName, [IconName, Tint]> = { i2c: ['mesh', 'blue'], spi: ['gauge', 'violet'], onewire: ['heat', 'amber'], serial: ['cable', 'berry'], console: ['keyboard', 'slate'], camera: ['camera', 'teal'] }

export function HardwarePage() {
  const { hardware: h, problem, busy } = useHardware()
  useEffect(() => { void loadHardware(); void loadSpeed() }, [])
  const ways = (Object.keys(WAYS) as WayName[]).filter((w) => h?.ways[w])
  const waits = ways.filter((w) => h!.ways[w]!.set !== h!.ways[w]!.live)
  const speed = useSpeed((s) => s.speed)
  return (
    <>
      <Bar title="Hardware" />
      <Scroll onRefresh={() => Promise.all([loadHardware(), loadSpeed()])}>
        {problem && <p className="problem" role="alert">{problem}</p>}
        <SpeedCard />
        {!h && !problem && <Spinner text="Looking at the board…" />}
        {waits.length > 0 && <div className="strip"><p><b>{waits.map((w) => WAYS[w].name).join(', ')}</b> {waits.length === 1 ? 'changes' : 'change'} with the next restart.</p><button className="soft" onClick={askToRestart}>Restart</button></div>}
        {ways.length > 0 && (
          <Group title="Interfaces" note={h!.canSet ? 'Ready-made jobs for some of the pins' : 'To change them, the Pi needs raspi-config'}>
            <div className="card list">
              {ways.map((w) => {
                const { set, live } = h!.ways[w]!
                const [icon, tint] = SIGNS[w]
                return <SwitchRow key={w} lead={<Badge icon={icon} tint={tint} />} title={WAYS[w].name} note={set !== live ? `${set ? 'On' : 'Off'} after a restart` : `${WAYS[w].about}${w === 'onewire' && live && h!.oneWire.length ? `. ${h!.oneWire.length} found` : ''}`} on={set} busy={busy === w} disabled={!h!.canSet || busy !== null || (w === 'console' && !set && !h!.ways.serial?.set)} onChange={(to) => void setWay(w, to)} />
              })}
            </div>
          </Group>
        )}
        {h?.hasPins && <Pins />}
        {h && !h.hasPins && !ways.length && !speed && <Empty icon="cpu" title="Nothing to set here" text="This page needs a Raspberry Pi with Raspberry Pi OS." />}
      </Scroll>
    </>
  )
}

// ---- pins. The header stands upright, as when the board lies with its pins to the right.

function Pins() {
  const { pins, pinProblem, mayswitch } = useHardware()
  const [chosen, setChosen] = useState<number | null>(null)
  useEffect(followPins, [])
  const count = pinCount(useApp((s) => s.info!.model))
  const free = pins ? [...pins.values()].filter(isFree).length : 0
  const pin = (place: number) => {
    const at = HEADER[place - 1]!
    const p = typeof at === 'number' ? pins?.get(at) : undefined
    const m = meaningOf(at, p)
    const high = p?.high === true || at === '3V3' || at === '5V'
    const job = p?.job ? (m.tone === 'onewire' ? '1-Wire' : /^\d+$/.test(m.sign) ? `GPIO ${m.sign}` : m.sign) : typeof at === 'number' ? `GPIO ${at}` : m.name
    return (
      <button key={place} type="button" className={`pin ${m.tone}${high ? ' high' : ''}`} aria-label={`Pin ${place}, ${m.name}${p ? `, ${p.high ? 'high' : 'low'}` : ''}`} onClick={() => setChosen(place)}>
        <span>{job}{p && isFree(p) && <small>{p.way === 'out' ? 'output' : 'input'}</small>}</span><i><b>{place}</b></i>
      </button>
    )
  }
  return (
    <Group title="Pins" note={pins ? `Live from the board. ${free} are free` : 'Reading the pins…'}>
      {pinProblem && <p className="problem" role="alert">{pinProblem}</p>}
      <div className="card list"><SwitchRow lead={<Badge icon={mayswitch ? 'warning' : 'lock'} tint={mayswitch ? 'brick' : 'slate'} />} title="Allow switching pins" note="A pin you switch acts at once" on={mayswitch} disabled={!pins} onChange={(to) => void allowSwitching(to)} /></div>
      <div className={pins ? 'card header' : 'card header dark'}>{Array.from({ length: count }, (_, i) => pin(i + 1))}</div>
      {chosen !== null && <Pin place={chosen} pins={pins} may={mayswitch} onClose={() => setChosen(null)} />}
    </Group>
  )
}

function Pin({ place, pins, may, onClose }: { place: number; pins: Map<number, PinState> | null; may: boolean; onClose: () => void }) {
  const at = HEADER[place - 1]!
  const p = typeof at === 'number' ? pins?.get(at) : undefined
  const m = meaningOf(at, p)
  const can = p && isFree(p)
  return (
    <Sheet label={m.name} onClose={onClose}>
      <div className="sheet-form">
        <header className="pin-head"><span className={`pin big ${m.tone}${p?.high || at === '3V3' || at === '5V' ? ' high' : ''}`}><i><b>{place}</b></i></span><div><h2>{m.name}</h2><small>Pin {place}{p && p.way !== 'off' && `, ${p.way === 'out' ? 'output, ' : p.way === 'in' ? 'input, ' : ''}${p.high ? 'high' : 'low'}`}</small></div></header>
        <p>{m.text}</p>
        {can && !may && <p className="strip"><Icon name="lock" size={20} />Turn on “Allow switching pins” to change it.</p>}
        {can && may && (
          <>
            <Chips label="It is an" value={p.way === 'out' ? 'out' : 'in'} options={[{ value: 'in', name: 'Input', icon: 'enter' }, { value: 'out', name: 'Output', icon: 'leave' }]} onChange={(way) => way !== p.way && void setPin(p.gpio, way === 'out' ? ['out', 'low'] : ['in', p.pull ?? 'none'])} />
            {p.way === 'out' ? <div className="card list"><SwitchRow title={p.high ? 'High, 3.3 volts' : 'Low, no voltage'} on={p.high === true} onChange={(to) => void setPin(p.gpio, ['out', to ? 'high' : 'low'])} /></div>
              : <div><p className="label">When nothing is connected</p><Chips label="When nothing is connected" value={p.pull ?? 'none'} options={[{ value: 'up', name: 'Pull up' }, { value: 'down', name: 'Pull down' }, { value: 'none', name: 'Nothing' }]} onChange={(to) => void setPin(p.gpio, ['in', to])} /></div>}
          </>
        )}
      </div>
    </Sheet>
  )
}

// ---- speed

function SpeedCard() {
  const s = useSpeed((x) => x.speed)
  if (!s) return null
  const trial = onTrial(s)
  const can = trial || !s.obstacle || s.percent > 0
  return (
    <section className="hero amber">
      <Gauge part={s.mostPercent ? Math.max(0, (s.now / s.normal - 1) * 100) / s.mostPercent : 0} />
      <h2>{s.now} MHz</h2>
      <p>{trial ? 'On trial, until the next restart' : s.percent > 0 ? `${s.percent}% faster than normal` : s.obstacle ?? 'Normal speed for this model'}</p>
      {can && <button className="soft" onClick={() => (trial ? void test() : useSpeed.setState({ open: true }))}><Icon name="gauge" size={20} />{trial ? 'Test and keep it' : s.percent > 0 ? 'Change the speed' : 'Speed it up'}</button>}
    </section>
  )
}

/** A dial from a quarter past seven to a quarter to five. */
function Gauge({ part, busy }: { part: number; busy?: boolean }) {
  const arc = 'M32 118A62 62 0 1 1 128 118'
  return (
    <svg className={busy ? 'gauge busy' : 'gauge'} viewBox="0 0 160 126" aria-hidden="true">
      <defs><linearGradient id="dial-colour" x1="0" x2="1"><stop offset="0" stopColor="#46b982" /><stop offset=".6" stopColor="#efb04a" /><stop offset="1" stopColor="#e8743b" /></linearGradient></defs>
      <path d={arc} className="track-line" pathLength={100} /><path d={arc} className="fill" pathLength={100} strokeDasharray={`${Math.min(1, part) * 100} 100`} opacity={part > 0 ? 1 : 0} />
      <g transform={`rotate(${-129 + Math.min(1, part) * 258} 80 78)`}><path className="needle" d="M77 78 80 32 83 78z" /></g><circle className="hub" cx="80" cy="78" r="8" />
    </svg>
  )
}

const close = () => useSpeed.setState({ open: false, result: null })

/** Lies over any page, since the device restarts in between. */
export function SpeedSheets() {
  const { speed, open, testing, result } = useSpeed()
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!testing) return
    const timer = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(timer)
  }, [testing])
  if (!open || !speed) return null
  const seconds = testing ? Math.min(TEST_SECONDS, Math.max(0, (now - testing) / 1000)) : 0
  if (testing) return (
    <Sheet label="Testing the speed" solid onClose={() => {}}><div className="sheet-form middle"><Gauge part={seconds / TEST_SECONDS} busy /><h2>Testing {speed.now} MHz</h2><p role="status">All cores work as hard as they can. The app checks their sums, the heat and the power.</p><p><b>{seconds < TEST_SECONDS ? `${Math.ceil(TEST_SECONDS - seconds)} seconds left` : 'Almost done'}</b></p></div></Sheet>
  )
  if (result) return (
    <Sheet label={result.title} onClose={close}><div className="sheet-form middle"><span className={result.good ? 'sheet-sign' : 'sheet-sign bad'}><Icon name={result.good ? 'check' : 'warning'} size={30} /></span><h2>{result.title}</h2><p role="status">{result.text}</p><div className="answers"><button className="strong" onClick={close}>Done</button></div></div></Sheet>
  )
  return <Choose speed={speed} />
}

function Choose({ speed: s }: { speed: Speed }) {
  const [percent, setPercent] = useState(s.percent || s.mostPercent)
  const same = percent === s.percent
  return (
    <Sheet label="Processor speed" onClose={close}>
      <div className="sheet-form">
        <div className="middle"><Gauge part={percent / s.mostPercent} /><h2>{faster(s, percent)} MHz</h2><p>{percent ? `${percent}% faster than normal` : 'Normal speed'}</p></div>
        <label className="slide"><span>Normal</span><input type="range" min={0} max={s.mostPercent} step={1} value={percent} aria-label="Speed" aria-valuetext={`${faster(s, percent)} MHz`} style={{ ['--part' as string]: `${(percent / s.mostPercent) * 100}%` }} onChange={(e) => setPercent(Number(e.target.value))} /><span>+{s.mostPercent}%</span></label>
        <ul className="promises">
          <Care icon="heat" title="It gets warmer">{s.heat !== null && `Now ${Math.round(s.heat)} °C. `}In a closed case, give it a heatsink. At 80 °C the chip slows itself down.</Care>
          <Care icon="power" title="It needs a good power supply">If the power is weak, programs can crash and files can break.</Care>
          <Care icon="refresh" title="First on trial">The device restarts with the new speed, and the app tests it for {TEST_SECONDS} seconds. It keeps it only if all goes well. If the device hangs, unplug it and plug it in again. It then starts at its old speed.</Care>
        </ul>
        {s.obstacle && percent > 0 && !same && <p className="problem">{s.obstacle}</p>}
        <div className="answers tall">
          {percent === 0 ? <button className="strong" disabled={same} onClick={() => void sureOfSpeed(s.normal).then((yes) => { if (yes) void backToNormal() })}>Restart at normal speed</button> : <button className="strong" disabled={same || s.obstacle !== null} onClick={() => void sureOfSpeed(faster(s, percent)).then((yes) => { if (yes) void trySpeed(percent) })}>Restart and try it</button>}
          <button className="soft" onClick={close}>Cancel</button>
        </div>
      </div>
    </Sheet>
  )
}
const Care = ({ icon, title, children }: { icon: IconName; title: string; children: ReactNode }) => <li><Icon name={icon} size={20} /><p><b>{title}</b><small>{children}</small></p></li>
