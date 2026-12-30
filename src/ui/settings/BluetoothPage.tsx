import { useEffect, useState } from 'react'
import { bars, isNamed, KINDS, nearness, type Adapter, type Bluetooth, type BtDevice, type Kind, type Lack } from '../../probe/bluetooth'
import { askToForget, askToTurnOff, change, hide, loadBluetooth, show, startPairing, startSearch, stopSearch, useBluetooth } from '../../bluetooth'
import { showMenu } from '../../store'
import { Bars, Icon, type IconName } from '../icons'
import { useSeen } from '../Monitor'
import { Copy, Page, State, Switch } from './parts'

export const SIGNS: Record<Kind, IconName> = {
  headphones: 'headphones', speaker: 'speaker', keyboard: 'keyboard', mouse: 'mouse', gamepad: 'gamepad', phone: 'phone', computer: 'mac',
  tablet: 'tablet', camera: 'camera', printer: 'printer', tv: 'mac', watch: 'watch', other: 'bluetooth',
}

const LACKS: Record<Lack, { title: string; text: string }> = {
  program: { title: 'No Bluetooth program', text: 'The device lacks BlueZ, which runs Bluetooth on Linux. Install it in the Terminal: sudo apt install bluez' },
  disabled: { title: 'Turned off at the start', text: 'The line "dtoverlay=disable-bt" in /boot/firmware/config.txt keeps Bluetooth off. Delete it and restart the device.' },
  stopped: { title: 'Bluetooth does not run', text: 'The device has a Bluetooth radio, but the program for it is stopped.' },
  silent: { title: 'No answer', text: 'The device has a Bluetooth radio, but the program for it did not say how it is. The app asks again every 10 seconds. If this stays, restart the device.' },
  radio: { title: 'No Bluetooth radio', text: 'The device found none. The Raspberry Pi 1, 2 and the first Zero without the W have no Bluetooth, but a USB stick adds it.' },
}

/** The Bluetooth of the device: its radio, what it is paired with, and what is near it. */
export function BluetoothPage() {
  const { bluetooth: b, searching, problem, busy } = useBluetooth()
  const seen = useSeen('settings')
  useEffect(() => {
    if (!seen) return
    void loadBluetooth()
    // Headphones come and go by themselves. During a search the news comes anyway.
    const timer = setInterval(() => { if (!useBluetooth.getState().searching) void loadBluetooth() }, 10_000)
    return () => { clearInterval(timer); stopSearch() }
  }, [seen])
  const on = b?.adapter?.on ?? false
  const turning = busy[''] === 'rename' ? undefined : busy['']
  const mine = b?.devices.filter((d) => d.paired) ?? []
  const used = mine.filter((d) => d.connected)
  return (
    <Page icon="bluetooth" tint="indigo" title="Bluetooth"
      about={!b ? 'Reading…' : !b.adapter ? 'Not available' : !on ? 'Off' : used.length ? `Connected to ${used.length === 1 ? used[0]!.name : `${used.length} devices`}` : 'On, nothing connected'}
      actions={b?.adapter && <Switch on={turning ? turning === 'on' : on} label="Bluetooth" disabled={!!busy[''] || b.hardBlocked} onChange={(to) => (to ? void change('on', null) : askToTurnOff())} />}>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {!b && !problem && <div className="reading"><span className="spinner" /> Asking the device about its Bluetooth…</div>}
      {b && <Hero b={b} used={used} />}
      {on && b && (
        <>
          <Visible adapter={b.adapter!} />
          <h3 className="over">My devices</h3>
          {mine.length > 0
            ? <div className="bt-cards">{mine.map((d) => <Card key={d.address} device={d} />)}</div>
            : <p className="bt-none">Nothing is paired yet. Search for a keyboard, headphones or a phone below.</p>}
          <Nearby devices={b.devices.filter((d) => !d.paired)} searching={searching} />
        </>
      )}
    </Page>
  )
}

