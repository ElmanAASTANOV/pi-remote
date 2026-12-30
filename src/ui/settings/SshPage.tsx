import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { age } from '../../format'
import { deviceNow } from '../../manager'
import { refused } from '../../guard'
import { knocksOf, portProblem, strengthOf, type RootWay, type SshFacts } from '../../probe/ssh'
import { loadMacKeys, loadSsh, setMarks, setPasswords, setPort, setRoot, setUpMacKey, turnOff, turnOn, useSsh } from '../../remoteLogin'
import { useApp } from '../../store'
import { BoardView } from '../BoardView'
import { Icon, type IconName } from '../icons'
import { Choice } from '../Monitor'
import { Page, Switch, Tile, type Tint } from './parts'
import { SshPeople } from './SshPeople'
import { COMPUTER, SYSTEM } from '../../system'

export function SshPage() {
  const { facts: f, mac, problem, busy, until } = useSsh()
  useEffect(() => {
    void loadSsh()
    loadMacKeys().catch(refused)
  }, [])
  return (
    <Page icon="key" tint="indigo" title="SSH" about={!f ? 'Reading…' : f.on ? `On, port ${f.port}` : 'Off'}>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {!f && !problem && <div className="reading"><span className="spinner" /> Looking at who may sign in…</div>}
      {f && (
        <>
          <Scene f={f} keyWorks={mac ? mac.works : null} />
          <Trying until={until} />
          {!f.on && <Back busy={busy === 'power'} boots={f.boots} />}
          {f.hidden.length > 0 && (
            <p className="sh-note"><Icon name="lock" size={15} /><span>Only root may read some of the settings, so these may not be right.</span><button className="pill" onClick={() => void loadSsh(true)}>Read them as root</button></p>
          )}
          <Ways f={f} works={mac?.works ?? false} busy={busy} />
          <SshPeople f={f} />
          <Knocks f={f} />
          {f.on && <Off busy={busy !== null} />}
        </>
      )}
    </Page>
  )
}

const WORDS = ['Easy to break in', 'Could be safer', 'Good, one step left', 'As safe as it gets']

/** This Mac, the Pi, and the closed way between them. */
function Scene({ f, keyWorks }: { f: SshFacts; keyWorks: boolean | null }) {
  const model = useApp((s) => s.info!.model)
  const strength = strengthOf(f, keyWorks ?? false)
  const checks: [boolean | null, string, string][] = [
    [keyWorks, `This ${COMPUTER} has a key`, `This ${COMPUTER} has no key yet`],
    [!f.passwords, 'Nobody can guess a password', 'Anybody can try passwords'],
    [f.root !== 'yes', 'Root has no password to guess', 'Root can sign in with a password'],
  ]
  return (
    <section className={`sh-scene ${f.on ? `is-${strength}` : 'is-off'}`}>
      <header>
        <div><small>{f.on ? 'The way in' : 'Nobody can sign in'}</small><h3>{!f.on ? 'SSH is off' : keyWorks === null ? `Trying the key of this ${COMPUTER}…` : WORDS[strength]}</h3></div>
        {f.on && <span className="sh-bars" role="img" aria-label={`${strength} of 3`}>{[1, 2, 3].map((n) => <i key={n} className={n <= strength ? 'lit' : ''} style={{ transitionDelay: `${n * 90}ms` }} />)}</span>}
      </header>
      <div className="sh-way">
        <span className="sh-mac"><Icon name="mac" size={38} /><b>This {COMPUTER}</b><small>{f.from || 'here'}</small></span>
        <span className="sh-tube" aria-hidden="true">
          {f.on && [0, 1, 2, 3].map((n) => <i key={n} className={n % 2 ? 'to' : 'from'} style={{ animationDelay: `${n * -.8}s` }}><b /></i>)}
          <em key={String(f.on)}><Icon name={!f.on ? 'power' : keyWorks ? 'key' : 'lock'} size={21} /></em>
          <small>{!f.on ? 'closed' : keyWorks === null ? '' : keyWorks ? 'opens with a key' : 'opens with your password'}</small>
        </span>
        <span className="sh-pi"><BoardView model={model} /></span>
      </div>
      {f.on && <ul>{checks.map(([good, yes, no], i) => <li key={yes} className={good === null ? '' : good ? 'good' : 'bad'} style={{ animationDelay: `${i * 80}ms` }}><Icon name={good ? 'check' : 'warning'} size={13} />{good === false ? no : yes}</li>)}</ul>}
    </section>
  )
}

