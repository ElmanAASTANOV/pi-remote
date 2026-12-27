import { useEffect, useState, type CSSProperties } from 'react'
import { allowSwitching, followPins, loadHardware, setPin, setWay, useHardware, WAYS } from '../../hardware'
import { askToRestart } from '../../power'
import { HEADER, isFree, meaningOf, pinCount, WAY_PINS, type Hardware, type PinState, type WayName } from '../../probe/hardware'
import { useApp } from '../../store'
import { Icon, type IconName } from '../icons'
import { Choice, usePageVisible } from '../Monitor'
import { Page, Switch, Tile, type Tint } from './parts'

const SIGNS: Record<WayName, [IconName, Tint]> = {
  i2c: ['mesh', 'blue'], spi: ['gauge', 'indigo'], onewire: ['heat', 'orange'], serial: ['cable', 'berry'], console: ['keyboard', 'slate'], camera: ['camera', 'teal'],
}

export function HardwarePage() {
  const { hardware: h, problem, busy } = useHardware()
  const [near, setNear] = useState<WayName | null>(null)
  useEffect(() => void loadHardware(), [])
  const ways = (Object.keys(WAYS) as WayName[]).filter((w) => h?.ways[w])
  const waits = ways.filter((w) => h!.ways[w]!.set !== h!.ways[w]!.live)
  return (
    <Page icon="cpu" tint="lime" title="Hardware" about="The pins of the board, and what may use them">
      {problem && <p className="problem" role="alert">{problem}</p>}
      {!h && !problem && <div className="reading"><span className="spinner" /> Looking at the board…</div>}
      {h && !h.hasPins && !ways.length && <p className="sh-none"><Icon name="cpu" size={26} /><span>This page needs a Raspberry Pi with Raspberry Pi OS. On this device it finds neither pinctrl nor config.txt.</span></p>}
      {h?.hasPins && <Pins near={near} />}
      {waits.length > 0 && (
        <p className="hw-wait"><Icon name="refresh" size={17} /><span><b>{waits.map((w) => WAYS[w].name).join(', ')}</b> {waits.length === 1 ? 'changes' : 'change'} with the next restart.</span><button className="pill go" onClick={askToRestart}>Restart…</button></p>
      )}
      {ways.length > 0 && (
        <>
          <h3 className="over">Interfaces <small>{h!.canSet ? 'Ready-made jobs for some of the pins' : 'To change them, the Pi needs raspi-config'}</small></h3>
          <ul className="sh-ways">{ways.map((w) => <Way key={w} name={w} h={h!} busy={busy} onNear={setNear} />)}</ul>
        </>
      )}
    </Page>
  )
}

function Way({ name, h, busy, onNear }: { name: WayName; h: Hardware; busy: WayName | null; onNear: (name: WayName | null) => void }) {
  const { set, live } = h.ways[name]!
  const { name: title, about } = WAYS[name]
  const [icon, tint] = SIGNS[name]
  return (
    <li onPointerEnter={() => onNear(name)} onPointerLeave={() => onNear(null)}>
      <div>
        <Tile icon={icon} tint={tint} size={34} />
        <span><b>{title}</b><small>{about}{name === 'onewire' && live && h.oneWire.length > 0 && `. ${h.oneWire.length} found`}</small></span>
        {set !== live && <span className="hw-later">after a restart</span>}
        {busy === name && <span className="spinner" />}
        <Switch on={set} label={title} disabled={!h.canSet || busy !== null || (name === 'console' && !set && !h.ways.serial?.set)} onChange={(to) => void setWay(name, to)} />
      </div>
    </li>
  )
}

