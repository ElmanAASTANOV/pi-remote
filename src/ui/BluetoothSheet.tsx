import { useState, type FormEvent } from 'react'
import { say, sentences } from '../language'
import { answerPairing, askToForget, cancelPairing, change, startPairing, useBluetooth, type Pairing } from '../bluetooth'
import { bars, KINDS, nearness, type BtDevice } from '../probe/bluetooth'
import { useApp } from '../store'
import { BoardView } from './BoardView'
import { Bars, Icon } from './icons'
import { Disc } from './settings/BluetoothPage'
import { Copy, Switch } from './settings/parts'

/** The talk with a new device, or all about one that is paired. */
export function BluetoothSheet() {
  const pairing = useBluetooth((s) => s.pairing)
  const device = useBluetooth((s) => s.bluetooth?.devices.find((d) => d.address === s.details))
  if (pairing) return <div className="veil"><Pair pairing={pairing} /></div>
  return device ? <div className="veil"><Details key={device.address} device={device} /></div> : null
}

function Pair({ pairing: { device: d, step, problem, guest } }: { pairing: Pairing }) {
  const info = useApp((s) => s.info)!
  const name = d.name
  const done = step.step === 'done'
  const waits = !problem && (step.step === 'looking' || step.step === 'pairing' || step.step === 'connecting')
  return (
    <div className="sheet small bt-pair" role="dialog" aria-labelledby="bt-title" onKeyDown={(e) => e.key === 'Escape' && cancelPairing()}>
      <div className={problem ? 'bt-scene bad' : done ? 'bt-scene done' : waits ? 'bt-scene waits' : 'bt-scene'}>
        <span className="bt-board"><BoardView model={info.model} /></span>
        <span className="bt-link">{problem ? <Icon name="close" size={16} /> : done ? <Icon name="check" size={18} /> : <><i /><i /><i /><i /><i /></>}</span>
        <Disc device={{ ...d, connected: done && step.connected, battery: null }} size={74} />
      </div>
      <h2 id="bt-title">{problem ? say('bluetooth.notPaired') : done ? (step.connected ? say('bluetooth.isConnected2', { name }) : say('bluetooth.isPaired2', { name })) : step.step === 'type' ? say('bluetooth.typeCode', { name }) : step.step === 'same' ? say('bluetooth.doesShowSameCode', { name }) : step.step === 'pin' ? say('bluetooth.enterCode', { name }) : step.step === 'allow' ? say('bluetooth.pairWith', { name }) : say('bluetooth.pairing', { name })}</h2>
      <div role="status" className="bt-say">
        {problem ? <p>{problem}</p>
          : step.step === 'looking' ? <p>{say('bluetooth.lookingKeepPairingMode')}</p>
            : step.step === 'pairing' ? <p>{say('bluetooth.twoAgreeKeyCan')}</p>
              : step.step === 'connecting' ? <p>{say('bluetooth.pairedNowTheyConnect')}</p>
                : step.step === 'type' ? <><Code code={step.code} typed={step.typed} /><p>{d.kind === 'keyboard' || d.kind === 'other' ? say('bluetooth.thenPressEnterThere') : say('bluetooth.thenConfirmThere')}</p></>
                  : step.step === 'same' ? <><Code code={step.code} /><p>{sentences(guest && say('bluetooth.guestWantsPair'), say('bluetooth.ifCodesDiffer'))}</p></>
                    : step.step === 'pin' ? <Pin onlyDigits={step.onlyDigits} />
                      : step.step === 'allow' ? <p>{guest ? say('bluetooth.wantsPairWithoutCode') : say('bluetooth.asksNoCode')}</p>
                        : done ? <p>{step.why ? say('bluetooth.couldNotConnect', { why: step.why }) : step.connected ? say('bluetooth.fromNowConnectsBy') : guest ? say('bluetooth.twoKnowEachOther') : say('bluetooth.connectWheneverLike')}</p> : null}
      </div>
      <div className="buttons">
        {done ? <button className="primary" autoFocus onClick={cancelPairing}>{say('bluetooth.done')}</button>
          : problem ? <><button onClick={cancelPairing}>{say('bluetooth.close')}</button><button className="primary" autoFocus onClick={() => void startPairing(d)}>{say('bluetooth.tryAgain')}</button></>
            : <>
              <button autoFocus={waits} onClick={cancelPairing}>{say('bluetooth.cancel')}</button>
              {(step.step === 'same' || step.step === 'allow') && <><button onClick={() => { answerPairing('no'); cancelPairing() }}>{step.step === 'same' ? say('bluetooth.no') : say('bluetooth.dontPair')}</button><button className="primary" autoFocus onClick={() => answerPairing('yes')}>{step.step === 'same' ? say('bluetooth.yesSame') : say('bluetooth.pair')}</button></>}
              {step.step === 'pin' && <button className="primary" form="bt-pin">{say('bluetooth.pair')}</button>}
            </>}
      </div>
    </div>
  )
}