/** Counts down while the device tries a change. */
function Trying({ until }: { until: number | null }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!until) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [until])
  return (
    <div className={until ? 'fw-trial on' : 'fw-trial'} role="status">
      {until && (
        <p>
          <span className="fw-clock"><svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15" /><circle key={until} className="run" cx="18" cy="18" r="15" /></svg><b>{Math.max(0, Math.ceil((until - now) / 1000))}</b></span>
          <span><b>Checking that this {COMPUTER} still gets in…</b><small>If not, the device takes the change back by itself.</small></span>
        </p>
      )}
    </div>
  )
}

const Way = ({ icon, tint, title, text, children, below }: { icon: IconName; tint: Tint; title: string; text: ReactNode; children: ReactNode; below?: ReactNode }) => (
  <li><div><Tile icon={icon} tint={tint} size={34} /><span><b>{title}</b><small>{text}</small></span>{children}</div>{below}</li>
)

function Ways({ f, works, busy }: { f: SshFacts; works: boolean; busy: string | null }) {
  const [moving, setMoving] = useState(false)
  const user = useApp((s) => s.info!.user)
  const off = busy !== null || !f.on
  const spin = (name: string) => busy === name && <span className="spinner" />
  return (
    <ul className="sh-ways">
      <Way icon="key" tint="green" title="With a key" text={works ? `This ${COMPUTER} shows its key, and nobody has to type anything` : 'Safer than a password, and nobody has to type anything'}>
        {works ? <span className="state good"><i />Ready</span> : <button className="pill go" disabled={off} onClick={() => void setUpMacKey()}>{spin('key')}Set up for this {COMPUTER}</button>}
      </Way>
      <Way icon="edit" tint="amber" title="With a password" text={f.passwords ? (works ? 'You have a key, so you can turn this off' : 'The only way in for now') : 'Off. Only keys open the device'}>
        {spin('passwords')}<Switch on={f.passwords} label="Sign in with a password" disabled={off} onChange={(to) => void setPasswords(to)} />
      </Way>
      <Way icon="person" tint="brick" title="As root" text={f.root === 'no' ? 'Root can’t sign in' : f.root === 'key' ? 'Root gets in with a key of its own only' : 'Root gets in with its password. Better change that'}>
        {spin('root')}<fieldset className="sh-plain" disabled={off || user === 'root'}><Choice<RootWay> label="Root signs in" value={f.root} options={[{ value: 'no', name: 'Never' }, { value: 'key', name: 'With a key' }, { value: 'yes', name: 'Always' }]} onChange={(to) => to !== f.root && void setRoot(to)} /></fieldset>
      </Way>
      <Way icon="enter" tint="blue" title={`Port ${f.port}`} text={f.bySocket ? 'ssh.socket opens it, so it can’t change here' : f.port === 22 ? 'The usual one. Another one keeps simple programs away' : `In a terminal: ssh -p ${f.port}`}
        below={moving && <PortForm now={f.port} close={() => setMoving(false)} />}>
        {spin('port')}{!moving && <button className="pill" disabled={off || f.bySocket} onClick={() => setMoving(true)}>Change…</button>}
      </Way>
      <Way icon="wifi" tint="teal" title="Works on every Wi-Fi" text={f.marks ? 'For phones that sign in but get no answers. Some Wi-Fi loses them' : 'SSH sends plain packets, which get through everywhere'}>
        {spin('marks')}<Switch on={!f.marks} label="Works on every Wi-Fi" disabled={off} onChange={(to) => void setMarks(!to)} />
      </Way>
    </ul>
  )
}

