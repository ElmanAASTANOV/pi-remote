import { useEffect, useState } from 'react'
import { whole } from '../../format'
import { rich, say } from '../../language'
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
  program: { title: say('bluetooth.noBluetoothProgram'), text: say('bluetooth.deviceLacksBluezWhich') },
  disabled: { title: say('bluetooth.turnedOffStart'), text: say('bluetooth.lineDtoverlayDisableBt') },
  stopped: { title: say('bluetooth.bluetoothDoesNotRun'), text: say('bluetooth.deviceHasBluetoothRadio') },
  silent: { title: say('bluetooth.noAnswer'), text: say('bluetooth.deviceHasBluetoothRadioBut') },
  radio: { title: say('bluetooth.noBluetoothRadio'), text: say('bluetooth.deviceFoundNoneRaspberry') },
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
    <Page icon="bluetooth" tint="indigo" title={say('bluetooth.bluetooth')}
      about={!b ? say('bluetooth.reading') : !b.adapter ? say('bluetooth.notAvailable') : !on ? say('bluetooth.off') : used.length ? (used.length === 1 ? say('bluetooth.connectedTo', { name: used[0]!.name }) : say('bluetooth.connectedDevices', { n: used.length })) : say('bluetooth.nothingConnected')}
      actions={b?.adapter && <Switch on={turning ? turning === 'on' : on} label={say('bluetooth.bluetooth')} disabled={!!busy[''] || b.hardBlocked} onChange={(to) => (to ? void change('on', null) : askToTurnOff())} />}>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {!b && !problem && <div className="reading"><span className="spinner" /> {say('bluetooth.askingDeviceAboutBluetooth')}</div>}
      {b && <Hero b={b} used={used} />}
      {on && b && (
        <>
          <Visible adapter={b.adapter!} />
          <h3 className="over">{say('bluetooth.myDevices')}</h3>
          {mine.length > 0
            ? <div className="bt-cards">{mine.map((d) => <Card key={d.address} device={d} />)}</div>
            : <p className="bt-none">{say('bluetooth.nothingPairedYetSearch')}</p>}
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
        <b>{typeof visible === 'number' ? say('bluetooth.visibleAs', { name: a.name }) : say('bluetooth.letPhoneFind')}</b>
        <small role="status">{visible === 'starting' ? say('bluetooth.oneMoment')
          : visible ? left ? say('bluetooth.openOnPhoneLeft', { name: a.name, time: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` }) : say('bluetooth.openOnPhoneNow', { name: a.name })
            : a.visible ? say('bluetooth.othersCanSeeRight') : say('bluetooth.phonesComputersCantSee')}</small>
      </div>
      <Switch on={!!visible} label={say('bluetooth.letOthersFindDevice')} onChange={(to) => (to ? void show() : hide())} />
    </section>
  )
}

/** The name of the radio, with a pen to change it. */
function RadioName({ adapter: a }: { adapter: Adapter }) {
  const [name, setName] = useState<string | null>(null)
  const busy = useBluetooth((s) => s.busy[''] === 'rename')
  if (name === null) return <p className="bt-name">{rich('bluetooth.nameOthers', { name: a.name })}<button className="copy" title={say('bluetooth.changeName2')} aria-label={say('bluetooth.changeNameOthersSee')} onClick={() => setName(a.name)}><Icon name="edit" size={13} /></button></p>
  const fresh = name.trim()
  const same = (fresh || a.ownName) === a.name
  return (
    <form className="bt-name" onSubmit={(e) => { e.preventDefault(); if (same) setName(null); else void change('rename', null, fresh === a.ownName ? '' : fresh).then(() => setName(null)) }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setName(null) } }}>
      <input aria-label={say('bluetooth.nameOthersSee')} value={name} placeholder={a.ownName} maxLength={60} autoFocus autoComplete="off" spellCheck={false} disabled={busy} onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} />
      <button className="pill" disabled={busy}>{busy ? say('bluetooth.saving') : say('bluetooth.save')}</button>
      <button className="pill" type="button" disabled={busy} onClick={() => setName(null)}>{say('bluetooth.cancel')}</button>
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
        <h3>{lack ? lack.title : turning === 'off' ? say('bluetooth.turningOff') : turning ? say('bluetooth.turningOn') : !a!.on ? say('bluetooth.turnedOff') : searching ? say('bluetooth.searching') : used.length ? say('bluetooth.connected2', { n: used.length }) : say('bluetooth.ready')}</h3>
        {lack ? <p>{lack.text}</p>
          : b.hardBlocked ? <p>{say('bluetooth.switchDeviceItselfKeeps')}</p>
            : !a!.on ? <p>{say('bluetooth.keyboardsHeadphonesPhonesCant')}</p>
              : searching ? <p>{found.length ? say('bluetooth.heardSoFarDevice', { n: found.length }) : say('bluetooth.putOtherDevicePairing')}</p>
                : <RadioName key={a!.name} adapter={a!} />}
        {b.lack === 'stopped' && <button className="pill" disabled={!!turning} onClick={() => void change('start', null)}>{say('bluetooth.startIt')}</button>}
        {a && !a.on && !b.hardBlocked && <button className="pill" disabled={!!turning} onClick={() => void change('on', null)}>{say('bluetooth.turnBluetooth')}</button>}
        {a?.on && <p className="chips"><span>{a.address}<Copy text={a.address} /></span>{a.version && <span>{say('bluetooth.version2', { version: a.version })}</span>}{b.sound && <span>{say('bluetooth.playsSound')}</span>}</p>}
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
      <button className="round" aria-label={say('bluetooth.moreFor', { name: d.name })} onClick={(e) => showMenu(e, [
        { label: say('bluetooth.details'), run: open },
        { label: d.trusted ? say('bluetooth.dontLetConnectBy') : say('bluetooth.letConnectByItself2'), disabled: !!doing, run: () => void change(d.trusted ? 'distrust' : 'trust', d) },
        null,
        { label: say('bluetooth.forget3'), disabled: !!doing, run: () => askToForget(d) },
      ])}><Icon name="dots" size={15} /></button>
      <button className="bt-face" title={say('bluetooth.showAllAbout')} onClick={open}>
        <Disc device={d} size={62} />
        <b>{d.name}</b>
        <small>{[KINDS[d.kind], d.battery !== null && whole(d.battery)].filter(Boolean).join(', ')}</small>
      </button>
      <footer>
        <State good={d.connected}>{doing === 'connect' ? say('bluetooth.connecting') : doing === 'disconnect' ? say('bluetooth.disconnecting') : d.connected ? say('bluetooth.connected') : say('bluetooth.notConnected')}</State>
        <button className="pill" disabled={!!doing} onClick={() => void change(d.connected ? 'disconnect' : 'connect', d)}>{doing && <span className="spinner" />}{d.connected ? say('bluetooth.disconnect') : say('bluetooth.connect')}</button>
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
      <h3 className="over">{say('bluetooth.nearby')} <small>{say('bluetooth.putOtherDevicePairingMode')}</small>
        <button className="pill" onClick={() => (searching ? stopSearch() : void startSearch())}>{searching ? <><span className="spinner" /> {say('bluetooth.stop')}</> : searched ? say('bluetooth.searchAgain') : say('bluetooth.search')}</button></h3>
      <ul className="group nets bt-near">
        {(all ? devices : named).map((d) => (
          <li key={d.address}>
            <span className="disc"><Icon name={SIGNS[d.kind]} size={17} /></span>
            <span className="net-text"><b>{d.name}</b><small>{[d.kind !== 'other' && KINDS[d.kind], d.signal !== null && nearness(d.signal)].filter(Boolean).join(', ') || say('bluetooth.doesNotSayWhat')}</small></span>
            {d.signal !== null && <Bars lit={bars(d.signal)} title={`${d.signal} dBm`} />}
            <button className="pill" onClick={() => void startPairing(d)}>{say('bluetooth.pair2')}</button>
          </li>
        ))}
        {named.length === 0 && !all && <li><span className="net-text"><small>{searching ? say('bluetooth.listening') : searched ? say('bluetooth.nothingWithNameAnswered') : say('bluetooth.searchSeeWhatAround')}</small></span></li>}
        {others > 0 && <li className="bt-more"><button className="link" aria-expanded={all} onClick={() => setAll(!all)}>{all ? say('bluetooth.hideThoseWithoutName') : say('bluetooth.showWithoutName', { others })}</button></li>}
      </ul>
    </>
  )
}
