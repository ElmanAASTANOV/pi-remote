import type { FormEvent } from 'react'
import { rich, say } from '../language'
import { closeTunnelSteps, openPublic, useTunnel, useTunnelSteps, type TunnelSteps } from '../tunnel'
import { DOING, sayVisit, STEPS } from '../tunnelWords'
import { Icon } from './icons'
import { Copy } from './settings/parts'

const plain = { autoComplete: 'off', autoCapitalize: 'off', autoCorrect: 'off', spellCheck: false } as const

export function TunnelSheet() {
  const adding = useTunnel((s) => s.adding)
  return adding ? <div className="veil"><Steps /></div> : null
}

/** From nothing to an app that anybody can open: the program, the sign-in, the address, and a look from outside. */
function Steps() {
  const f = useTunnelSteps()
  const at = STEPS.findIndex((s) => s.id === f.step)
  const label = { install: say('tunnel.install'), signIn: f.waiting ? say('vpn.openAgain') : say('tunnel.signInCloudflare'), address: say('tunnel.goPublic'), done: say('tunnel.open') }[f.step]
  function submit(e: FormEvent) {
    e.preventDefault()
    if (f.doing) return
    if (f.step === 'done') { openPublic(f.made!); closeTunnelSteps() } else if (f.waiting) f.openAgain()
    else f.go()
  }
  return (
    <form className="sheet fields tn-steps" role="dialog" aria-labelledby="tunnel-title" onSubmit={submit} onKeyDown={(e) => { if (e.key === 'Escape' && !f.doing) closeTunnelSteps() }}>
      <h2 id="tunnel-title">{say('tunnel.sheetTitle')}</h2>
      <ol className="tn-rail">{STEPS.map((s, i) => <li key={s.id} className={i < at ? 'tn-past' : undefined} aria-current={i === at ? 'step' : undefined}><i>{i < at ? <Icon name="check" size={12} /> : i + 1}</i>{s.name}</li>)}</ol>
      {f.step === 'install' && <Install />}
      {f.step === 'signIn' && <SignIn waiting={f.waiting} />}
      {f.step === 'address' && <Address f={f} />}
      {f.step === 'done' && <Done f={f} />}
      {f.problem && <p className="problem" role="alert">{f.problem}</p>}
      {f.doing && <p className="tn-doing" role="status"><span className="spinner" /> {DOING[f.doing]}</p>}
      <div className="buttons">
        <button type="button" disabled={!!f.doing && f.step !== 'done'} onClick={closeTunnelSteps}>{f.step === 'done' ? say('tunnel.done') : say('vpn.cancel')}</button>
        {f.step === 'done' && f.visit !== 'works' && <button type="button" disabled={!!f.doing} onClick={f.checkAgain}>{say('tunnel.checkAgain')}</button>}
        <button className="primary" disabled={!!f.doing}>{label}</button>
      </div>
    </form>
  )
}

const Install = () => (
  <>
    <p>{say('tunnel.whatItDoes')}</p>
    <ul className="tn-needs">
      <li><Icon name="network" size={16} /><span>{rich('tunnel.needsDomain')}</span></li>
      <li><Icon name="download" size={16} /><span>{rich('tunnel.getsProgram')}</span></li>
      <li><Icon name="eye" size={16} /><span>{rich('tunnel.cloudflareReads')}</span></li>
    </ul>
  </>
)

const SignIn = ({ waiting }: { waiting: boolean }) => waiting
  ? <p className="tn-doing" role="status"><span className="spinner" /> {say('tunnel.waitsForSignIn')}</p>
  : <><p>{say('tunnel.signInText')}</p><p className="hint">{say('tunnel.signInStays')}</p></>

function Address({ f }: { f: TunnelSteps }) {
  return (
    <>
      <div className="tn-apps" role="radiogroup" aria-label={say('tunnel.whichApp')}>
        {f.apps.map((a) => (
          <button key={a.port} type="button" role="radio" aria-checked={!f.other && a.port === f.port} onClick={() => f.chooseApp(a.port)}>
            <b>{a.title}</b><small>{a.names.length ? say('tunnel.isPublicAs', { port: a.port, names: a.names.join(', ') }) : say('tunnel.port', { port: a.port })}</small>
          </button>
        ))}
        <button type="button" role="radio" aria-checked={f.other} onClick={() => f.chooseApp(null)}><b>{say('tunnel.anotherPort')}</b><small>{say('tunnel.anotherPortText')}</small></button>
      </div>
      {f.other && <label><span>{say('tunnel.portField')}</span><input className="field" value={f.typedPort} inputMode="numeric" placeholder="8080" autoFocus {...plain} onChange={(e) => f.setTypedPort(e.target.value)} /></label>}
      <div className="tn-name">
        <label><span>{say('vpn.name')}</span><input className="field" value={f.label} maxLength={63} placeholder="music" {...plain} onChange={(e) => f.setLabel(e.target.value)} /></label>
        <b aria-hidden="true">.</b>
        <label><span>{say('tunnel.domain')}</span><input className="field" value={f.domain} placeholder="example.com" {...plain} onChange={(e) => f.setDomain(e.target.value)} /></label>
      </div>
      <p className="hint">{f.domain ? rich('tunnel.willBe', { address: <b>{`https://${f.name}`}</b> }) : say('tunnel.domainYouChose')}</p>
    </>
  )
}

function Done({ f }: { f: TunnelSteps }) {
  const good = f.visit === 'works'
  return (
    <section className={good ? 'su-ready tn-ready' : 'su-ready tn-ready not'}>
      <span className="su-check"><Icon name={good ? 'check' : f.doing ? 'network' : 'warning'} size={34} /></span>
      <h3>{f.made}<Copy text={`https://${f.made}`} /></h3>
      {!f.doing && f.visit && <p>{sayVisit(f.visit)}</p>}
    </section>
  )
}