function PortForm({ now, close }: { now: number; close: () => void }) {
  const [text, setText] = useState(now === 22 ? '2222' : '22')
  const wrong = portProblem(text, now)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!wrong) void setPort(Number(text)).then((done) => done && close())
  }
  return (
    <form className="sh-port" onSubmit={submit} onKeyDown={(e) => e.key === 'Escape' && close()}>
      <label>New port <input className="field" value={text} autoFocus inputMode="numeric" maxLength={5} onFocus={(e) => e.target.select()} onChange={(e) => setText(e.target.value.trim())} aria-invalid={!!wrong} /></label>
      <small>{wrong ?? 'Everybody who signs in then needs this number.'}</small>
      <button type="button" className="pill" onClick={close}>Cancel</button>
      <button className="pill go" disabled={!!wrong}>Move SSH…</button>
    </form>
  )
}

function Knocks({ f }: { f: SshFacts }) {
  const now = deviceNow()
  const knocks = useMemo(() => knocksOf(f.signIns), [f])
  const tries = knocks.reduce((n, k) => n + k.tries, 0)
  const good = useMemo(() => [...new Map(f.signIns.filter((s) => s.ok).map((s) => [`${s.user} ${s.from}`, s])).values()].sort((a, b) => b.at - a.at).slice(0, 4), [f])
  const most = knocks[0]?.tries ?? 1
  return (
    <>
      <h3 className="over">Who came by <small>In the last 7 days</small></h3>
      <div className="sh-came">
        <section>
          <h4><Icon name="check" size={14} /> Got in</h4>
          {good.length ? <ul>{good.map((s) => <li key={`${s.user} ${s.from}`}><b>{s.from === f.from ? `This ${COMPUTER}` : s.from}</b><small>as {s.user}, {s.how === 'publickey' ? 'with a key' : 'with a password'}</small><time>{age(now - s.at)}</time></li>)}</ul> : <p>The log says nothing about it.</p>}
        </section>
        <section className={tries ? 'bad' : ''}>
          <h4><Icon name="close" size={12} /> Turned away {tries > 0 && <span>{tries >= 400 ? 'more than 400' : tries}</span>}</h4>
          {tries ? <ul>{knocks.slice(0, 4).map((k) => <li key={k.from}><i style={{ transform: `scaleX(${k.tries / most})` }} /><b>{k.from}</b><small>tried {k.names.slice(0, 3).join(', ')}{k.names.length > 3 ? '…' : ''}</small><time>{k.tries}×</time></li>)}</ul> : <p>Nobody tried in vain.</p>}
          {tries > 20 && f.passwords && <p>Somebody is guessing passwords. Turn them off, and it leads nowhere.</p>}
        </section>
      </div>
    </>
  )
}

const Back = ({ busy, boots }: { busy: boolean; boots: boolean }) => (
  <section className="sh-back">
    <Icon name="warning" size={20} />
    <p><b>You are still inside. New connections are not possible.</b><small>{boots ? 'SSH comes back with the next restart of the device.' : 'It stays off after a restart too.'} {SYSTEM === 'windows' ? 'A Terminal that is open now can turn it on before that: sudo systemctl start ssh' : 'If this connection ends first, Pi Remote can’t turn it on again.'}</small></p>
    {SYSTEM !== 'windows' && <button className="pill go" disabled={busy} onClick={() => void turnOn()}>{busy && <span className="spinner" />}Turn SSH on</button>}
  </section>
)

const Off = ({ busy }: { busy: boolean }) => (
  <section className="sh-off">
    <Tile icon="power" tint="brick" size={34} />
    <p><b>Turn SSH off</b><small>Then nobody gets in, not even Pi Remote</small></p>
    <button className="pill" disabled={busy} onClick={() => void turnOff(false)}>Until a restart…</button>
    <button className="pill danger" disabled={busy} onClick={() => void turnOff(true)}>For good…</button>
  </section>
)
