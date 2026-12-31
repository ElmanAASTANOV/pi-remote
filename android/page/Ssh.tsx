/** Who may sign in to the device, and how. And everybody with an account on it. */
import { useEffect, useMemo, useState } from 'react'
import { say } from '../../src/language'
import { age } from '../../src/format'
import { refused } from '../../src/guard'
import { deviceNow } from '../../src/manager'
import { addPerson, askToDelete, changePassword, loadPeople, usePeople } from '../../src/people'
import { entryOf, faceOf, knocksOf, portProblem, strengthOf, type RootWay, type SshFacts } from '../../src/probe/ssh'
import { nameProblem, suggestName, type Person } from '../../src/probe/users'
import { addKey, loadMacKeys, loadSsh, removeKey, setEntry, setMarks, setPasswords, setPort, setRoot, setUpMacKey, turnOff, turnOn, useSsh } from '../../src/remoteLogin'
import { switchUser, useApp } from '../../src/store'
import { Avatar } from '../../src/ui/Avatar'
import { BoardView } from './Board'
import { Icon } from '../../src/ui/icons'
import { changeAdmin } from './careful'
import { back, open, openApp } from './nav'
import { Badge, Bar, copy, Field, FormSheet, Group, LongField, Next, PasswordField, Row, Scroll, showActions, Spinner, SwitchRow, Trial } from './parts'
import { pasted } from './phone'
import { addShell } from './Terminal'

const WORDS = [say('ssh.easyBreak'), say('ssh.couldBeSafer'), say('ssh.goodOneStepLeft'), say('ssh.asSafeAsGets')]

/** Trying the key of this phone takes a connection of its own, so it happens once a page opens. */
function useSignIn() {
  useEffect(() => {
    void loadSsh()
    loadMacKeys().catch(refused)
  }, [])
}

export function SshPage() {
  const { facts: f, mac, problem, busy, until } = useSsh()
  const user = useApp((s) => s.info!.user)
  const { people } = usePeople()
  const [moving, setMoving] = useState(false)
  useSignIn()
  useEffect(() => void loadPeople(), [])
  const off = busy !== null || !f?.on
  const works = mac?.works ?? false
  const rootWay = () => showActions({ title: say('ssh.rootSigns'), note: say('ssh.rootMayDoEverything'), items: ([['no', say('ssh.never'), 'lock'], ['key', say('ssh.withKey'), 'key'], ['yes', say('sshPeople.withKeyOrPassword'), 'warning']] as const).map(([to, label, icon]) => ({ label, icon, note: f!.root === to ? say('ssh.asNow') : undefined, disabled: f!.root === to, run: () => void setRoot(to as RootWay) })) })
  const power = () => showActions({ title: say('ssh.turnSshOff'), note: say('ssh.thenNobodyGetsNot'), items: [
    { label: say('ssh.untilRestart2'), icon: 'power', bad: true, run: () => void turnOff(false) }, { label: say('ssh.forGood2'), icon: 'power', bad: true, run: () => void turnOff(true) },
  ] })
  return (
    <>
      <Bar title="SSH" note={!f ? say('ssh.reading') : f.on ? say('ssh.onPort', { port: f.port }) : say('ssh.off')} />
      <Scroll onRefresh={() => Promise.all([loadSsh(), loadPeople()])}>
        {problem && <p className="problem" role="alert">{problem}</p>}
        {!f ? !problem && <Spinner text={say('ssh.lookingWhoMaySign')} /> : (
          <>
            <Tube f={f} works={mac ? mac.works : null} />
            <Trial until={until} text={say('ssh.checkingPhoneStillGets')} />
            {!f.on && <div className="problem"><b>{say('ssh.areStillInsideNew')}</b>{f.boots ? say('ssh.sshComesBackWith') : say('ssh.staysOffAfterRestart')}<button className="soft" disabled={busy === 'power'} onClick={() => void turnOn()}>{busy === 'power' && <i className="spinner" />}{say('ssh.turnOn')}</button></div>}
            {f.hidden.length > 0 && <div className="strip"><p>{say('ssh.onlyRootMayRead')}</p><button className="soft" onClick={() => void loadSsh(true)}>{say('ssh.readThem')}</button></div>}
            <Group title={say('ssh.waysIn')}>
              <div className="card list">
                <Row lead={<Badge icon="key" tint="green" />} title={say('ssh.withKey')} note={works ? say('ssh.phoneShowsKeyBy') : say('ssh.saferNobodyHasType')} onClick={works || off ? undefined : () => void setUpMacKey()} end={busy === 'key' ? <i className="spinner" /> : works ? <span className="tag good">{say('ssh.ready')}</span> : <span className="tag">{say('shop.setUp')}</span>} />
                <SwitchRow lead={<Badge icon="edit" tint="amber" />} title={say('ssh.withPassword')} note={f.passwords ? (works ? say('ssh.haveKeySoCan') : say('ssh.onlyWayNow')) : say('ssh.offOnlyKeysOpen')} on={f.passwords} disabled={off} busy={busy === 'passwords'} onChange={(to) => void setPasswords(to)} />
                <Row lead={<Badge icon="person" tint="brick" />} title={say('ssh.asRoot')} note={f.root === 'no' ? say('ssh.never') : f.root === 'key' ? say('ssh.withKeyOwnOnly') : say('ssh.withPasswordBetterChange')} onClick={off || user === 'root' ? undefined : rootWay} end={busy === 'root' ? <i className="spinner" /> : <Next />} />
                <Row lead={<Badge icon="enter" tint="blue" />} title={say('ssh.port', { port: f.port })} note={f.bySocket ? say('ssh.sshSocketOpensSoCant') : f.port === 22 ? say('ssh.usualOne') : say('ssh.terminalSshP', { port: f.port })} onClick={off || f.bySocket ? undefined : () => setMoving(true)} end={busy === 'port' ? <i className="spinner" /> : !f.bySocket && <Next />} />
                <SwitchRow lead={<Badge icon="wifi" tint="teal" />} title={say('ssh.worksEveryWiFi')} note={f.marks ? say('ssh.someWiFiLoses') : say('ssh.sshSendsPlainPackets')} on={!f.marks} disabled={off} busy={busy === 'marks'} onChange={(to) => void setMarks(!to)} />
              </div>
            </Group>
            <Group title={say('sshPeople.people')} note={say('sshPeople.whoMaySignWith')}>
              <div className="card list">{people ? people.all.map((p) => <One key={p.name} p={p} f={f} />) : <Spinner text={say('userMenu.readingWhoHasAccount')} />}</div>
            </Group>
            <Came f={f} />
            {f.on && <div className="group"><div className="card list"><Row lead={<Badge icon="power" tint="brick" />} title={say('ssh.turnSshOff')} note={say('ssh.thenNobodyGetsNotEven')} bad onClick={off ? undefined : power} /></div></div>}
          </>
        )}
      </Scroll>
      {moving && f && <Port now={f.port} onClose={() => setMoving(false)} />}
    </>
  )
}