/** Lets a phone or a computer find the device and begin. */
function Visible({ adapter: a }: { adapter: Adapter }) {
  const visible = useBluetooth((s) => s.visible)
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (typeof visible !== 'number') return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [visible])
  const left = typeof visible === 'number' ? Math.max(0, Math.round((visible - now) / 1000)) : 0
  return (
    <section className={typeof visible === 'number' ? 'bt-visible on' : 'bt-visible'}>
      <span className="bt-eye"><Icon name="phone" size={19} /></span>
      <div>
        <b>{typeof visible === 'number' ? `Visible as ${a.name}` : 'Let a phone find it'}</b>
        <small role="status">{visible === 'starting' ? 'One moment…'
          : visible ? `Open Bluetooth on the phone and choose ${a.name}. ${left ? `Hides again in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}.` : 'Hides again now.'}`
            : a.visible ? 'Others can see it right now, but only this switch lets them pair.' : 'Phones and computers can’t see the device until you turn this on.'}</small>
      </div>
      <Switch on={!!visible} label="Let others find the device" onChange={(to) => (to ? void show() : hide())} />
    </section>
  )
}

/** The name of the radio, with a pen to change it. */
function RadioName({ adapter: a }: { adapter: Adapter }) {
  const [name, setName] = useState<string | null>(null)
  const busy = useBluetooth((s) => s.busy[''] === 'rename')
  if (name === null) return <p className="bt-name">Its name for others is <b>{a.name}</b><button className="copy" title="Change the name" aria-label="Change the name others see" onClick={() => setName(a.name)}><Icon name="edit" size={13} /></button></p>
  const fresh = name.trim()
  const same = (fresh || a.ownName) === a.name
  return (
    <form className="bt-name" onSubmit={(e) => { e.preventDefault(); if (same) setName(null); else void change('rename', null, fresh === a.ownName ? '' : fresh).then(() => setName(null)) }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setName(null) } }}>
      <input aria-label="Name others see" value={name} placeholder={a.ownName} maxLength={60} autoFocus autoComplete="off" spellCheck={false} disabled={busy} onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} />
      <button className="pill" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
      <button className="pill" type="button" disabled={busy} onClick={() => setName(null)}>Cancel</button>
    </form>
  )
}

function Hero({ b, used }: { b: Bluetooth; used: BtDevice[] }) {
  const { searching, busy } = useBluetooth()
  const a = b.adapter
  const lack = b.lack && LACKS[b.lack]
  const found = b.devices.filter((d) => !d.paired)
  const turning = busy[''] === 'rename' ? undefined : busy['']
  return (
    <section className={a?.on ? 'signal-card bt-hero' : 'signal-card bt-hero none'}>
      <Radar devices={a?.on ? [...used, ...found] : []} on={a?.on ?? false} busy={searching || !!turning} />
      <div>
        <small>Bluetooth{a && <> <span className="card-name">{a.card}</span></>}</small>
        <h3>{lack ? lack.title : turning === 'off' ? 'Turning off…' : turning ? 'Turning on…' : !a!.on ? 'Turned off' : searching ? 'Searching…' : used.length ? `${used.length} connected` : 'Ready'}</h3>
        {lack ? <p>{lack.text}</p>
          : b.hardBlocked ? <p>A switch on the device itself keeps the radio off.</p>
            : !a!.on ? <p>Keyboards, headphones and phones can't connect.</p>
              : searching ? <p>{found.length ? `Heard ${found.length} so far. The device sees those that are ready to pair.` : 'Put the other device in pairing mode now.'}</p>
                : <RadioName key={a!.name} adapter={a!} />}
        {b.lack === 'stopped' && <button className="pill" disabled={!!turning} onClick={() => void change('start', null)}>Start it</button>}
        {a && !a.on && !b.hardBlocked && <button className="pill" disabled={!!turning} onClick={() => void change('on', null)}>Turn Bluetooth on</button>}
        {a?.on && <p className="chips"><span>{a.address}<Copy text={a.address} /></span>{a.version && <span>Version {a.version}</span>}{b.sound && <span>Plays sound</span>}</p>}
      </div>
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
        const far = d.connected ? 0.56 : 0.6 + Math.min(1, Math.max(0, (-45 - (d.signal ?? -70)) / 50)) * 0.38
        return <span key={d.address} className={d.connected ? 'dot on' : 'dot'} title={d.name} style={{ left: `${50 + Math.cos(turn) * far * 50}%`, top: `${50 + Math.sin(turn) * far * 50}%` }}>{(d.connected || isNamed(d)) && <Icon name={SIGNS[d.kind]} size={11} />}</span>
      })}
      <b className={on ? 'on' : ''}><Icon name="bluetooth" size={25} /></b>
    </div>
  )
}

