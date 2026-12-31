/** The speed of the processor, the interfaces of the board and its pins. */
import { useEffect, useState, type ReactNode } from 'react'
import { list, rich, say, sentences } from '../../src/language'
import type { Speed } from '../../src/backend'
import { allowSwitching, followPins, loadHardware, setPin, setWay, useHardware, WAYS } from '../../src/hardware'
import { HEADER, isFree, meaningOf, pinCount, type PinState, type WayName } from '../../src/probe/hardware'
import { backToNormal, faster, loadSpeed, onTrial, TEST_SECONDS, test, trySpeed, useSpeed } from '../../src/speed'
import { useApp } from '../../src/store'
import { Icon, type IconName } from '../../src/ui/icons'
import { askToRestart, sureOfSpeed } from './careful'
import { Badge, Bar, Chips, Empty, Group, Scroll, Sheet, Spinner, SwitchRow, type Tint } from './parts'

const SIGNS: Record<WayName, [IconName, Tint]> = { i2c: ['mesh', 'blue'], spi: ['gauge', 'violet'], onewire: ['heat', 'amber'], serial: ['cable', 'berry'], console: ['keyboard', 'slate'], camera: ['camera', 'teal'] }

/** "Pin 11, output, high" */
function sayPin(place: number, p: { way: string; high: boolean | null } | undefined) {
  if (!p || p.way === 'off') return say('hardware.pin', { place })
  const level = say(p.high ? 'hardware.high' : 'hardware.low')
  return p.way === 'out' || p.way === 'in' ? say('hardware.pinAtWay', { place, way: say(p.way === 'out' ? 'hardware.wordOutput' : 'hardware.wordInput'), level }) : say('hardware.pinAt', { place, level })
}