function Port({ now, onClose }: { now: number; onClose: () => void }) {
  const [text, setText] = useState(now === 22 ? '2222' : '22')
  return (
    <FormSheet title={say('ssh.portSsh')} text={say('ssh.anotherPortKeepsSimple')} button={say('ssh.moveSsh2')} onClose={onClose} run={() => portProblem(text, now) ?? void setPort(Number(text))}>
      <Field label={say('ssh.newPort')} value={text} onChange={(t) => setText(t.replace(/\D/g, '').slice(0, 5))} kind="numeric" focus />
    </FormSheet>
  )
}

function Tube({ f, works }: { f: SshFacts; works: boolean | null }) {
  const model = useApp((s) => s.info!.model)
  const strength = strengthOf(f, works ?? false)
  const checks: [boolean | null, string, string][] = [
    [works, say('ssh.phoneHasKey'), say('ssh.phoneHasNoKey')], [!f.passwords, say('ssh.nobodyCanGuessPassword'), say('ssh.anybodyCanTryPasswords')], [f.root !== 'yes', say('ssh.rootHasNoPassword'), say('ssh.rootCanSignWith')],
  ]
  return (
    <section className={`hero tube is-${f.on ? strength : 'off'}`}>
      <div className="tube-way" aria-hidden="true">
        <span className="tube-end"><Icon name="phone" size={40} /></span>
        <span className="tube-pipe">{f.on && [0, 1, 2, 3].map((n) => <i key={n} className={n % 2 ? 'to' : 'from'} style={{ animationDelay: `${n * -.8}s` }} />)}<em key={String(f.on)}><Icon name={!f.on ? 'power' : works ? 'key' : 'lock'} size={24} /></em></span>
        <span className="tube-end board"><BoardView model={model} /></span>
      </div>
      <h2>{!f.on ? say('ssh.sshOff') : works === null ? say('ssh.tryingKeyPhone') : WORDS[strength]}</h2>
      {f.on && <span className="steps" role="img" aria-label={say('ssh.of3', { strength })}>{[1, 2, 3].map((n) => <i key={n} className={n <= strength ? 'lit' : ''} style={{ transitionDelay: `${n * 90}ms` }} />)}</span>}
      {f.on && <ul className="checks">{checks.map(([good, yes, no]) => <li key={yes} className={good === null ? '' : good ? 'good' : 'bad'}><Icon name={good ? 'check' : 'warning'} size={18} />{good === false ? no : yes}</li>)}</ul>}
    </section>
  )
}

