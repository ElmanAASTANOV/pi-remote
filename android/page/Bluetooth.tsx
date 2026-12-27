/** The Bluetooth of the device: its radio, what it is paired with, and what is near it. */
import { useEffect, useState } from 'react'
import { answerPairing, askToForget, cancelPairing, change, hide, loadBluetooth, show, startPairing, startSearch, stopSearch, useBluetooth, type Pairing } from '../../src/bluetooth'
import { bars, isNamed, KINDS, nearness, type Bluetooth, type BtDevice, type Kind, type Lack } from '../../src/probe/bluetooth'
import { useApp } from '../../src/store'
import { BoardView } from '../../src/ui/BoardView'
import { Bars, Icon, type IconName } from '../../src/ui/icons'
import { askToTurnBluetoothOff } from './careful'
import { Bar, buzz, Facts, Field, FormSheet, Group, Row, Scroll, Sheet, showActions, Spinner, SwitchRow, TextButton, useEvery } from './parts'

const SIGNS: Record<Kind, IconName> = {
  headphones: 'headphones', speaker: 'speaker', keyboard: 'keyboard', mouse: 'mouse', gamepad: 'gamepad', phone: 'phone', computer: 'mac',
  tablet: 'tablet', camera: 'camera', printer: 'printer', tv: 'mac', watch: 'watch', other: 'bluetooth',
}
const LACKS: Record<Lack, [string, string]> = {
  program: ['No Bluetooth program', 'The device lacks BlueZ, which runs Bluetooth on Linux. Install it in the Terminal: sudo apt install bluez'],
  disabled: ['Turned off at the start', 'The line "dtoverlay=disable-bt" in /boot/firmware/config.txt keeps Bluetooth off. Delete it and restart the device.'],
  stopped: ['Bluetooth does not run', 'The device has a Bluetooth radio, but the program for it is stopped.'],
  silent: ['No answer', 'The device has a Bluetooth radio, but the program for it did not say how it is. The app asks again every 10 seconds. If this stays, restart the device.'],
  radio: ['No Bluetooth radio', 'The device found none. The Raspberry Pi 1, 2 and the first Zero without the W have no Bluetooth, but a USB stick adds it.'],
}

export function BluetoothPage() {
  const { bluetooth: b, searching, searched, problem, busy } = useBluetooth()
  // Headphones come and go by themselves. During a search the news comes anyway.
  useEvery(() => { if (!useBluetooth.getState().searching) return loadBluetooth() }, 10)
  useEffect(() => stopSearch, [])
  const [all, setAll] = useState(false)
  const [naming, setNaming] = useState(false)
  const a = b?.adapter
  const on = a?.on ?? false
  const turning = busy[''] === 'rename' ? undefined : busy['']
  const mine = b?.devices.filter((d) => d.paired) ?? []
  const found = b?.devices.filter((d) => !d.paired) ?? []
  const named = found.filter(isNamed)
  return (
    <>
      <Bar title="Bluetooth" />
      <Scroll onRefresh={loadBluetooth}>
        {problem && <p className="problem" role="alert">{problem}</p>}
        {!b ? !problem && <Spinner text="Asking the device about its Bluetooth…" /> : <Hero b={b} mine={mine} found={found} />}
        {a && <div className="card list">
          <SwitchRow title="Bluetooth" note={turning === 'off' ? 'Turning off…' : turning ? 'Turning on…' : on ? 'On' : b.hardBlocked ? 'A switch on the device keeps it off' : 'Off'} on={turning ? turning === 'on' : on} disabled={b.hardBlocked} busy={!!turning} onChange={(to) => (to ? void change('on', null) : askToTurnBluetoothOff())} />
          {on && <Visible name={a.name} />}
          {on && <Row title="Its name for others" note={a.name} end={<span className="next"><Icon name="edit" size={18} /></span>} onClick={() => setNaming(true)} />}
        </div>}
        {on && (
          <>
            <Group title="Paired with it">
              <div className="card list">
                {mine.map((d) => <Mine key={d.address} device={d} />)}
                {!mine.length && <Row title="Nothing yet" note="Search for a keyboard, headphones or a phone." />}
              </div>
            </Group>
            <Group title="Nearby" note={searching ? 'Put the other device in pairing mode now' : undefined} action={<TextButton onClick={() => (searching ? stopSearch() : void startSearch())}>{searching ? 'Stop' : searched ? 'Search again' : 'Search'}</TextButton>}>
              <div className="card list">
                {(all ? found : named).map((d) => (
                  <Row key={d.address} lead={<span className="row-sign"><Icon name={SIGNS[d.kind]} size={21} /></span>} title={d.name} note={[d.kind !== 'other' && KINDS[d.kind], d.signal !== null && nearness(d.signal)].filter(Boolean).join(', ') || 'Does not say what it is'}
                    end={<>{d.signal !== null && <Bars lit={bars(d.signal)} title={`${d.signal} dBm`} />}<span className="tag">Pair</span></>} onClick={() => void startPairing(d)} />
                ))}
                {!named.length && !all && <Row title={searching ? 'Listening…' : searched ? 'Nothing with a name answered' : 'Search to see what is around'} note={searched && !searching ? 'Is the other device in pairing mode?' : undefined} end={searching && <i className="spinner" />} />}
                {found.length > named.length && <button className="row" onClick={() => setAll(!all)}><span className="row-text"><b className="go">{all ? 'Hide those without a name' : `Show ${found.length - named.length} without a name`}</b></span></button>}
              </div>
            </Group>
            <Group title="Radio"><Facts facts={[['Address', a!.address, true], ['Card', a!.card], ['Version', a!.version], ['Plays sound', b!.sound && 'Yes']]} /></Group>
          </>
        )}
      </Scroll>
      {naming && a && <Name start={a.name} own={a.ownName} onClose={() => setNaming(false)} save={(name) => change('rename', null, name)} />}
    </>
  )
}