/** The header as it sits on the board: odd numbers below, even ones above, pin 1 on the left. */
function Pins({ near }: { near: WayName | null }) {
  const { pins, pinProblem, mayswitch } = useHardware()
  const [chosen, setChosen] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const visible = usePageVisible()
  const open = useApp((s) => s.windows.some((w) => w.app === 'settings' && !w.minimized))
  const seen = visible && open
  useEffect(() => (seen ? followPins() : undefined), [seen])
  const model = useApp((s) => s.info!.model)
  const count = pinCount(model)
  const shown = over ?? chosen
  const lit = near ? WAY_PINS[near] : []
  const free = pins ? [...pins.values()].filter(isFree) : []

  const pin = (place: number) => {
    const at = HEADER[place - 1]!
    const p = typeof at === 'number' ? pins?.get(at) : undefined
    const m = meaningOf(at, p)
    const high = p?.high === true || at === '3V3' || at === '5V'
    const state = p ? `${p.way === 'out' ? 'output, ' : p.way === 'in' ? 'input, ' : ''}${p.high ? 'high' : 'low'}` : ''
    return (
      <button key={place} type="button" className={`hw-pin ${m.tone}${high ? ' high' : ''}${p?.way === 'out' && isFree(p) ? ' out' : ''}${chosen === place ? ' chosen' : ''}${typeof at === 'number' && lit.includes(at) ? ' near' : near ? ' faint' : ''}`}
        style={{ ['--n' as string]: Math.floor((place - 1) / 2) } as CSSProperties} aria-pressed={chosen === place} aria-label={`Pin ${place}, ${m.name}${state && `, ${state}`}`}
        onPointerEnter={() => setOver(place)} onPointerLeave={() => setOver(null)} onClick={() => setChosen(chosen === place ? null : place)}>
        <span>{m.sign}</span><i><b key={String(high)} /></i>
      </button>
    )
  }
  const places = Array.from({ length: count }, (_, i) => i + 1)
  return (
    <section className="hw-board">
      <header>
        <div><small>{pins ? 'Live from the board' : 'Reading the pins…'}</small><h3>{pins ? `${free.length} pins are free` : 'The pins'}</h3></div>
        <label className={mayswitch ? 'hw-allow on' : 'hw-allow'}><Icon name={mayswitch ? 'warning' : 'lock'} size={14} /> Allow switching <Switch on={mayswitch} label="Allow switching" disabled={!pins} onChange={(to) => void allowSwitching(to)} /></label>
      </header>
      {pinProblem && <p className="hw-problem" role="alert"><Icon name="warning" size={15} /> {pinProblem}</p>}
      <div className={pins ? 'hw-header' : 'hw-header dark'} style={{ ['--count' as string]: count / 2 } as CSSProperties}>
        <div className="hw-row above">{places.filter((n) => n % 2 === 0).map(pin)}</div>
        <div className="hw-row">{places.filter((n) => n % 2).map(pin)}</div>
      </div>
      <Detail place={shown} pins={pins} free={free} mayswitch={mayswitch} />
    </section>
  )
}

function Detail({ place, pins, free, mayswitch }: { place: number | null; pins: Map<number, PinState> | null; free: PinState[]; mayswitch: boolean }) {
  if (place === null) {
    const on = free.filter((p) => p.way === 'out' && p.high).length
    return (
      <div className="hw-detail">
        <ul className="hw-key"><li className="volt">5 V</li><li className="low-volt">3.3 V</li><li className="ground">Ground</li><li className="i2c">I²C</li><li className="spi">SPI</li><li className="serial">Serial</li><li className="onewire">1-Wire</li><li className="free">Free</li></ul>
        <small>{on > 0 ? `${on} ${on === 1 ? 'output is' : 'outputs are'} on. ` : ''}A pin that glows carries a voltage. Point at one to see what it does.</small>
      </div>
    )
  }
  const at = HEADER[place - 1]!
  const p = typeof at === 'number' ? pins?.get(at) : undefined
  const m = meaningOf(at, p)
  const can = p && isFree(p)
  return (
    <div className="hw-detail">
      <span className={`hw-big ${m.tone}${p?.high || typeof at === 'string' && at !== 'GND' ? ' high' : ''}`}>{m.sign}</span>
      <p><b>{m.name}</b><small>Pin {place}{p && p.way !== 'off' && `, ${p.way === 'out' ? 'output, ' : p.way === 'in' ? 'input, ' : ''}${p.high ? 'high' : 'low'}`}. {m.text}</small></p>
      {can && mayswitch && (
        <div className="hw-set">
          <Choice label={`GPIO ${p.gpio} is an`} value={p.way === 'out' ? 'out' : 'in'} options={[{ value: 'in', name: 'Input' }, { value: 'out', name: 'Output' }]}
            onChange={(way) => way !== p.way && void setPin(p.gpio, way === 'out' ? ['out', 'low'] : ['in', p.pull ?? 'none'])} />
          {p.way === 'out'
            ? <Switch on={p.high === true} label={`GPIO ${p.gpio}`} onChange={(to) => void setPin(p.gpio, ['out', to ? 'high' : 'low'])} />
            : <Choice label="When nothing is connected" value={p.pull ?? 'none'} options={[{ value: 'up', name: 'Pull up' }, { value: 'down', name: 'Down' }, { value: 'none', name: 'None' }]} onChange={(to) => void setPin(p.gpio, ['in', to])} />}
        </div>
      )}
      {can && !mayswitch && <small className="hw-locked"><Icon name="lock" size={13} /> Allow switching first</small>}
      {p && !can && <small className="hw-locked"><Icon name="lock" size={13} /> Has a job</small>}
    </div>
  )
}