function Came({ f }: { f: SshFacts }) {
  const now = deviceNow()
  const knocks = useMemo(() => knocksOf(f.signIns), [f])
  const tries = knocks.reduce((n, k) => n + k.tries, 0)
  const good = useMemo(() => [...new Map(f.signIns.filter((s) => s.ok).map((s) => [`${s.user} ${s.from}`, s])).values()].sort((a, b) => b.at - a.at).slice(0, 4), [f])
  return (
    <>
      <Group title={say('ssh.gotIn')} note={say('ssh.last7Days')}>
        <div className="card list">
          {good.map((s) => <Row key={`${s.user} ${s.from}`} lead={<span className="row-sign good"><Icon name="check" size={20} /></span>} title={s.from === f.from ? say('https.thisPhone') : s.from} note={say(s.how === 'publickey' ? 'ssh.asKeyCapital' : 'ssh.asPasswordCapital', { user: s.user })} end={<small>{age(now - s.at)}</small>} />)}
          {!good.length && <Row title={say('ssh.logSaysNothingAbout2')} />}
        </div>
      </Group>
      <Group title={say('ssh.turnedAway')} note={tries > 20 && f.passwords ? say('ssh.somebodyGuessingPasswordsTurn') : undefined}>
        <div className="card list">
          {knocks.slice(0, 4).map((k) => <Row key={k.from} lead={<span className="row-sign bad"><Icon name="close" size={18} /></span>} title={k.from} note={say('ssh.triedNames', { names: k.names.slice(0, 3).join(', ') + (k.names.length > 3 ? '…' : '') })} end={<b>{k.tries}×</b>} />)}
          {!tries && <Row title={say('ssh.nobodyTriedVain2')} />}
        </div>
      </Group>
    </>
  )
}

/** With what somebody gets in, in a few words. */
function wayOf(f: SshFacts, p: Person): string {
  const way = entryOf(f, p)
  if (!p.canSignIn) return say('ssh.hasNoShellSo')
  if (!way.open) return say('sshPeople.keptOut')
  if (way.key) return way.password ? say('sshPeople.withKeyOrPassword') : say('sshPeople.withKeyOnly')
  if (way.password) return way.known ? say('sshPeople.withPassword') : say('sshPeople.withPasswordPerhapsAlso')
  return !way.known ? say('sshPeople.withKeyIfThere') : p.name === 'root' ? say('ssh.hasNoKeySo') : f.passwords ? say('sshPeople.hasNeitherKeyNor') : say('sshPeople.hasNoKeyPasswords')
}

const One = ({ p, f }: { p: Person; f: SshFacts | null }) => {
  const me = useApp((s) => s.info!.user)
  const waiting = usePeople((s) => s.waiting.has(p.name))
  return (
    <Row lead={<Avatar name={p.name} about={p.name === 'root' ? '' : p.about} size={44} />} title={<>{p.name}{p.name === me && <span className="tag">{say('sshPeople.you')}</span>}</>}
      note={f ? wayOf(f, p) : p.name === 'root' ? say('people.mayDoEverything') : [p.about, p.admin && say('ssh.administrator'), p.programs > 0 && say('users.programsRunning', { n: p.programs })].filter(Boolean).join(', ') || say('people.user')}
      end={waiting ? <i className="spinner" /> : <Next />} onClick={() => open({ is: 'person', name: p.name })} />
  )
}

// ---- users

export function UsersPage() {
  const { people, reading, problem } = usePeople()
  const [adding, setAdding] = useState(false)
  useEffect(() => void loadPeople(), [])
  return (
    <>
      <Bar title={say('userMenu.users')} note={people ? say('ssh.haveAccount', { n: people.all.length - 1 }) : undefined} />
      <Scroll onRefresh={loadPeople}>
        {problem && <p className="problem" role="alert">{problem}</p>}
        {!people && reading && <Spinner text={say('userMenu.readingWhoHasAccount')} />}
        {people && <div className="card list">{people.all.map((p) => <One key={p.name} p={p} f={null} />)}</div>}
      </Scroll>
      {people?.canChange && <button className="fab wide" onClick={() => setAdding(true)}><Icon name="plus" size={26} />{say('users.newUser')}</button>}
      {adding && <NewUser onClose={() => setAdding(false)} />}
    </>
  )
}

