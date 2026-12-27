/** Who may sign in to the device, and how. And everybody with an account on it. */
import { useEffect, useMemo, useState } from 'react'
import { age } from '../../src/format'
import { refused } from '../../src/guard'
import { deviceNow } from '../../src/manager'
import { addPerson, askToDelete, changePassword, loadPeople, usePeople } from '../../src/people'
import { entryOf, faceOf, knocksOf, portProblem, strengthOf, type RootWay, type SshFacts } from '../../src/probe/ssh'
import { nameProblem, suggestName, type Person } from '../../src/probe/users'
import { addKey, loadMacKeys, loadSsh, removeKey, setEntry, setMarks, setPasswords, setPort, setRoot, setUpMacKey, turnOff, turnOn, useSsh } from '../../src/remoteLogin'
import { switchUser, useApp } from '../../src/store'
import { Avatar } from '../../src/ui/Avatar'
import { BoardView } from '../../src/ui/BoardView'
import { Icon } from '../../src/ui/icons'
import { changeAdmin } from './careful'
import { back, open, showTab } from './nav'
import { Badge, Bar, copy, Field, FormSheet, Group, LongField, Next, PasswordField, Row, Scroll, showActions, Spinner, SwitchRow, Trial } from './parts'
import { pasted } from './phone'
import { addShell } from './Terminal'