function Name({ start, own, onClose, save }: { start: string; own: string | null; onClose: () => void; save: (name: string) => Promise<void> }) {
  const [name, setName] = useState(start)
  const fresh = name.trim()
  return (
    <FormSheet title="Name for others" text={own ? `Leave it empty to use its own name, ${own}.` : undefined} button="Save" onClose={onClose} run={() => ((fresh || own) === start ? null : save(fresh === own ? '' : fresh))}>
      <Field label="Name" value={name} onChange={(v) => setName(v.slice(0, 60))} focus />
    </FormSheet>
  )
}

function Hero({ b, mine, found }: { b: Bluetooth; mine: BtDevice[]; found: BtDevice[] }) {
  const { searching, busy } = useBluetooth()
  const a = b.adapter
  const used = mine.filter((d) => d.connected)
  const lack = b.lack && LACKS[b.lack]
  return (
    <section className={a?.on ? 'hero blue' : 'hero none'}>
      <Radar devices={a?.on ? [...used, ...found] : []} on={a?.on ?? false} busy={searching || !!busy['']} />
      <h2>{lack ? lack[0] : !a!.on ? 'Bluetooth is off' : searching ? 'Searching…' : used.length === 1 ? `${used[0]!.name} is connected` : used.length ? `${used.length} connected` : 'Ready'}</h2>
      <p>{lack ? lack[1] : b.hardBlocked ? 'A switch on the device itself keeps the radio off.' : !a!.on ? "Keyboards, headphones and phones can't connect." : searching ? (found.length ? `Heard ${found.length} so far.` : 'Put the other device in pairing mode now.') : used.length ? '' : 'Nothing is connected.'}</p>
      {b.lack === 'stopped' && <button className="strong" disabled={!!busy['']} onClick={() => void change('start', null)}>Start it</button>}
    </section>
  )
}

/** The device in the middle and what it hears around it: the stronger the signal, the nearer. */
function Radar({ devices, on, busy }: { devices: BtDevice[]; on: boolean; busy: boolean }) {
  return (
    <div className={busy ? 'radar busy' : 'radar'} aria-hidden="true">
      <i /><i /><i />
      {devices.slice(0, 14).map((d) => {
        // Always the same direction for the same device. The address is as good as random.
        const turn = ([...d.address].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 3600, 7) / 3600) * 2 * Math.PI
        const far = d.connected ? 0.52 : 0.6 + Math.min(1, Math.max(0, (-45 - (d.signal ?? -70)) / 50)) * 0.38
        return <span key={d.address} className={d.connected ? 'blip on' : isNamed(d) ? 'blip' : 'blip tiny'} style={{ left: `${50 + Math.cos(turn) * far * 50}%`, top: `${50 + Math.sin(turn) * far * 50}%` }}>{(d.connected || isNamed(d)) && <Icon name={SIGNS[d.kind]} size={17} />}</span>
      })}
      <b className={on ? 'on' : ''}><Icon name="bluetooth" size={32} /></b>
    </div>
  )
}