const notSame = (password: string, again: string) => (!password ? say('ssh.typePassword') : password !== again ? say('ssh.twoPasswordsAreNot') : null)

function NewUser({ onClose }: { onClose: () => void }) {
  const people = usePeople((s) => s.people)
  const [about, setAbout] = useState('')
  const [typed, setTyped] = useState<string | null>(null)
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [admin, setAdmin] = useState(false)
  const name = typed ?? suggestName(about)
  return (
    <FormSheet title={say('users.newUser')} button={say('users.addUser2')} onClose={onClose} run={() => nameProblem(name, people) ?? notSame(password, again) ?? (/[:,]/.test(about) ? say('ssh.fullNameCantContain') : addPerson({ name, about: about.trim(), password, admin }))}>
      <Field label={say('users.fullName')} value={about} onChange={setAbout} focus />
      <Field label={say('vpn.userName')} value={name} onChange={setTyped} />
      <PasswordField value={password} onChange={setPassword} />
      <PasswordField label={say('ssh.passwordAgain')} value={again} onChange={setAgain} />
      <div className="card list"><SwitchRow title={say('people.administrator')} note={say('users.mayChangeEverythingDevice')} on={admin} onChange={setAdmin} /></div>
    </FormSheet>
  )
}

function NewPassword({ name, onClose }: { name: string; onClose: () => void }) {
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  return (
    <FormSheet title={say('users.newPassword', { name })} button={say('store.change')} onClose={onClose} run={() => notSame(password, again) ?? changePassword(name, password)}>
      <PasswordField value={password} onChange={setPassword} focus />
      <PasswordField label={say('ssh.passwordAgain')} value={again} onChange={setAgain} />
    </FormSheet>
  )
}