const WORDS = ['Easy to break in', 'Could be safer', 'Good, one step left', 'As safe as it gets']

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
  const rootWay = () => showActions({ title: 'Root signs in', note: 'Root may do everything on the device', items: ([['no', 'Never', 'lock'], ['key', 'With a key', 'key'], ['yes', 'With a key or the password', 'warning']] as const).map(([to, label, icon]) => ({ label, icon, note: f!.root === to ? 'As it is now' : undefined, disabled: f!.root === to, run: () => void setRoot(to as RootWay) })) })
  const power = () => showActions({ title: 'Turn SSH off', note: 'Then nobody gets in, not even Pi Remote', items: [
    { label: 'Until a restart', icon: 'power', bad: true, run: () => void turnOff(false) }, { label: 'For good', icon: 'power', bad: true, run: () => void turnOff(true) },
  ] })
  return (
    <>
      <Bar title="SSH" note={!f ? 'Reading…' : f.on ? `On, port ${f.port}` : 'Off'} />
      <Scroll onRefresh={() => Promise.all([loadSsh(), loadPeople()])}>
        {problem && <p className="problem" role="alert">{problem}</p>}
        {!f ? !problem && <Spinner text="Looking at who may sign in…" /> : (
          <>
            <Tube f={f} works={mac ? mac.works : null} />
            <Trial until={until} text="Checking that this phone still gets in…" />
            {!f.on && <div className="problem"><b>You are still inside. New connections are not possible.</b>{f.boots ? 'SSH comes back with the next restart of the Pi.' : 'It stays off after a restart too.'}<button className="soft" disabled={busy === 'power'} onClick={() => void turnOn()}>{busy === 'power' && <i className="spinner" />}Turn SSH on</button></div>}
            {f.hidden.length > 0 && <div className="strip"><p>Only root may read some of the settings, so these may not be right.</p><button className="soft" onClick={() => void loadSsh(true)}>Read them</button></div>}
            <Group title="Ways in">
              <div className="card list">
                <Row lead={<Badge icon="key" tint="green" />} title="With a key" note={works ? 'This phone shows its key by itself' : 'Safer, and nobody has to type anything'} onClick={works || off ? undefined : () => void setUpMacKey()} end={busy === 'key' ? <i className="spinner" /> : works ? <span className="tag good">Ready</span> : <span className="tag">Set up</span>} />
                <SwitchRow lead={<Badge icon="edit" tint="amber" />} title="With a password" note={f.passwords ? (works ? 'You have a key, so you can turn this off' : 'The only way in for now') : 'Off. Only keys open the Pi'} on={f.passwords} disabled={off} busy={busy === 'passwords'} onChange={(to) => void setPasswords(to)} />
                <Row lead={<Badge icon="person" tint="brick" />} title="As root" note={f.root === 'no' ? 'Never' : f.root === 'key' ? 'With a key of its own only' : 'With its password. Better change that'} onClick={off || user === 'root' ? undefined : rootWay} end={busy === 'root' ? <i className="spinner" /> : <Next />} />
                <Row lead={<Badge icon="enter" tint="blue" />} title={`Port ${f.port}`} note={f.bySocket ? "ssh.socket opens it, so it can't change here" : f.port === 22 ? 'The usual one' : `In a terminal: ssh -p ${f.port}`} onClick={off || f.bySocket ? undefined : () => setMoving(true)} end={busy === 'port' ? <i className="spinner" /> : !f.bySocket && <Next />} />
                <SwitchRow lead={<Badge icon="wifi" tint="teal" />} title="Works on every Wi-Fi" note={f.marks ? 'Some Wi-Fi loses a part of what SSH sends' : 'SSH sends plain packets, which get through everywhere'} on={!f.marks} disabled={off} busy={busy === 'marks'} onChange={(to) => void setMarks(!to)} />
              </div>
            </Group>
            <Group title="People" note="Who may sign in, and with what">
              <div className="card list">{people ? people.all.map((p) => <One key={p.name} p={p} f={f} />) : <Spinner text="Reading who has an account…" />}</div>
            </Group>
            <Came f={f} />
            {f.on && <div className="group"><div className="card list"><Row lead={<Badge icon="power" tint="brick" />} title="Turn SSH off" note="Then nobody gets in, not even this app" bad onClick={off ? undefined : power} /></div></div>}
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
    <FormSheet title="Port of SSH" text="Another port keeps simple programs away. Everybody who signs in then needs this number." button="Move SSH" onClose={onClose} run={() => portProblem(text, now) ?? void setPort(Number(text))}>
      <Field label="New port" value={text} onChange={(t) => setText(t.replace(/\D/g, '').slice(0, 5))} kind="numeric" focus />
    </FormSheet>
  )
}

function Tube({ f, works }: { f: SshFacts; works: boolean | null }) {
  const model = useApp((s) => s.info!.model)
  const strength = strengthOf(f, works ?? false)
  const checks: [boolean | null, string, string][] = [
    [works, 'This phone has a key', 'This phone has no key yet'], [!f.passwords, 'Nobody can guess a password', 'Anybody can try passwords'], [f.root !== 'yes', 'Root has no password to guess', 'Root can sign in with a password'],
  ]
  return (
    <section className={`hero tube is-${f.on ? strength : 'off'}`}>
      <div className="tube-way" aria-hidden="true">
        <span className="tube-end"><Icon name="phone" size={40} /></span>
        <span className="tube-pipe">{f.on && [0, 1, 2, 3].map((n) => <i key={n} className={n % 2 ? 'to' : 'from'} style={{ animationDelay: `${n * -.8}s` }} />)}<em key={String(f.on)}><Icon name={!f.on ? 'power' : works ? 'key' : 'lock'} size={24} /></em></span>
        <span className="tube-end board"><BoardView model={model} /></span>
      </div>
      <h2>{!f.on ? 'SSH is off' : works === null ? 'Trying the key of this phone…' : WORDS[strength]}</h2>
      {f.on && <span className="steps" role="img" aria-label={`${strength} of 3`}>{[1, 2, 3].map((n) => <i key={n} className={n <= strength ? 'lit' : ''} style={{ transitionDelay: `${n * 90}ms` }} />)}</span>}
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
      <Group title="Got in" note="In the last 7 days">
        <div className="card list">
          {good.map((s) => <Row key={`${s.user} ${s.from}`} lead={<span className="row-sign good"><Icon name="check" size={20} /></span>} title={s.from === f.from ? 'This phone' : s.from} note={`As ${s.user}, ${s.how === 'publickey' ? 'with a key' : 'with a password'}`} end={<small>{age(now - s.at)}</small>} />)}
          {!good.length && <Row title="The log says nothing about it" />}
        </div>
      </Group>
      <Group title="Turned away" note={tries > 20 && f.passwords ? 'Somebody is guessing passwords. Turn them off, and it leads nowhere.' : undefined}>
        <div className="card list">
          {knocks.slice(0, 4).map((k) => <Row key={k.from} lead={<span className="row-sign bad"><Icon name="close" size={18} /></span>} title={k.from} note={`Tried ${k.names.slice(0, 3).join(', ')}${k.names.length > 3 ? '…' : ''}`} end={<b>{k.tries}×</b>} />)}
          {!tries && <Row title="Nobody tried in vain" />}
        </div>
      </Group>
    </>
  )
}

/** With what somebody gets in, in a few words. */
function wayOf(f: SshFacts, p: Person): string {
  const way = entryOf(f, p)
  if (!p.canSignIn) return "Has no shell, so can't sign in"
  if (!way.open) return 'Kept out'
  if (way.key) return way.password ? 'With a key or the password' : 'With a key only'
  if (way.password) return way.known ? 'With the password' : 'With the password, perhaps also a key'
  return !way.known ? 'With a key, if there is one' : p.name === 'root' ? "Has no key, so can't get in" : f.passwords ? 'Has neither a key nor a password' : 'Has no key, and passwords are off'
}

const One = ({ p, f }: { p: Person; f: SshFacts | null }) => {
  const me = useApp((s) => s.info!.user)
  const waiting = usePeople((s) => s.waiting.has(p.name))
  return (
    <Row lead={<Avatar name={p.name} about={p.name === 'root' ? '' : p.about} size={44} />} title={<>{p.name}{p.name === me && <span className="tag">You</span>}</>}
      note={f ? wayOf(f, p) : p.name === 'root' ? 'May do everything' : [p.about, p.admin && 'administrator', p.programs > 0 && `${p.programs} ${p.programs === 1 ? 'program' : 'programs'} running`].filter(Boolean).join(', ') || 'User'}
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
      <Bar title="Users" note={people ? `${people.all.length - 1} ${people.all.length === 2 ? 'person has' : 'people have'} an account` : undefined} />
      <Scroll onRefresh={loadPeople}>
        {problem && <p className="problem" role="alert">{problem}</p>}
        {!people && reading && <Spinner text="Reading who has an account…" />}
        {people && <div className="card list">{people.all.map((p) => <One key={p.name} p={p} f={null} />)}</div>}
      </Scroll>
      {people?.canChange && <button className="fab wide" onClick={() => setAdding(true)}><Icon name="plus" size={26} />New user</button>}
      {adding && <NewUser onClose={() => setAdding(false)} />}
    </>
  )
}

const notSame = (password: string, again: string) => (!password ? 'Type a password.' : password !== again ? 'The two passwords are not the same.' : null)

function NewUser({ onClose }: { onClose: () => void }) {
  const people = usePeople((s) => s.people)
  const [about, setAbout] = useState('')
  const [typed, setTyped] = useState<string | null>(null)
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [admin, setAdmin] = useState(false)
  const name = typed ?? suggestName(about)
  return (
    <FormSheet title="New user" button="Add user" onClose={onClose} run={() => nameProblem(name, people) ?? notSame(password, again) ?? (/[:,]/.test(about) ? "The full name can't contain : or ," : addPerson({ name, about: about.trim(), password, admin }))}>
      <Field label="Full name" value={about} onChange={setAbout} focus />
      <Field label="User name" value={name} onChange={setTyped} />
      <PasswordField value={password} onChange={setPassword} />
      <PasswordField label="Password again" value={again} onChange={setAgain} />
      <div className="card list"><SwitchRow title="Administrator" note="May change everything on the device" on={admin} onChange={setAdmin} /></div>
    </FormSheet>
  )
}

function NewPassword({ name, onClose }: { name: string; onClose: () => void }) {
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  return (
    <FormSheet title={`New password for ${name}`} button="Change" onClose={onClose} run={() => notSame(password, again) ?? changePassword(name, password)}>
      <PasswordField value={password} onChange={setPassword} focus />
      <PasswordField label="Password again" value={again} onChange={setAgain} />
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
  if (!p) return <><Bar title={name} /><Spinner text="Reading…" /></>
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
          <p className="tags">{[mine && 'You', p.admin && !root && 'Administrator', root && 'May do everything', !mine && p.signedIn && 'In use now', !p.canSignIn && "Can't sign in", p.programs > 0 && `${p.programs} ${p.programs === 1 ? 'program' : 'programs'} running`].filter(Boolean).map((t) => <span key={String(t)}>{t}</span>)}</p></section>
        <Trial until={until} text="Checking that this phone still gets in…" />
        <div className="card list">
          {name === as ? <Row lead={<Badge icon="check" tint="green" />} title={`You use the app as ${name}`} note="Files, Trash and Terminal are theirs" /> : <Row lead={<Badge icon="person" tint="teal" />} title={`Use the app as ${name}`} note="Their files, Trash and Terminal" end={switching ? <i className="spinner" /> : <Next />} onClick={switching ? undefined : () => void switchUser(name)} />}
          <Row lead={<Badge icon="folder" tint="blue" />} title="Home folder" note={p.home} end={<Next />} onClick={() => open({ is: 'folder', path: p.home, as: who }, 'files')} />
          {p.canSignIn && <Row lead={<Badge icon="log" tint="slate" />} title={`Terminal as ${name}`} end={<Next />} onClick={() => { addShell(who); showTab('terminal') }} />}
        </div>
        <Group title="Signing in over SSH" note={f && `${wayOf(f, p)}${last ? `. Last ${age(now - last.at)}, from ${last.from === f.from ? 'this phone' : last.from}` : ''}`}>
          <div className="card list">
            <SwitchRow lead={<Badge icon="enter" tint="green" />} title="May sign in" note={mine ? "You are signed in with it, so you can't keep it out" : undefined} on={!!f && entryOf(f, p).open} disabled={!f?.on || mine || !p.canSignIn || busy !== null} busy={busy === 'user' || (root && busy === 'root')} onChange={(to) => void setEntry(name, to)} />
            {account && !account.known && <Row lead={<Badge icon="lock" tint="slate" />} title="Show the keys" note={`Only root may see the keys of ${name}`} onClick={() => void loadSsh(true)} />}
            {keys.map((k) => {
              const used = f!.signIns.findLast((s) => s.print === k.print)
              const phone = mac?.keys.some((m) => m.print === k.print)
              return (
                <Row key={k.print} lead={<Face print={k.print} />} title={<>{k.name || 'No name'}{phone && <span className="tag good">This phone</span>}</>} note={`${k.kind}, ${used ? `used ${age(now - used.at)}` : 'not used lately'}`} end={<span className="next"><Icon name="dots" size={20} /></span>}
                  onClick={() => showActions({ title: k.name || 'Key', note: k.print, lead: <Face print={k.print} />, items: [{ label: 'Copy its fingerprint', icon: 'copy', run: () => copy(k.print) }, null, { label: 'Remove', icon: 'trash', bad: true, disabled: busy !== null, run: () => void removeKey(k, who) }] })} />
              )
            })}
            {p.canSignIn && <Row lead={<Badge icon="plus" tint="violet" />} title="Add a key" note="Of a computer or another phone" onClick={busy ? undefined : () => setSheet('key')} />}
          </div>
        </Group>
        <Group title="Account">
          <div className="card list">
            {!mine && !root && <SwitchRow lead={<Badge icon="shield" tint="amber" />} title="Administrator" note="May change everything on the device" on={p.admin} busy={sent} onChange={() => void changeAdmin(p)} />}
            <Row lead={<Badge icon="key" tint="slate" />} title="Change the password" end={<Next />} onClick={() => setSheet('password')} />
            {!mine && !root && <Row lead={<Badge icon="trash" tint="brick" />} title="Delete this user" bad onClick={sent ? undefined : () => askToDelete(p)} />}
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
    <FormSheet title={`Add a key${who ? ` for ${who}` : ''}`} text="Paste the public key of the computer or phone that should get in. On a computer it is in a file such as ~/.ssh/id_ed25519.pub." button="Add key" off={!line} onClose={onClose}
      run={() => line.includes('PRIVATE KEY') ? 'This is the private half. Never give it to anybody. Take the file that ends with .pub.' : line.includes('\n') ? 'One key at a time, please.' : !/^(ssh|ecdsa|sk)-\S+ \S+/.test(line) ? 'A public key starts with ssh-ed25519 or ssh-rsa.' : addKey(line, who).then((done) => (done ? null : 'Not added.'))}>
      <LongField label="Public key" value={text} onChange={setText} hint="ssh-ed25519 AAAA… name" onPaste={() => void pasted().then(setText)} />
    </FormSheet>
  )
}
