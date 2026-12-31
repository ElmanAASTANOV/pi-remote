import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { say, sentences } from '../../language'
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
import { SYSTEM } from '../../system'

export function SshPage() {
  const { facts: f, mac, problem, busy, until } = useSsh()
  useEffect(() => {
    void loadSsh()
    loadMacKeys().catch(refused)
  }, [])
  return (
    <Page icon="key" tint="indigo" title="SSH" about={!f ? say('ssh.reading') : f.on ? say('ssh.onPort', { port: f.port }) : say('ssh.off')}>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {!f && !problem && <div className="reading"><span className="spinner" /> {say('ssh.lookingWhoMaySign')}</div>}
      {f && (
        <>
          <Scene f={f} keyWorks={mac ? mac.works : null} />
          <Trying until={until} />
          {!f.on && <Back busy={busy === 'power'} boots={f.boots} />}
          {f.hidden.length > 0 && (
            <p className="sh-note"><Icon name="lock" size={15} /><span>{say('ssh.onlyRootMayRead')}</span><button className="pill" onClick={() => void loadSsh(true)}>{say('ssh.readThemAsRoot')}</button></p>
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

const WORDS = [say('ssh.easyBreak'), say('ssh.couldBeSafer'), say('ssh.goodOneStepLeft'), say('ssh.asSafeAsGets')]

/** This Mac, the Pi, and the closed way between them. */
function Scene({ f, keyWorks }: { f: SshFacts; keyWorks: boolean | null }) {
  const model = useApp((s) => s.info!.model)
  const strength = strengthOf(f, keyWorks ?? false)
  const checks: [boolean | null, string, string][] = [
    [keyWorks, say('ssh.hasKey'), say('ssh.hasNoKeyYet')],
    [!f.passwords, say('ssh.nobodyCanGuessPassword'), say('ssh.anybodyCanTryPasswords')],
    [f.root !== 'yes', say('ssh.rootHasNoPassword'), say('ssh.rootCanSignWith')],
  ]
  return (
    <section className={`sh-scene ${f.on ? `is-${strength}` : 'is-off'}`}>
      <header>
        <div><small>{f.on ? say('ssh.theWayIn') : say('ssh.nobodyCanSign')}</small><h3>{!f.on ? say('ssh.sshOff') : keyWorks === null ? say('ssh.tryingKey') : WORDS[strength]}</h3></div>
        {f.on && <span className="sh-bars" role="img" aria-label={say('ssh.of3', { strength })}>{[1, 2, 3].map((n) => <i key={n} className={n <= strength ? 'lit' : ''} style={{ transitionDelay: `${n * 90}ms` }} />)}</span>}
      </header>
      <div className="sh-way">
        <span className="sh-mac"><Icon name="mac" size={38} /><b>{say('ssh.this')}</b><small>{f.from || 'here'}</small></span>
        <span className="sh-tube" aria-hidden="true">
          {f.on && [0, 1, 2, 3].map((n) => <i key={n} className={n % 2 ? 'to' : 'from'} style={{ animationDelay: `${n * -.8}s` }}><b /></i>)}
          <em key={String(f.on)}><Icon name={!f.on ? 'power' : keyWorks ? 'key' : 'lock'} size={21} /></em>
          <small>{!f.on ? say('ssh.closedNow') : keyWorks === null ? '' : keyWorks ? say('ssh.opensWithKey') : say('ssh.opensWithPassword')}</small>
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
          <span><b>{say('ssh.checkingStillGets')}</b><small>{say('ssh.ifNotDeviceTakes')}</small></span>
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
      <Way icon="key" tint="green" title={say('ssh.withKey')} text={works ? say('ssh.showsKeyNobodyHas') : say('ssh.saferThanPasswordNobody')}>
        {works ? <span className="state good"><i />{say('ssh.ready')}</span> : <button className="pill go" disabled={off} onClick={() => void setUpMacKey()}>{spin('key')}{say('ssh.setUp')}</button>}
      </Way>
      <Way icon="edit" tint="amber" title={say('ssh.withPassword')} text={f.passwords ? (works ? say('ssh.haveKeySoCan') : say('ssh.onlyWayNow')) : say('ssh.offOnlyKeysOpen')}>
        {spin('passwords')}<Switch on={f.passwords} label={say('ssh.signWithPassword')} disabled={off} onChange={(to) => void setPasswords(to)} />
      </Way>
      <Way icon="person" tint="brick" title={say('ssh.asRoot')} text={f.root === 'no' ? say('ssh.rootCantSign') : f.root === 'key' ? say('ssh.rootGetsWithKey') : say('ssh.rootGetsWithPassword')}>
        {spin('root')}<fieldset className="sh-plain" disabled={off || user === 'root'}><Choice<RootWay> label={say('ssh.rootSigns')} value={f.root} options={[{ value: 'no', name: say('ssh.never') }, { value: 'key', name: say('ssh.withKey') }, { value: 'yes', name: say('ssh.always') }]} onChange={(to) => to !== f.root && void setRoot(to)} /></fieldset>
      </Way>
      <Way icon="enter" tint="blue" title={say('ssh.port', { port: f.port })} text={f.bySocket ? say('ssh.sshSocketOpensSo') : f.port === 22 ? say('ssh.usualOneAnotherOne') : say('ssh.terminalSshP', { port: f.port })}
        below={moving && <PortForm now={f.port} close={() => setMoving(false)} />}>
        {spin('port')}{!moving && <button className="pill" disabled={off || f.bySocket} onClick={() => setMoving(true)}>{say('ssh.change')}</button>}
      </Way>
      <Way icon="wifi" tint="teal" title={say('ssh.worksEveryWiFi')} text={f.marks ? say('ssh.phonesSignButGet') : say('ssh.sshSendsPlainPackets')}>
        {spin('marks')}<Switch on={!f.marks} label={say('ssh.worksEveryWiFi')} disabled={off} onChange={(to) => void setMarks(!to)} />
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
      <label>{say('ssh.newPort')} <input className="field" value={text} autoFocus inputMode="numeric" maxLength={5} onFocus={(e) => e.target.select()} onChange={(e) => setText(e.target.value.trim())} aria-invalid={!!wrong} /></label>
      <small>{wrong ?? say('ssh.everybodyWhoSignsThen')}</small>
      <button type="button" className="pill" onClick={close}>{say('ssh.cancel')}</button>
      <button className="pill go" disabled={!!wrong}>{say('ssh.moveSsh')}</button>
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
      <h3 className="over">{say('ssh.whoCameBy')} <small>{say('ssh.last7Days')}</small></h3>
      <div className="sh-came">
        <section>
          <h4><Icon name="check" size={14} /> {say('ssh.gotIn')}</h4>
          {good.length ? <ul>{good.map((s) => <li key={`${s.user} ${s.from}`}><b>{s.from === f.from ? say('ssh.this') : s.from}</b><small>{say(s.how === 'publickey' ? 'ssh.asKey' : 'ssh.asPassword', { user: s.user })}</small><time>{age(now - s.at)}</time></li>)}</ul> : <p>{say('ssh.logSaysNothingAbout')}</p>}
        </section>
        <section className={tries ? 'bad' : ''}>
          <h4><Icon name="close" size={12} /> {say('ssh.turnedAway')} {tries > 0 && <span>{tries >= 400 ? say('ssh.moreThan400') : tries}</span>}</h4>
          {tries ? <ul>{knocks.slice(0, 4).map((k) => <li key={k.from}><i style={{ transform: `scaleX(${k.tries / most})` }} /><b>{k.from}</b><small>{say('ssh.tried', { names: k.names.slice(0, 3).join(', ') })}{k.names.length > 3 ? '…' : ''}</small><time>{k.tries}×</time></li>)}</ul> : <p>{say('ssh.nobodyTriedVain')}</p>}
          {tries > 20 && f.passwords && <p>{say('ssh.somebodyGuessingPasswordsTurn')}</p>}
        </section>
      </div>
    </>
  )
}

const Back = ({ busy, boots }: { busy: boolean; boots: boolean }) => (
  <section className="sh-back">
    <Icon name="warning" size={20} />
    <p><b>{say('ssh.areStillInsideNew')}</b><small>{sentences(boots ? say('ssh.sshComesBackWith') : say('ssh.staysOffAfterRestart'), SYSTEM === 'windows' ? say('ssh.terminalOpenNowCan') : say('ssh.ifConnectionEndsFirst'))}</small></p>
    {SYSTEM !== 'windows' && <button className="pill go" disabled={busy} onClick={() => void turnOn()}>{busy && <span className="spinner" />}{say('ssh.turnSsh')}</button>}
  </section>
)

const Off = ({ busy }: { busy: boolean }) => (
  <section className="sh-off">
    <Tile icon="power" tint="brick" size={34} />
    <p><b>{say('ssh.turnSshOff')}</b><small>{say('ssh.thenNobodyGetsNot')}</small></p>
    <button className="pill" disabled={busy} onClick={() => void turnOff(false)}>{say('ssh.untilRestart')}</button>
    <button className="pill danger" disabled={busy} onClick={() => void turnOff(true)}>{say('ssh.forGood')}</button>
  </section>
)