/** Everything about one person: signing in, keys, password and rights. */
export function PersonPage({ name }: { name: string }) {
  const { people, waiting } = usePeople()
  const { facts: f, mac, busy, until } = useSsh()
  const me = useApp((s) => s.info!.user)
  const as = useApp((s) => s.as) ?? me
  const switching = useApp((s) => s.switching)
  const [sheet, setSheet] = useState<'key' | 'password' | null>(null)
  useSignIn()
  useEffect(() => { if (!usePeople.getState().people) void loadPeople() }, [])
  const p = people?.all.find((x) => x.name === name)
  // Deleted: there is nothing to show any more.
  useEffect(() => { if (people && !p) back() }, [people, p])
  if (!p) return <><Bar title={name} /><Spinner text={say('ssh.reading')} /></>
  const [mine, root, sent] = [name === me, name === 'root', waiting.has(name)]
  const who = mine ? null : name
  const account = f?.people.get(name)
  const keys = account?.keys ?? []
  const now = deviceNow()
  const last = f?.signIns.findLast((s) => s.ok && s.user === name)
  return (
    <>
      <Bar title={name} />
      <Scroll onRefresh={() => Promise.all([loadPeople(), loadSsh()])}>
        <section className="portrait"><Avatar name={name} about={root ? '' : p.about} size={88} /><h2>{root ? 'root' : p.about || name}</h2>
          <p className="tags">{[mine && say('sshPeople.you'), p.admin && !root && say('people.administrator'), root && say('people.mayDoEverything'), !mine && p.signedIn && say('users.useNow'), !p.canSignIn && say('users.cantSign'), p.programs > 0 && say('users.programsRunning', { n: p.programs })].filter(Boolean).map((t) => <span key={String(t)}>{t}</span>)}</p></section>
        <Trial until={until} text={say('ssh.checkingPhoneStillGets')} />
        <div className="card list">
          {name === as ? <Row lead={<Badge icon="check" tint="green" />} title={say('ssh.useAppAs', { name })} note={say('ssh.filesTrashTerminalAre')} /> : <Row lead={<Badge icon="person" tint="teal" />} title={say('ssh.useAppAs2', { name })} note={say('ssh.theirFilesTrashTerminal')} end={switching ? <i className="spinner" /> : <Next />} onClick={switching ? undefined : () => void switchUser(name)} />}
          <Row lead={<Badge icon="folder" tint="blue" />} title={say('homeMenus.homeFolder')} note={p.home} end={<Next />} onClick={() => open({ is: 'folder', path: p.home, as: who }, 'files')} />
          {p.canSignIn && <Row lead={<Badge icon="log" tint="slate" />} title={say('users.terminalAs', { name })} end={<Next />} onClick={() => { addShell(who); openApp('terminal') }} />}
        </div>
        <Group title={say('ssh.signingOverSsh')} note={f && (!last ? wayOf(f, p) : last.from === f.from ? say('ssh.lastPhone', { way: wayOf(f, p), ago: age(now - last.at) }) : say('ssh.lastFrom', { way: wayOf(f, p), ago: age(now - last.at), from: last.from }))}>
          <div className="card list">
            <SwitchRow lead={<Badge icon="enter" tint="green" />} title={say('ssh.maySign')} note={mine ? say('ssh.areSignedWithSo') : undefined} on={!!f && entryOf(f, p).open} disabled={!f?.on || mine || !p.canSignIn || busy !== null} busy={busy === 'user' || (root && busy === 'root')} onChange={(to) => void setEntry(name, to)} />
            {account && !account.known && <Row lead={<Badge icon="lock" tint="slate" />} title={say('ssh.showKeys')} note={say('ssh.onlyRootMaySee', { name })} onClick={() => void loadSsh(true)} />}
            {keys.map((k) => {
              const used = f!.signIns.findLast((s) => s.print === k.print)
              const phone = mac?.keys.some((m) => m.print === k.print)
              return (
                <Row key={k.print} lead={<Face print={k.print} />} title={<>{k.name || say('sshPeople.noName')}{phone && <span className="tag good">{say('https.thisPhone')}</span>}</>} note={`${k.kind}, ${used ? say('ssh.usedAgo', { ago: age(now - used.at) }) : say('ssh.notUsedLately')}`} end={<span className="next"><Icon name="dots" size={20} /></span>}
                  onClick={() => showActions({ title: k.name || say('kinds.oneKey'), note: k.print, lead: <Face print={k.print} />, items: [{ label: say('ssh.copyFingerprint'), icon: 'copy', run: () => copy(k.print) }, null, { label: say('ssh.remove'), icon: 'trash', bad: true, disabled: busy !== null, run: () => void removeKey(k, who) }] })} />
              )
            })}
            {p.canSignIn && <Row lead={<Badge icon="plus" tint="violet" />} title={say('sshPeople.addAKey')} note={say('ssh.computerOrAnotherPhone')} onClick={busy ? undefined : () => setSheet('key')} />}
          </div>
        </Group>
        <Group title={say('people.account')}>
          <div className="card list">
            {!mine && !root && <SwitchRow lead={<Badge icon="shield" tint="amber" />} title={say('people.administrator')} note={say('users.mayChangeEverythingDevice')} on={p.admin} busy={sent} onChange={() => void changeAdmin(p)} />}
            <Row lead={<Badge icon="key" tint="slate" />} title={say('ssh.changePassword')} end={<Next />} onClick={() => setSheet('password')} />
            {!mine && !root && <Row lead={<Badge icon="trash" tint="brick" />} title={say('ssh.deleteUser')} bad onClick={sent ? undefined : () => askToDelete(p)} />}
          </div>
        </Group>
      </Scroll>
      {sheet === 'key' && <NewKey who={who} onClose={() => setSheet(null)} />}
      {sheet === 'password' && <NewPassword name={name} onClose={() => setSheet(null)} />}
    </>
  )
}

/** The same key always has the same face, so a stranger on the list stands out. */
function Face({ print }: { print: string }) {
  const { hue, cells } = useMemo(() => faceOf(print), [print])
  return <svg className="face" viewBox="0 0 5 5" style={{ ['--hue' as string]: hue }} aria-hidden="true">{cells.map((on, i) => on && <rect key={i} x={i % 5} y={Math.floor(i / 5)} width="1.02" height="1.02" />)}</svg>
}

function NewKey({ who, onClose }: { who: string | null; onClose: () => void }) {
  const [text, setText] = useState('')
  const line = text.trim()
  return (
    <FormSheet title={who ? say('sshPeople.addKeyFor', { who }) : say('sshPeople.addAKey')} text={say('sshPeople.pasteKey')} button={say('sshPeople.addKey2')} off={!line} onClose={onClose}
      run={() => line.includes('PRIVATE KEY') ? say('sshPeople.privateHalfNeverGive') : line.includes('\n') ? say('ssh.oneKeyTimePlease') : !/^(ssh|ecdsa|sk)-\S+ \S+/.test(line) ? say('ssh.publicKeyStartsWith') : addKey(line, who).then((done) => (done ? null : say('people.notAdded')))}>
      <LongField label={say('ssh.publicKey')} value={text} onChange={setText} hint={say('sshPeople.sshEd25519AaaaName')} onPaste={() => void pasted().then(setText)} />
    </FormSheet>
  )
}
