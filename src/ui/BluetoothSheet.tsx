import { useState, type FormEvent } from 'react'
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
      <h2 id="bt-title">{problem ? 'Not paired' : done ? (step.connected ? `${name} is connected` : `${name} is paired`) : step.step === 'type' ? `Type this code on ${name}` : step.step === 'same' ? `Does ${name} show the same code?` : step.step === 'pin' ? `Enter the code of ${name}` : step.step === 'allow' ? `Pair with ${name}?` : `Pairing ${name}…`}</h2>
      <div role="status" className="bt-say">
        {problem ? <p>{problem}</p>
          : step.step === 'looking' ? <p>Looking for it. Keep it in pairing mode and close to the device.</p>
            : step.step === 'pairing' ? <p>The two agree on a key. This can take some seconds.</p>
              : step.step === 'connecting' ? <p>Paired. Now they connect…</p>
                : step.step === 'type' ? <><Code code={step.code} typed={step.typed} /><p>{d.kind === 'keyboard' || d.kind === 'other' ? 'Then press Enter there.' : 'Then confirm there.'}</p></>
                  : step.step === 'same' ? <><Code code={step.code} /><p>{guest ? 'It wants to pair with the device. ' : ''}If the codes differ, somebody else may be in between.</p></>
                    : step.step === 'pin' ? <Pin onlyDigits={step.onlyDigits} />
                      : step.step === 'allow' ? <p>{guest ? 'It wants to pair, without a code. Agree only if it is yours.' : 'It asks for no code.'}</p>
                        : done ? <p>{step.why ? `It could not connect. ${step.why}` : step.connected ? 'From now on it connects by itself.' : guest ? 'The two know each other from now on. The device hides again.' : 'Connect to it whenever you like.'}</p> : null}
      </div>
      <div className="buttons">
        {done ? <button className="primary" autoFocus onClick={cancelPairing}>Done</button>
          : problem ? <><button onClick={cancelPairing}>Close</button><button className="primary" autoFocus onClick={() => void startPairing(d)}>Try again</button></>
            : <>
              <button autoFocus={waits} onClick={cancelPairing}>Cancel</button>
              {(step.step === 'same' || step.step === 'allow') && <><button onClick={() => { answerPairing('no'); cancelPairing() }}>{step.step === 'same' ? 'No' : "Don't pair"}</button><button className="primary" autoFocus onClick={() => answerPairing('yes')}>{step.step === 'same' ? 'Yes, the same' : 'Pair'}</button></>}
              {step.step === 'pin' && <button className="primary" form="bt-pin">Pair</button>}
            </>}
      </div>
    </div>
  )
}

/** One plate for each digit, as on a lock. Those already typed light up. */
const Code = ({ code, typed = 0 }: { code: string; typed?: number }) => (
  <div className="bt-code" role="img" aria-label={`The code is ${[...code].join(' ')}`}>{[...code].map((c, i) => <span key={i} className={i < typed ? 'typed' : ''}>{c}</span>)}</div>
)

function Pin({ onlyDigits }: { onlyDigits: boolean }) {
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const text = (e.currentTarget.elements.namedItem('pin') as HTMLInputElement).value.trim()
    if (text) answerPairing(text)
  }
  return (
    <form id="bt-pin" onSubmit={onSubmit}>
      <input name="pin" aria-label="Code" autoFocus autoComplete="off" spellCheck={false} maxLength={onlyDigits ? 6 : 16} inputMode={onlyDigits ? 'numeric' : undefined} pattern={onlyDigits ? '[0-9]{1,6}' : '[ -~]{1,16}'} required />
      <p>It stands on the device or in its manual. Often it is 0000 or 1234.</p>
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
          <input aria-label="Name on this device" title="Change its name" value={name} maxLength={60} spellCheck={false} onChange={(e) => setName(e.target.value)} />
          {fresh !== d.name && <button className="pill" disabled={!!doing}>{fresh ? 'Rename' : 'Use its own name'}</button>}
          <small>{KINDS[d.kind]}, {d.connected ? 'connected' : 'not connected'}{d.battery !== null && `, battery ${d.battery}%`}</small>
        </form>
      </header>
      <section className="group wifi-facts bt-facts">
        <dl>
          <div><dt>Connects by itself</dt><dd><Switch on={doing === 'trust' || doing === 'distrust' ? doing === 'trust' : d.trusted} disabled={!!doing} label={`Let ${d.name} connect by itself`} onChange={(on) => void change(on ? 'trust' : 'distrust', d)} /></dd></div>
          <Fact name="Its own name">{d.ownName !== d.name && d.ownName}</Fact>
          <Fact name="Can do">{d.offers.join(', ')}</Fact>
          {d.signal !== null && <div><dt>Signal</dt><dd><span>{nearness(d.signal)}, {d.signal} dBm</span> <Bars lit={bars(d.signal)} title={nearness(d.signal)} /></dd></div>}
          <Fact name="Kind of radio">{d.lowEnergy ? 'Low energy' : 'Classic'}</Fact>
          <Fact name="Address" copy>{d.address}</Fact>
        </dl>
      </section>
      <div className="buttons">
        <button className="first" disabled={!!doing} onClick={() => { close(); askToForget(d) }}>Forget…</button>
        <button disabled={!!doing} onClick={() => void change(d.connected ? 'disconnect' : 'connect', d)}>{doing === 'connect' ? 'Connecting…' : d.connected ? 'Disconnect' : 'Connect'}</button>
        <button className="primary" autoFocus onClick={close}>Done</button>
      </div>
    </div>
  )
}