/** The sign of a device, with its battery as a ring around it. */
export function Disc({ device: d, size }: { device: BtDevice; size: number }) {
  return (
    <span className={d.connected ? 'bt-disc on' : 'bt-disc'} style={{ width: size, height: size }}>
      {d.battery !== null && (
        <svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="46" /><circle className={d.battery <= 20 ? 'low' : ''} cx="50" cy="50" r="46" pathLength="100" strokeDasharray={`${d.battery} 100`} /></svg>
      )}
      <Icon name={SIGNS[d.kind]} size={size * 0.46} />
    </span>
  )
}

function Card({ device: d }: { device: BtDevice }) {
  const doing = useBluetooth((s) => s.busy[d.address])
  const open = () => useBluetooth.setState({ details: d.address })
  return (
    <section className={d.connected ? 'bt-card on' : 'bt-card'} aria-label={d.name}>
      <button className="round" aria-label={`More for ${d.name}`} onClick={(e) => showMenu(e, [
        { label: 'Details…', run: open },
        { label: d.trusted ? "Don't let it connect by itself" : 'Let it connect by itself', disabled: !!doing, run: () => void change(d.trusted ? 'distrust' : 'trust', d) },
        null,
        { label: 'Forget…', disabled: !!doing, run: () => askToForget(d) },
      ])}><Icon name="dots" size={15} /></button>
      <button className="bt-face" title="Show all about it" onClick={open}>
        <Disc device={d} size={62} />
        <b>{d.name}</b>
        <small>{[KINDS[d.kind], d.battery !== null && `${d.battery}%`].filter(Boolean).join(', ')}</small>
      </button>
      <footer>
        <State good={d.connected}>{doing === 'connect' ? 'Connecting…' : doing === 'disconnect' ? 'Disconnecting…' : d.connected ? 'Connected' : 'Not connected'}</State>
        <button className="pill" disabled={!!doing} onClick={() => void change(d.connected ? 'disconnect' : 'connect', d)}>{doing && <span className="spinner" />}{d.connected ? 'Disconnect' : 'Connect'}</button>
      </footer>
    </section>
  )
}

function Nearby({ devices, searching }: { devices: BtDevice[]; searching: boolean }) {
  const searched = useBluetooth((s) => s.searched)
  const [all, setAll] = useState(false)
  const named = devices.filter(isNamed)
  const others = devices.length - named.length
  return (
    <>
      <h3 className="over">Nearby <small>Put the other device in pairing mode first</small>
        <button className="pill" onClick={() => (searching ? stopSearch() : void startSearch())}>{searching ? <><span className="spinner" /> Stop</> : searched ? 'Search again' : 'Search'}</button></h3>
      <ul className="group nets bt-near">
        {(all ? devices : named).map((d) => (
          <li key={d.address}>
            <span className="disc"><Icon name={SIGNS[d.kind]} size={17} /></span>
            <span className="net-text"><b>{d.name}</b><small>{[d.kind !== 'other' && KINDS[d.kind], d.signal !== null && nearness(d.signal)].filter(Boolean).join(', ') || 'does not say what it is'}</small></span>
            {d.signal !== null && <Bars lit={bars(d.signal)} title={`${d.signal} dBm`} />}
            <button className="pill" onClick={() => void startPairing(d)}>Pair…</button>
          </li>
        ))}
        {named.length === 0 && !all && <li><span className="net-text"><small>{searching ? 'Listening…' : searched ? 'Nothing with a name answered. Is the other device in pairing mode?' : 'Search to see what is around the device.'}</small></span></li>}
        {others > 0 && <li className="bt-more"><button className="link" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Hide those without a name' : `Show ${others} without a name`}</button></li>}
      </ul>
    </>
  )
}