/** One plate for each digit, as on a lock. Those already typed light up. */
const Code = ({ code, typed = 0 }: { code: string; typed?: number }) => (
  <div className="bt-code" role="img" aria-label={say('bluetooth.theCodeIs', { value: [...code].join(' ') })}>{[...code].map((c, i) => <span key={i} className={i < typed ? 'typed' : ''}>{c}</span>)}</div>
)

function Pin({ onlyDigits }: { onlyDigits: boolean }) {
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const text = (e.currentTarget.elements.namedItem('pin') as HTMLInputElement).value.trim()
    if (text) answerPairing(text)
  }
  return (
    <form id="bt-pin" onSubmit={onSubmit}>
      <input name="pin" aria-label={say('bluetooth.code')} autoFocus autoComplete="off" spellCheck={false} maxLength={onlyDigits ? 6 : 16} inputMode={onlyDigits ? 'numeric' : undefined} pattern={onlyDigits ? '[0-9]{1,6}' : '[ -~]{1,16}'} required />
      <p>{say('bluetooth.standsDeviceOrManual')}</p>
    </form>
  )
}

const Fact = ({ name, copy, children }: { name: string; copy?: boolean; children: string | false | null }) => (children ? <div><dt>{name}</dt><dd><span>{children}</span>{copy && <Copy text={children} />}</dd></div> : null)

function Details({ device: d }: { device: BtDevice }) {
  const doing = useBluetooth((s) => s.busy[d.address])
  const [name, setName] = useState(d.name)
  const close = () => useBluetooth.setState({ details: null })
  const fresh = name.trim()
  return (
    <div className="sheet bt-details" role="dialog" aria-label={d.name} onKeyDown={(e) => e.key === 'Escape' && close()}>
      <header>
        <Disc device={d} size={74} />
        <form onSubmit={(e) => { e.preventDefault(); if (fresh !== d.name) void change('rename', d, fresh) }}>
          <input aria-label={say('bluetooth.nameDevice')} title={say('bluetooth.changeName')} value={name} maxLength={60} spellCheck={false} onChange={(e) => setName(e.target.value)} />
          {fresh !== d.name && <button className="pill" disabled={!!doing}>{fresh ? say('bluetooth.rename') : say('bluetooth.useOwnName')}</button>}
          <small>{say(d.connected ? 'bluetooth.kindConnected' : 'bluetooth.kindNotConnected', { kind: KINDS[d.kind] })}{d.battery !== null && `, ${say('bluetooth.battery', { battery: d.battery })}`}</small>
        </form>
      </header>
      <section className="group wifi-facts bt-facts">
        <dl>
          <div><dt>{say('bluetooth.connectsByItself')}</dt><dd><Switch on={doing === 'trust' || doing === 'distrust' ? doing === 'trust' : d.trusted} disabled={!!doing} label={say('bluetooth.letConnectByItself', { name: d.name })} onChange={(on) => void change(on ? 'trust' : 'distrust', d)} /></dd></div>
          <Fact name={say('bluetooth.ownName')}>{d.ownName !== d.name && d.ownName}</Fact>
          <Fact name={say('bluetooth.canDo')}>{d.offers.join(', ')}</Fact>
          {d.signal !== null && <div><dt>{say('bluetooth.signal')}</dt><dd><span>{say('bluetooth.dbm', { signal: nearness(d.signal), signal2: d.signal })}</span> <Bars lit={bars(d.signal)} title={nearness(d.signal)} /></dd></div>}
          <Fact name={say('bluetooth.kindRadio')}>{d.lowEnergy ? say('bluetooth.lowEnergy') : say('bluetooth.classic')}</Fact>
          <Fact name={say('bluetooth.address')} copy>{d.address}</Fact>
        </dl>
      </section>
      <div className="buttons">
        <button className="first" disabled={!!doing} onClick={() => { close(); askToForget(d) }}>{say('bluetooth.forget3')}</button>
        <button disabled={!!doing} onClick={() => void change(d.connected ? 'disconnect' : 'connect', d)}>{doing === 'connect' ? say('bluetooth.connecting') : d.connected ? say('bluetooth.disconnect') : say('bluetooth.connect')}</button>
        <button className="primary" autoFocus onClick={close}>{say('bluetooth.done')}</button>
      </div>
    </div>
  )
}