/** Lets a phone or a computer find the device and begin. */
function Visible({ name }: { name: string }) {
  const visible = useBluetooth((s) => s.visible)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (typeof visible !== 'number') return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [visible])
  const left = typeof visible === 'number' ? Math.max(0, Math.round((visible - now) / 1000)) : 0
  return <SwitchRow title="Let others find it" note={visible === 'starting' ? 'One moment…' : visible ? `Choose ${name} on the other phone. Hides in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'So that a phone or computer can pair'} on={!!visible} onChange={(to) => (to ? void show() : hide())} />
}

/** The sign of a device, with its battery as a ring around it. */
const Disc = ({ device: d, size = 46 }: { device: BtDevice; size?: number }) => (
  <span className={d.connected ? 'disc on' : 'disc'} style={{ width: size, height: size }}>
    {d.battery !== null && <svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="46" /><circle className={d.battery <= 20 ? 'run low' : 'run'} cx="50" cy="50" r="46" pathLength="100" strokeDasharray={`${d.battery} 100`} /></svg>}
    <Icon name={SIGNS[d.kind]} size={size * 0.46} />
  </span>
)

function Mine({ device: d }: { device: BtDevice }) {
  const doing = useBluetooth((s) => s.busy[d.address])
  const more = () => showActions({ title: d.name, note: KINDS[d.kind], lead: <Disc device={d} />, items: [
    { label: d.connected ? 'Disconnect' : 'Connect', icon: d.connected ? 'leave' : 'enter', disabled: !!doing, run: () => void change(d.connected ? 'disconnect' : 'connect', d) },
    { label: 'All about it', icon: 'list', run: () => useBluetooth.setState({ details: d.address }) },
    null,
    { label: 'Forget', icon: 'trash', bad: true, disabled: !!doing, run: () => askToForget(d) },
  ] })
  return (
    <Row lead={<Disc device={d} />} title={d.name} note={[doing === 'connect' ? 'Connecting…' : doing === 'disconnect' ? 'Disconnecting…' : d.connected ? 'Connected' : 'Not connected', d.battery !== null && `battery ${d.battery}%`].filter(Boolean).join(', ')}
      end={doing ? <i className="spinner" /> : <span className="next"><Icon name="dots" size={20} /></span>} onClick={more} />
  )
}

export function BluetoothSheets() {
  const pairing = useBluetooth((s) => s.pairing)
  const device = useBluetooth((s) => s.bluetooth?.devices.find((d) => d.address === s.details))
  return pairing ? <Pair pairing={pairing} /> : device ? <Details key={device.address} device={device} /> : null
}

function Details({ device: d }: { device: BtDevice }) {
  const doing = useBluetooth((s) => s.busy[d.address])
  const [naming, setNaming] = useState(false)
  const close = () => useBluetooth.setState({ details: null })
  if (naming) return <Name start={d.name} own={d.ownName} onClose={() => setNaming(false)} save={(name) => change('rename', d, name)} />
  return (
    <Sheet label={d.name} onClose={close}>
      <header className="sheet-head"><Disc device={d} size={56} /><div><h2>{d.name}</h2><small>{KINDS[d.kind]}, {d.connected ? 'connected' : 'not connected'}</small></div><TextButton onClick={() => setNaming(true)}>Rename</TextButton></header>
      <div className="sheet-form">
        <div className="card list"><SwitchRow title="Connects by itself" on={doing === 'trust' || doing === 'distrust' ? doing === 'trust' : d.trusted} disabled={!!doing} onChange={(on) => void change(on ? 'trust' : 'distrust', d)} /></div>
        <Facts facts={[['Battery', d.battery !== null && `${d.battery}%`], ['Its own name', d.ownName !== d.name && d.ownName], ['Can do', d.offers.join(', ')], ['Signal', d.signal !== null && nearness(d.signal)], ['Radio', d.lowEnergy ? 'Low energy' : 'Classic'], ['Address', d.address, true]]} />
        <div className="answers"><button className="harm" disabled={!!doing} onClick={() => { close(); askToForget(d) }}>Forget</button><button className="strong" disabled={!!doing} onClick={() => void change(d.connected ? 'disconnect' : 'connect', d)}>{doing && <i className="spinner" />}{d.connected ? 'Disconnect' : 'Connect'}</button></div>
      </div>
    </Sheet>
  )
}

function Pair({ pairing: { device: d, step, problem, guest } }: { pairing: Pairing }) {
  const model = useApp((s) => s.info!.model)
  const [pin, setPin] = useState('')
  const done = step.step === 'done'
  const waits = !problem && ['looking', 'pairing', 'connecting'].includes(step.step)
  useEffect(() => { if (done) buzz(30) }, [done])
  const title = problem ? 'Not paired' : done ? `${d.name} is ${step.connected ? 'connected' : 'paired'}` : step.step === 'type' ? `Type this code on ${d.name}` : step.step === 'same' ? `Does ${d.name} show the same code?` : step.step === 'pin' ? `Enter the code of ${d.name}` : step.step === 'allow' ? `Pair with ${d.name}?` : `Pairing with ${d.name}…`
  const text = problem ?? (step.step === 'looking' ? 'Looking for it. Keep it in pairing mode and close to the device.' : step.step === 'pairing' ? 'The two agree on a key. This can take some seconds.' : step.step === 'connecting' ? 'Paired. Now they connect…'
    : step.step === 'type' ? (d.kind === 'keyboard' || d.kind === 'other' ? 'Then press Enter there.' : 'Then confirm there.') : step.step === 'same' ? `${guest ? 'It wants to pair with the device. ' : ''}If the codes differ, somebody else may be in between.` : step.step === 'pin' ? 'It stands on the device or in its manual. Often it is 0000 or 1234.'
      : step.step === 'allow' ? (guest ? 'It wants to pair, without a code. Agree only if it is yours.' : 'It asks for no code.') : done ? (step.why ? `It could not connect. ${step.why}` : step.connected ? 'From now on it connects by itself.' : guest ? 'The two know each other from now on.' : 'Connect to it whenever you like.') : '')
  return (
    <Sheet label={title} role="alertdialog" solid onClose={cancelPairing}>
      <form className="sheet-form middle" onSubmit={(e) => { e.preventDefault(); if (pin.trim()) answerPairing(pin.trim()) }}>
        <div className={`pair ${problem ? 'bad' : done ? 'done' : waits ? 'waits' : ''}`} aria-hidden="true">
          <span className="pair-board"><BoardView model={model} /></span><span className="pair-link">{problem ? <Icon name="close" size={22} /> : done ? <Icon name="check" size={24} /> : <><i /><i /><i /><i /></>}</span><Disc device={{ ...d, connected: done, battery: null }} size={78} />
        </div>
        <h2>{title}</h2>
        {(step.step === 'type' || step.step === 'same') && !problem && <div className="code" role="img" aria-label={`The code is ${[...step.code].join(' ')}`}>{[...step.code].map((c, i) => <span key={i} className={step.step === 'type' && i < step.typed ? 'typed' : ''}>{c}</span>)}</div>}
        {step.step === 'pin' && !problem && <Field label="Code" value={pin} onChange={(v) => setPin(v.slice(0, step.onlyDigits ? 6 : 16))} kind={step.onlyDigits ? 'numeric' : 'text'} focus />}
        <p role="status">{text}</p>
        <div className="answers">
          {done ? <button type="button" className="strong" onClick={cancelPairing}>Done</button>
            : problem ? <><button type="button" className="soft" onClick={cancelPairing}>Close</button><button type="button" className="strong" onClick={() => void startPairing(d)}>Try again</button></>
              : step.step === 'same' || step.step === 'allow' ? <><button type="button" className="soft" onClick={() => { answerPairing('no'); cancelPairing() }}>No</button><button type="button" className="strong" onClick={() => answerPairing('yes')}>{step.step === 'same' ? 'Yes, the same' : 'Pair'}</button></>
                : <><button type="button" className="soft" onClick={cancelPairing}>Cancel</button>{step.step === 'pin' && <button className="strong" disabled={!pin.trim()}>Pair</button>}</>}
        </div>
      </form>
    </Sheet>
  )
}
