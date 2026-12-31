/** The Bluetooth of the device: its radio, what it is paired with, and what is near it. */
import { useEffect, useState } from 'react'
import { say, sentences } from '../../src/language'
import { answerPairing, askToForget, cancelPairing, change, hide, loadBluetooth, show, startPairing, startSearch, stopSearch, useBluetooth, type Pairing } from '../../src/bluetooth'
import { bars, isNamed, KINDS, nearness, type Bluetooth, type BtDevice, type Kind, type Lack } from '../../src/probe/bluetooth'
import { useApp } from '../../src/store'
import { BoardView } from './Board'
import { Bars, Icon, type IconName } from '../../src/ui/icons'
import { askToTurnBluetoothOff } from './careful'
import { Bar, buzz, Facts, Field, FormSheet, Group, Row, Scroll, Sheet, showActions, Spinner, SwitchRow, TextButton, useEvery } from './parts'

const SIGNS: Record<Kind, IconName> = {
  headphones: 'headphones', speaker: 'speaker', keyboard: 'keyboard', mouse: 'mouse', gamepad: 'gamepad', phone: 'phone', computer: 'mac',
  tablet: 'tablet', camera: 'camera', printer: 'printer', tv: 'mac', watch: 'watch', other: 'bluetooth',
}
const LACKS: Record<Lack, [string, string]> = {
  program: [say('bluetooth.noBluetoothProgram'), say('bluetooth.deviceLacksBluezWhich')],
  disabled: [say('bluetooth.turnedOffStart'), say('bluetooth.lineDtoverlayDisableBt')],
  stopped: [say('bluetooth.bluetoothDoesNotRun'), say('bluetooth.deviceHasBluetoothRadio')],
  silent: [say('bluetooth.noAnswer'), say('bluetooth.deviceHasBluetoothRadioBut')],
  radio: [say('bluetooth.noBluetoothRadio'), say('bluetooth.deviceFoundNoneRaspberry')],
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
      <Bar title={say('bluetooth.bluetooth')} />
      <Scroll onRefresh={loadBluetooth}>
        {problem && <p className="problem" role="alert">{problem}</p>}
        {!b ? !problem && <Spinner text={say('bluetooth.askingDeviceAboutBluetooth')} /> : <Hero b={b} mine={mine} found={found} />}
        {a && <div className="card list">
          <SwitchRow title={say('bluetooth.bluetooth')} note={turning === 'off' ? say('bluetooth.turningOff') : turning ? say('bluetooth.turningOn') : on ? say('wifiMenu.on') : b.hardBlocked ? say('bluetooth.switchDeviceKeepsOff') : say('bluetooth.off')} on={turning ? turning === 'on' : on} disabled={b.hardBlocked} busy={!!turning} onChange={(to) => (to ? void change('on', null) : askToTurnBluetoothOff())} />
          {on && <Visible name={a.name} />}
          {on && <Row title={say('bluetooth.nameOthers2')} note={a.name} end={<span className="next"><Icon name="edit" size={18} /></span>} onClick={() => setNaming(true)} />}
        </div>}
        {on && (
          <>
            <Group title={say('bluetooth.pairedWith')}>
              <div className="card list">
                {mine.map((d) => <Mine key={d.address} device={d} />)}
                {!mine.length && <Row title={say('localNames.nothingYet')} note={say('bluetooth.searchKeyboardHeadphonesOr')} />}
              </div>
            </Group>
            <Group title={say('bluetooth.nearby')} note={searching ? say('bluetooth.putOtherDevicePairingModeNow') : undefined} action={<TextButton onClick={() => (searching ? stopSearch() : void startSearch())}>{searching ? say('bluetooth.stop') : searched ? say('bluetooth.searchAgain') : say('bluetooth.search')}</TextButton>}>
              <div className="card list">
                {(all ? found : named).map((d) => (
                  <Row key={d.address} lead={<span className="row-sign"><Icon name={SIGNS[d.kind]} size={21} /></span>} title={d.name} note={[d.kind !== 'other' && KINDS[d.kind], d.signal !== null && nearness(d.signal)].filter(Boolean).join(', ') || say('bluetooth.doesNotSayWhat2')}
                    end={<>{d.signal !== null && <Bars lit={bars(d.signal)} title={`${d.signal} dBm`} />}<span className="tag">{say('bluetooth.pair')}</span></>} onClick={() => void startPairing(d)} />
                ))}
                {!named.length && !all && <Row title={searching ? say('bluetooth.listening') : searched ? say('bluetooth.nothingWithNameAnswered2') : say('bluetooth.searchSeeWhatAround2')} note={searched && !searching ? say('bluetooth.otherDevicePairingMode') : undefined} end={searching && <i className="spinner" />} />}
                {found.length > named.length && <button className="row" onClick={() => setAll(!all)}><span className="row-text"><b className="go">{all ? say('bluetooth.hideThoseWithoutName') : say('bluetooth.showWithoutName2', { n: found.length - named.length })}</b></span></button>}
              </div>
            </Group>
            <Group title={say('wifiFacts.radio')}><Facts facts={[[say('bluetooth.address'), a!.address, true], [say('bluetooth.card'), a!.card], [say('bluetooth.version'), a!.version], [say('bluetooth.playsSound'), b!.sound && say('wifiFacts.yes')]]} /></Group>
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
    <FormSheet title={say('bluetooth.nameOthers3')} text={own ? say('bluetooth.leaveEmptyUseOwn', { own }) : undefined} button={say('bluetooth.save')} onClose={onClose} run={() => ((fresh || own) === start ? null : save(fresh === own ? '' : fresh))}>
      <Field label={say('bluetooth.name')} value={name} onChange={(v) => setName(v.slice(0, 60))} focus />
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
      <h2>{lack ? lack[0] : !a!.on ? say('bluetooth.bluetoothOff') : searching ? say('bluetooth.searching') : used.length === 1 ? say('bluetooth.isConnected2', { name: used[0]!.name }) : used.length ? say('bluetooth.connected2', { n: used.length }) : say('bluetooth.ready')}</h2>
      <p>{lack ? lack[1] : b.hardBlocked ? say('bluetooth.switchDeviceItselfKeeps') : !a!.on ? say('bluetooth.keyboardsHeadphonesPhonesCant') : searching ? (found.length ? say('bluetooth.heardSoFar', { n: found.length }) : say('bluetooth.putOtherDevicePairing')) : used.length ? '' : say('bluetooth.nothingConnected2')}</p>
      {b.lack === 'stopped' && <button className="strong" disabled={!!busy['']} onClick={() => void change('start', null)}>{say('bluetooth.startIt')}</button>}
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
  return <SwitchRow title={say('bluetooth.letOthersFind')} note={visible === 'starting' ? say('bluetooth.oneMoment') : visible ? say('bluetooth.chooseOtherPhoneHides', { name, left: Math.floor(left / 60), value: String(left % 60).padStart(2, '0') }) : say('bluetooth.soPhoneOrComputer')} on={!!visible} onChange={(to) => (to ? void show() : hide())} />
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
    { label: d.connected ? say('bluetooth.disconnect') : say('bluetooth.connect'), icon: d.connected ? 'leave' : 'enter', disabled: !!doing, run: () => void change(d.connected ? 'disconnect' : 'connect', d) },
    { label: say('bluetooth.allAbout'), icon: 'list', run: () => useBluetooth.setState({ details: d.address }) },
    null,
    { label: say('bluetooth.forget2'), icon: 'trash', bad: true, disabled: !!doing, run: () => askToForget(d) },
  ] })
  return (
    <Row lead={<Disc device={d} />} title={d.name} note={[doing === 'connect' ? say('bluetooth.connecting') : doing === 'disconnect' ? say('bluetooth.disconnecting') : d.connected ? say('bluetooth.connected') : say('bluetooth.notConnected'), d.battery !== null && say('bluetooth.battery', { battery: d.battery })].filter(Boolean).join(', ')}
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
      <header className="sheet-head"><Disc device={d} size={56} /><div><h2>{d.name}</h2><small>{say(d.connected ? 'bluetooth.kindConnected' : 'bluetooth.kindNotConnected', { kind: KINDS[d.kind] })}</small></div><TextButton onClick={() => setNaming(true)}>{say('bluetooth.rename')}</TextButton></header>
      <div className="sheet-form">
        <div className="card list"><SwitchRow title={say('bluetooth.connectsByItself')} on={doing === 'trust' || doing === 'distrust' ? doing === 'trust' : d.trusted} disabled={!!doing} onChange={(on) => void change(on ? 'trust' : 'distrust', d)} /></div>
        <Facts facts={[[say('bluetooth.battery2'), d.battery !== null && `${d.battery}%`], [say('bluetooth.ownName'), d.ownName !== d.name && d.ownName], [say('bluetooth.canDo'), d.offers.join(', ')], [say('bluetooth.signal'), d.signal !== null && nearness(d.signal)], [say('wifiFacts.radio'), d.lowEnergy ? say('bluetooth.lowEnergy') : say('bluetooth.classic')], [say('bluetooth.address'), d.address, true]]} />
        <div className="answers"><button className="harm" disabled={!!doing} onClick={() => { close(); askToForget(d) }}>{say('bluetooth.forget2')}</button><button className="strong" disabled={!!doing} onClick={() => void change(d.connected ? 'disconnect' : 'connect', d)}>{doing && <i className="spinner" />}{d.connected ? say('bluetooth.disconnect') : say('bluetooth.connect')}</button></div>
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
  const title = problem ? say('bluetooth.notPaired') : done ? say(step.connected ? 'bluetooth.isConnected2' : 'bluetooth.isPaired2', { name: d.name }) : step.step === 'type' ? say('bluetooth.typeCode', { name: d.name }) : step.step === 'same' ? say('bluetooth.doesShowSameCode', { name: d.name }) : step.step === 'pin' ? say('bluetooth.enterCode', { name: d.name }) : step.step === 'allow' ? say('bluetooth.pairWith', { name: d.name }) : say('bluetooth.pairingWith', { name: d.name })
  const text = problem ?? (step.step === 'looking' ? say('bluetooth.lookingKeepPairingMode') : step.step === 'pairing' ? say('bluetooth.twoAgreeKeyCan') : step.step === 'connecting' ? say('bluetooth.pairedNowTheyConnect')
    : step.step === 'type' ? (d.kind === 'keyboard' || d.kind === 'other' ? say('bluetooth.thenPressEnterThere') : say('bluetooth.thenConfirmThere')) : step.step === 'same' ? sentences(guest && say('bluetooth.wantsPairDevice'), say('bluetooth.ifCodesDiffer')) : step.step === 'pin' ? say('bluetooth.standsDeviceOrManual')
      : step.step === 'allow' ? (guest ? say('bluetooth.wantsPairWithoutCode') : say('bluetooth.asksNoCode')) : done ? (step.why ? say('bluetooth.couldNotConnect', { why: step.why }) : step.connected ? say('bluetooth.fromNowConnectsBy') : guest ? say('bluetooth.twoKnowEachOtherFrom') : say('bluetooth.connectWheneverLike')) : '')
  return (
    <Sheet label={title} role="alertdialog" solid onClose={cancelPairing}>
      <form className="sheet-form middle" onSubmit={(e) => { e.preventDefault(); if (pin.trim()) answerPairing(pin.trim()) }}>
        <div className={`pair ${problem ? 'bad' : done ? 'done' : waits ? 'waits' : ''}`} aria-hidden="true">
          <span className="pair-board"><BoardView model={model} /></span><span className="pair-link">{problem ? <Icon name="close" size={22} /> : done ? <Icon name="check" size={24} /> : <><i /><i /><i /><i /></>}</span><Disc device={{ ...d, connected: done, battery: null }} size={78} />
        </div>
        <h2>{title}</h2>
        {(step.step === 'type' || step.step === 'same') && !problem && <div className="code" role="img" aria-label={say('bluetooth.theCodeIs', { value: [...step.code].join(' ') })}>{[...step.code].map((c, i) => <span key={i} className={step.step === 'type' && i < step.typed ? 'typed' : ''}>{c}</span>)}</div>}
        {step.step === 'pin' && !problem && <Field label={say('bluetooth.code')} value={pin} onChange={(v) => setPin(v.slice(0, step.onlyDigits ? 6 : 16))} kind={step.onlyDigits ? 'numeric' : 'text'} focus />}
        <p role="status">{text}</p>
        <div className="answers">
          {done ? <button type="button" className="strong" onClick={cancelPairing}>{say('bluetooth.done')}</button>
            : problem ? <><button type="button" className="soft" onClick={cancelPairing}>{say('bluetooth.close')}</button><button type="button" className="strong" onClick={() => void startPairing(d)}>{say('bluetooth.tryAgain')}</button></>
              : step.step === 'same' || step.step === 'allow' ? <><button type="button" className="soft" onClick={() => { answerPairing('no'); cancelPairing() }}>{say('bluetooth.no')}</button><button type="button" className="strong" onClick={() => answerPairing('yes')}>{step.step === 'same' ? say('bluetooth.yesSame') : say('bluetooth.pair')}</button></>
                : <><button type="button" className="soft" onClick={cancelPairing}>{say('bluetooth.cancel')}</button>{step.step === 'pin' && <button className="strong" disabled={!pin.trim()}>{say('bluetooth.pair')}</button>}</>}
        </div>
      </form>
    </Sheet>
  )
}