export function HardwarePage() {
  const { hardware: h, problem, busy } = useHardware()
  useEffect(() => { void loadHardware(); void loadSpeed() }, [])
  const ways = (Object.keys(WAYS) as WayName[]).filter((w) => h?.ways[w])
  const waits = ways.filter((w) => h!.ways[w]!.set !== h!.ways[w]!.live)
  const speed = useSpeed((s) => s.speed)
  return (
    <>
      <Bar title={say('hardware.hardware')} />
      <Scroll onRefresh={() => Promise.all([loadHardware(), loadSpeed()])}>
        {problem && <p className="problem" role="alert">{problem}</p>}
        <SpeedCard />
        {!h && !problem && <Spinner text={say('hardware.lookingBoard')} />}
        {waits.length > 0 && <div className="strip"><p>{rich('hardware.changeRestart', { n: waits.length, names: list(waits.map((w) => WAYS[w].name)) })}</p><button className="soft" onClick={askToRestart}>{say('power.restart2')}</button></div>}
        {ways.length > 0 && (
          <Group title={say('hardware.interfaces')} note={h!.canSet ? say('hardware.readyMadeJobsSome') : say('hardware.changeThemPiNeeds')}>
            <div className="card list">
              {ways.map((w) => {
                const { set, live } = h!.ways[w]!
                const [icon, tint] = SIGNS[w]
                return <SwitchRow key={w} lead={<Badge icon={icon} tint={tint} />} title={WAYS[w].name} note={set !== live ? say(set ? 'hardware.onRestart' : 'hardware.offRestart') : w === 'onewire' && live && h!.oneWire.length ? say('hardware.found', { about: WAYS[w].about, n: h!.oneWire.length }) : WAYS[w].about} on={set} busy={busy === w} disabled={!h!.canSet || busy !== null || (w === 'console' && !set && !h!.ways.serial?.set)} onChange={(to) => void setWay(w, to)} />
              })}
            </div>
          </Group>
        )}
        {h?.hasPins && <Pins />}
        {h && !h.hasPins && !ways.length && !speed && <Empty icon="cpu" title={say('hardware.nothingSetHere')} text={say('hardware.pageNeedsRaspberryPiWith')} />}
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
    const job = p?.job ? (m.tone === 'onewire' ? say('hardware.n1Wire') : /^\d+$/.test(m.sign) ? say('hardware.gpio', { sign: m.sign }) : m.sign) : typeof at === 'number' ? say('hardware.gpio2', { at }) : m.name
    return (
      <button key={place} type="button" className={`pin ${m.tone}${high ? ' high' : ''}`} aria-label={say(!p ? 'hardware.pinLabel' : p.high ? 'hardware.pinHigh' : 'hardware.pinLow', { place, name: m.name })} onClick={() => setChosen(place)}>
        <span>{job}{p && isFree(p) && <small>{say(p.way === 'out' ? 'hardware.wordOutput' : 'hardware.wordInput')}</small>}</span><i><b>{place}</b></i>
      </button>
    )
  }
  return (
    <Group title={say('hardware.pins')} note={pins ? say('hardware.liveFromBoardAre', { free }) : say('hardware.readingPins')}>
      {pinProblem && <p className="problem" role="alert">{pinProblem}</p>}
      <div className="card list"><SwitchRow lead={<Badge icon={mayswitch ? 'warning' : 'lock'} tint={mayswitch ? 'brick' : 'slate'} />} title={say('hardware.allowSwitchingPins')} note={say('hardware.pinSwitchActsOnce2')} on={mayswitch} disabled={!pins} onChange={(to) => void allowSwitching(to)} /></div>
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
        <header className="pin-head"><span className={`pin big ${m.tone}${p?.high || at === '3V3' || at === '5V' ? ' high' : ''}`}><i><b>{place}</b></i></span><div><h2>{m.name}</h2><small>{sayPin(place, p)}</small></div></header>
        <p>{m.text}</p>
        {can && !may && <p className="strip"><Icon name="lock" size={20} />{say('hardware.turnAllowSwitchingPins')}</p>}
        {can && may && (
          <>
            <Chips label={say('hardware.itIsAn')} value={p.way === 'out' ? 'out' : 'in'} options={[{ value: 'in', name: say('hardware.input'), icon: 'enter' }, { value: 'out', name: say('hardware.output'), icon: 'leave' }]} onChange={(way) => way !== p.way && void setPin(p.gpio, way === 'out' ? ['out', 'low'] : ['in', p.pull ?? 'none'])} />
            {p.way === 'out' ? <div className="card list"><SwitchRow title={p.high ? say('hardware.high33Volts') : say('hardware.lowNoVoltage')} on={p.high === true} onChange={(to) => void setPin(p.gpio, ['out', to ? 'high' : 'low'])} /></div>
              : <div><p className="label">{say('hardware.whenNothingConnected')}</p><Chips label={say('hardware.whenNothingConnected')} value={p.pull ?? 'none'} options={[{ value: 'up', name: say('hardware.pullUp') }, { value: 'down', name: say('hardware.pullDown') }, { value: 'none', name: say('fileDetails.nothing') }]} onChange={(to) => void setPin(p.gpio, ['in', to])} /></div>}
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
      <h2>{say('speed.mhz', { now: s.now })}</h2>
      <p>{trial ? say('hardware.trialUntilNextRestart') : s.percent > 0 ? say('speed.fasterThanNormal', { percent: s.percent }) : s.obstacle ?? say('hardware.normalSpeedModel')}</p>
      {can && <button className="soft" onClick={() => (trial ? void test() : useSpeed.setState({ open: true }))}><Icon name="gauge" size={20} />{trial ? say('hardware.testKeep') : s.percent > 0 ? say('hardware.changeSpeed') : say('hardware.speedUp')}</button>}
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
    <Sheet label={say('speed.testingSpeed')} solid onClose={() => {}}><div className="sheet-form middle"><Gauge part={seconds / TEST_SECONDS} busy /><h2>{say('hardware.testingMhz', { now: speed.now })}</h2><p role="status">{say('speed.allCoresWorkAs')}</p><p><b>{seconds < TEST_SECONDS ? say('speed.secondsLeft', { TEST_SECONDS: Math.ceil(TEST_SECONDS - seconds) }) : say('speed.almostDone')}</b></p></div></Sheet>
  )
  if (result) return (
    <Sheet label={result.title} onClose={close}><div className="sheet-form middle"><span className={result.good ? 'sheet-sign' : 'sheet-sign bad'}><Icon name={result.good ? 'check' : 'warning'} size={30} /></span><h2>{result.title}</h2><p role="status">{result.text}</p><div className="answers"><button className="strong" onClick={close}>{say('bluetooth.done')}</button></div></div></Sheet>
  )
  return <Choose speed={speed} />
}

function Choose({ speed: s }: { speed: Speed }) {
  const [percent, setPercent] = useState(s.percent || s.mostPercent)
  const same = percent === s.percent
  return (
    <Sheet label={say('speed.processorSpeed')} onClose={close}>
      <div className="sheet-form">
        <div className="middle"><Gauge part={percent / s.mostPercent} /><h2>{say('hardware.mhz', { faster: faster(s, percent) })}</h2><p>{percent ? say('speed.fasterThanNormal', { percent }) : say('hardware.normalSpeed')}</p></div>
        <label className="slide"><span>{say('textSize.normal')}</span><input type="range" min={0} max={s.mostPercent} step={1} value={percent} aria-label={say('speed.speed')} aria-valuetext={`${faster(s, percent)} MHz`} style={{ ['--part' as string]: `${(percent / s.mostPercent) * 100}%` }} onChange={(e) => setPercent(Number(e.target.value))} /><span>+{s.mostPercent}%</span></label>
        <ul className="promises">
          <Care icon="heat" title={say('speed.getsWarmer')}>{sentences(s.heat !== null && say('speed.nowHeat', { heat: Math.round(s.heat) }), say('speed.giveHeatsink'))}</Care>
          <Care icon="power" title={say('speed.needsGoodPowerSupply')}>{say('speed.ifPowerWeakPrograms')}</Care>
          <Care icon="refresh" title={say('speed.firstTrial')}>{say('hardware.deviceRestartsWithNew', { TEST_SECONDS })}</Care>
        </ul>
        {s.obstacle && percent > 0 && !same && <p className="problem">{s.obstacle}</p>}
        <div className="answers tall">
          {percent === 0 ? <button className="strong" disabled={same} onClick={() => void sureOfSpeed(s.normal).then((yes) => { if (yes) void backToNormal() })}>{say('speed.restartNormalSpeed')}</button> : <button className="strong" disabled={same || s.obstacle !== null} onClick={() => void sureOfSpeed(faster(s, percent)).then((yes) => { if (yes) void trySpeed(percent) })}>{say('speed.restartTry')}</button>}
          <button className="soft" onClick={close}>{say('actions.cancel')}</button>
        </div>
      </div>
    </Sheet>
  )
}
const Care = ({ icon, title, children }: { icon: IconName; title: string; children: ReactNode }) => <li><Icon name={icon} size={20} /><p><b>{title}</b><small>{children}</small></p></li>
