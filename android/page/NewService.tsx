/** Makes a service of files, step by step, and changes one that is there. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { backend, toSshError } from '../../src/backend'
import { askToStart, openFor } from '../../src/firewall'
import { bytes } from '../../src/format'
import { loadPeople, usePeople } from '../../src/people'
import { PLACES, placesOf, toggled, whoIn, type Place } from '../../src/probe/firewall'
import { APPS_FOLDER, configOf, draftOf, idFor, movePort, newDraft, titleOf, wantedPorts, type Draft, type Parcel, type PortUse, type Runner, type Service } from '../../src/probe/services'
import { configFor, goTo, holderOf, installStoker, launch, leaveForm, madeName, openWeb, portsInUse, portTrouble, replaceFiles, saveChanges, stopSending, takeFiles, useServices, webAddress } from '../../src/services'
import { ask, tell, useApp } from '../../src/store'
import { Icon, type IconName } from '../../src/ui/icons'
import { useWall } from '../../src/ui/ServiceReach'
import { leavePage, open, useBack } from './nav'
import { Badge, Bar, buzz, Chips, copy, Empty, Field, Group, LongField, Next, Row, Scroll, Spinner, SwitchRow, TextButton } from './parts'
import { Log, useList } from './Services'

const SIGNS: Record<Place, IconName> = { home: 'home', tailscale: 'mesh', internet: 'network' }
const RUNNERS: { value: Runner; name: string; icon: IconName; note: string }[] = [
  { value: 'node', name: 'Node app', icon: 'node', note: 'JavaScript, with its node_modules' }, { value: 'program', name: 'Program', icon: 'program', note: 'Finished, from Rust, Go, C and others' },
]
const choose = (folder: boolean) => {
  useServices.setState({ looking: true })
  void backend.chooseFiles(folder).then(takeFiles).catch((e) => tell({ bad: true, text: toSshError(e).message })).finally(() => useServices.setState({ looking: false }))
}

// ---- the settings of a service

export function Setup({ draft: d, set, fixed = false, entries, needsFolder = false, children }: { draft: Draft; set: (part: Partial<Draft>) => void; fixed?: boolean; entries: Parcel['entries']; needsFolder?: boolean; children?: ReactNode }) {
  const people = usePeople((s) => s.people)
  const others = useServices((s) => s.list)?.services.map((s) => s.name).filter((n) => n !== madeName()) ?? []
  const [more, setMore] = useState(false)
  useEffect(() => void (fixed || loadPeople()), [fixed])
  const text = (name: 'name' | 'entry' | 'args' | 'dir' | 'memory') => ({ value: d[name], onChange: (t: string) => set({ [name]: t }) })
  const users = [...new Set([d.user, ...(people?.all.filter((p) => p.canSignIn || p.name === 'root').map((p) => p.name) ?? [])])]
  const fits = entries.filter((e) => e.runner === d.runner).slice(0, 6)
  return (
    <>
      <Group title="What runs">
        <div className="stack">
          <div className="ways" role="radiogroup" aria-label="Runs with">{RUNNERS.map((r) => (
            <button key={r.value} type="button" role="radio" aria-checked={d.runner === r.value} onClick={() => { buzz(6); set({ runner: r.value, ...(entries.length > 0 && { entry: entries.find((e) => e.runner === r.value && !e.problem)?.path ?? '' }) }) }}>
              <Badge icon={r.icon} tint={r.value === 'node' ? 'green' : 'amber'} /><b>{r.name}</b><small>{r.note}</small>
            </button>
          ))}</div>
          <Field label="Name" hint="My app" {...text('name')} />
          <Field label={d.runner === 'node' ? 'Start file, which Node runs' : 'Start file, the program itself'} hint={d.runner === 'node' ? 'server.js' : 'my-app'} {...text('entry')} />
          {fits.length > 1 && <div className="chips edge" aria-label="Files found">{fits.map((e) => <button key={e.path} type="button" aria-pressed={d.entry === e.path} onClick={() => set({ entry: e.path })}>{e.path}</button>)}</div>}
          {!fixed && needsFolder && <Field label="Folder on the Pi, where the files are" hint="/home/pi/my-app" {...text('dir')} />}
        </div>
      </Group>
      <Ports draft={d} set={set} service={d.id || (madeName() ?? '')} />
      {children}
      <Group title="How it runs">
        <div className="card list">
          <SwitchRow title="Start with the Pi" on={d.autostart} onChange={(autostart) => set({ autostart })} />
          <Row title="More settings" note="Variables, arguments, user, memory" end={<span className={more ? 'unfold on' : 'unfold'}><Next /></span>} onClick={() => setMore(!more)} />
        </div>
        {more && (
          <div className="stack inset">
            <LongField label="Variables, one on each line" value={d.env} onChange={(env) => set({ env })} hint={'NAME=value\nAPI_KEY=…'} rows={4} />
            <Field label="Arguments, at each start" hint="none" {...text('args')} />
            <div><p className="label">When it ends</p><Chips label="When it ends" value={d.restart} onChange={(restart) => set({ restart })} options={[{ value: 'always', name: 'Always start it again' }, { value: 'on-failure', name: 'If it failed' }, { value: 'never', name: 'Leave it' }]} /></div>
            <Field label="Memory limit in MB" kind="numeric" hint="none" {...text('memory')} />
            {!fixed && <div><p className="label">Runs as</p><Chips label="Runs as" value={d.user} onChange={(user) => set({ user })} options={users.map((u) => ({ value: u, name: u }))} />{d.user === 'root' && <p className="hint">root may do everything. Choose another user if you can.</p>}</div>}
            {!fixed && !needsFolder && <Field label="Folder on the Pi, empty for a new one" hint={`${APPS_FOLDER}/${d.id || madeName() || idFor(d.name || 'my-app', others)}`} {...text('dir')} />}
          </div>
        )}
      </Group>
    </>
  )
}

/** Asks the device a moment after the last key. Null while the answer is on its way, a text if there is none. */
function usePorts(ports: number[], name: string): PortUse[] | string | null {
  const version = useServices((s) => s.stoker?.version)
  const key = `${ports.join()} ${version}`
  const [answer, setAnswer] = useState<{ key: string; uses: PortUse[] | string }>({ key: '', uses: [] })
  useEffect(() => {
    let current = true
    const timer = setTimeout(() => void portsInUse(ports, name).then((uses) => current && setAnswer({ key, uses })), 400)
    return () => { current = false; clearTimeout(timer) }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for the ports
  }, [key, name])
  return answer.key === key ? answer.uses : null
}

/** The way from a visitor to the app, with a port at each end. */
function Ports({ draft: d, set, service }: { draft: Draft; set: (part: Partial<Draft>) => void; service: string }) {
  const own = Number(d.ports.split(/[\s,]+/).filter(Boolean)[0]) || 0
  const from = parseInt(d.forward) || 0
  const outside = from || own
  const wanted = wantedPorts(d)
  const answer = usePorts(wanted, service)
  const uses = typeof answer === 'string' ? null : answer
  const { stoker, doing } = useServices()
  const same = from > 0 && from === own
  const state = (port: number): ['' | 'bad' | 'good', string] => {
    if (same) return ['bad', 'Twice the same']
    if (!port || !wanted.includes(port)) return ['', '']
    if (!uses) return ['', answer === null ? 'Checking…' : 'Not checked']
    return uses.some((u) => u.port === port) ? ['bad', 'In use'] : ['good', 'Free']
  }
  const end = (label: string, value: string, hint: string, port: number, change: (t: string) => void) => {
    const [look, word] = state(port)
    return <div className={`port-end ${look}`}><Field label={label} kind="decimal" value={value} hint={hint} onChange={change} /><small role="status">{word || '\u00a0'}</small></div>
  }
  return (
    <Group title="How to reach it" note={outside ? undefined : 'Leave both empty if nobody has to. Your app gets its port as the variable PORT.'}>
      <div className="card port-way">
        {end('Visitors use port', d.forward, own ? String(own) : '80', from, (forward) => set({ forward }))}
        <i className={state(own)[0] === 'good' && (!from || state(from)[0] === 'good') ? 'port-pipe on' : 'port-pipe'} aria-hidden="true" />
        {end('Your app listens on', d.ports, '3000', own, (ports) => set({ ports }))}
      </div>
      {same && <p className="problem after-map">Your app itself listens on port {own}, so visitors reach it there. Leave the first field empty.<TextButton onClick={() => set({ forward: '' })}>Empty it</TextButton></p>}
      {typeof answer === 'string' && <p className="problem after-map">{answer}{stoker?.old && <TextButton busy={doing !== null} onClick={() => void installStoker()}>Update Stoker</TextButton>}</p>}
      {uses?.map((u) => <p key={u.port} className="problem after-map" role="alert">Port {u.port} is used by {holderOf(u)}.{u.free && <button type="button" className="soft" onClick={() => set(movePort(d, u.port, u.free!))}>Use {u.free}</button>}</p>)}
      {outside > 0 && outside < 65536 && <button type="button" className="row url" onClick={() => copy(webAddress(outside), 'Address copied')}><Icon name="network" size={20} /><span className="row-text"><b>{webAddress(outside).replace('http://', '')}</b></span><Icon name="copy" size={20} /></button>}
    </Group>
  )
}

/** Who may use the port, if the device has a firewall. */
function Reach({ port, inner, who, setWho, out, setOut }: { port: number; inner: number | null; who: Place[]; setWho: (to: Place[]) => void; out: boolean; setOut: (to: boolean) => void }) {
  const f = useWall()
  if (!f) return null
  if (!f.on) return port ? <Group title="Firewall"><div className="card list"><Row lead={<Badge icon="shield" tint="slate" />} title="It is off" note={`Everybody who gets as far as the Pi can use port ${port}`} end={<TextButton onClick={askToStart}>Turn on</TextButton>} /></div></Group> : null
  const places = placesOf(f)
  return (
    <Group title="Firewall" note={port ? `${whoIn(who, places)}.${inner !== null ? ` Port ${inner} behind it stays closed.` : ''}` : undefined}>
      <div className="card list">
        {port > 0 && places.map((p) => <SwitchRow key={p} lead={<Badge icon={SIGNS[p]} tint={who.includes(p) ? 'green' : 'slate'} />} title={PLACES[p].name} note={PLACES[p].who} on={who.includes(p)} onChange={(to) => setWho(toggled(who, p, to))} />)}
        {!f.noLimits && <SwitchRow lead={<Badge icon="leave" tint="blue" />} title="It may go out to the internet" note={out ? 'For updates, email or other services' : 'It only answers visitors and devices at home'} on={out} onChange={setOut} />}
      </div>
    </Group>
  )
}

function ParcelCard({ parcel, runner }: { parcel: Parcel; runner: Runner }) {
  const names = parcel.paths.map((p) => p.slice(p.lastIndexOf('/') + 1))
  const unfit = runner === 'program' ? parcel.entries.find((e) => e.runner === runner && e.problem) : undefined
  return (
    <>
      <div className="card list"><Row lead={<Badge icon={runner === 'node' ? 'node' : 'program'} tint={runner === 'node' ? 'green' : 'amber'} />} title={names.slice(0, 3).join(', ') + (names.length > 3 ? ` and ${names.length - 3} more` : '')} note={`${parcel.files} ${parcel.files === 1 ? 'file' : 'files'}, ${bytes(parcel.size)}`} /></div>
      {[...parcel.warnings, ...(unfit ? [`${unfit.path}: ${unfit.problem}`] : [])].map((w) => <p key={w} className="strip caution"><Icon name="warning" size={22} />{w}</p>)}
    </>
  )
}

const Picks = ({ looking }: { looking: boolean }) => looking ? <Spinner text="Looking through the files…" /> : (
  <div className="card list">
    <Row lead={<Badge icon="folder" tint="blue" />} title="A folder" note="A Node app, with its node_modules" end={<Next />} onClick={() => choose(true)} />
    <Row lead={<Badge icon="program" tint="amber" />} title="Files" note="A finished program can be a single file" end={<Next />} onClick={() => choose(false)} />
  </div>
)

// ---- a new one

const DOOR = 'Setting the firewall'
const WORK = ['Setting it up', 'Uploading', 'Starting', DOOR]
type Run = { state: 'busy'; text: string; part: number | null } | { state: 'failed'; why: string; log: string | null } | { state: 'done' }

export function NewServicePage() {
  useList()
  const { parcel, looking, place } = useServices()
  const user = useApp((s) => s.info!.user)
  const [draft, setDraft] = useState(() => newDraft(user))
  const [typed, setTyped] = useState(false)
  const [onPi, setOnPi] = useState(false)
  const [step, setStep] = useState<'files' | 'setup' | 'launch'>('files')
  const [problem, setProblem] = useState<string | null>(null)
  const [run, setRun] = useState<Run | null>(null)
  const [checking, setChecking] = useState(false)
  const [id, setId] = useState('')
  const [who, setWho] = useState<Place[]>(['home', 'tailscale'])
  const [out, setOut] = useState(true)
  const [held, setHeld] = useState(true)
  const wall = useWall()
  const began = useRef(false)
  const own = parseInt(draft.ports) || 0
  const outside = parseInt(draft.forward) || own
  const busy = run?.state === 'busy'
  useEffect(() => { goTo({ at: 'new' }) }, [])
  // leaveForm may ask first, and then says through the place that it is over.
  useEffect(() => {
    if (place.at === 'new') began.current = true
    else if (began.current) leavePage()
  }, [place])
  useBack(true, () => {
    if (busy) return tell({ text: 'One moment, it is still at work.' })
    if (run?.state === 'done') return goTo({ at: 'list' })
    if (step === 'launch') return setStep('setup')
    if (step === 'setup' && !madeName() && !parcel) return setStep('files')
    leaveForm()
  })
  useEffect(() => {
    if (!parcel) return
    const best = parcel.entries[0]
    setDraft((d) => ({ ...d, runner: best?.runner ?? d.runner, entry: best?.path ?? '', name: typed ? d.name : parcel.name }))
    setProblem(null)
    setOnPi(false)
    setStep('setup')
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only for new files
  }, [parcel])
  const change = (part: Partial<Draft>) => { setProblem(null); if ('name' in part) setTyped(true); setDraft((d) => ({ ...d, ...part })) }

  async function go() {
    const made = madeName()
    const config = configOf({ ...draft, id: made ?? '' }, useServices.getState().list?.services.map((s) => s.name))
    const entry = parcel?.entries.find((x) => x.path === draft.entry.trim())
    const wrong = typeof config === 'string' ? config : !parcel && !config.dir ? 'Fill in the folder on the Pi where the files are.' : (entry?.problem ?? null)
    setProblem(wrong)
    if (wrong || typeof config === 'string') return buzz(40)
    setChecking(true)
    const clash = await portTrouble(config)
    setChecking(false)
    if (clash) { setProblem(clash); buzz(40); return setStep('setup') }
    setId(config.name)
    setStep('launch')
    setRun({ state: 'busy', text: WORK[0]!, part: null })
    const why = await launch(config, parcel, (text, part) => setRun({ state: 'busy', text, part }))
    if (!why && wall?.on) {
      setRun({ state: 'busy', text: DOOR, part: null })
      setHeld(await openFor(config.name, [...(own && own !== outside ? [{ port: own, open: [] }] : []), ...(outside ? [{ port: outside, open: who }] : [])], placesOf(wall).filter((p) => out || p !== 'internet')))
    }
    buzz(why ? 40 : 18)
    setRun(why ? { state: 'failed', why, log: madeName() } : { state: 'done' })
  }

  const steps = (at: number) => <ol className="steps" aria-label={`Step ${at + 1} of 3`}>{['Files', 'Setup', 'Launch'].map((name, i) => <li key={name} className={i < at || run?.state === 'done' ? 'done' : ''} aria-current={i === at ? 'step' : undefined}><i />{name}</li>)}</ol>
  if (step === 'files') return (
    <>
      <Bar title="New service" />
      {steps(0)}
      <Scroll>
        <Empty icon="upload" title="Where is your app?" text="Nothing is built on the Pi, so bring it finished. A Node app brings its node_modules folder." />
        <Group title="On this phone"><Picks looking={looking} /></Group>
        <Group title="On the Pi already"><div className="card list"><Row lead={<Badge icon="board" tint="teal" />} title="Use a folder there" note="Its files stay where they are" end={<Next />} onClick={() => { setOnPi(true); setStep('setup') }} /></div></Group>
      </Scroll>
    </>
  )
  if (step === 'setup') return (
    <form className="contents" onSubmit={(e) => { e.preventDefault(); void go() }}>
      <Bar title="New service" />
      {steps(1)}
      <Scroll>
        {parcel && <ParcelCard parcel={parcel} runner={draft.runner} />}
        <Setup draft={draft} set={change} entries={parcel?.entries ?? []} needsFolder={onPi}><Reach port={outside < 65536 ? outside : 0} inner={own && own !== outside ? own : null} who={who} setWho={setWho} out={out} setOut={setOut} /></Setup>
      </Scroll>
      <footer className="thumb">{problem && <p className="problem" role="alert">{problem}</p>}<button className="strong wide" disabled={checking}>{checking ? <i className="spinner" /> : <Icon name="play" size={22} />}{checking ? 'Checking the ports…' : 'Launch'}</button></footer>
    </form>
  )
  const port = outside
  return (
    <>
      <Bar title={draft.name} />
      {steps(2)}
      {run?.state === 'failed' ? (
        <>
          <div className="service-head"><p className="problem" role="alert"><b>It does not run yet</b>{run.why}</p></div>
          {run.log ? <Log service={{ name: run.log, mine: draft.user === user }} /> : <Scroll>{null}</Scroll>}
          <footer className="thumb two"><button className="soft" onClick={() => setStep('setup')}>Change the setup</button><button className="strong" onClick={() => void go()}>Try again</button></footer>
        </>
      ) : run?.state === 'done' ? (
        <>
          <Scroll>
            <section className="hero green"><span className="disc"><Icon name="check" size={44} /></span><h2>{draft.name} is running</h2><p>{draft.autostart ? 'Stoker keeps it running and starts it together with the Pi.' : 'Stoker keeps it running.'}</p></section>
            {port > 0 && <div className="card list"><Row lead={<Badge icon="network" tint="blue" />} title={webAddress(port).replace('http://', '')} note="Tap to open it" end={<Next />} onClick={() => openWeb(port)} />{wall?.on && <Row lead={<Badge icon="shield" tint={held ? 'green' : 'brick'} />} title={held ? whoIn(who, placesOf(wall)) : 'The firewall did not change'} note={held ? undefined : 'Open the port on the Firewall page'} />}</div>}
          </Scroll>
          <footer className="thumb"><button className="strong wide" onClick={() => { goTo({ at: 'list' }); setTimeout(() => open({ is: 'service', name: id }, 'services')) }}>Show the service</button></footer>
        </>
      ) : (
        <>
          <Scroll>
            <section className="hero amber"><span className="disc busy"><Icon name="upload" size={40} /></span><h2>Launching {draft.name}</h2></section>
            <ul className="card work-list">{WORK.filter((w) => (parcel || w !== 'Uploading') && (w !== DOOR || wall?.on)).map((name, i, all) => {
              const at = run ? all.indexOf(run.text) : 0
              const part = run?.state === 'busy' && i === at ? run.part : null
              return <li key={name} className={i < at ? 'done' : i === at ? 'now' : ''}><i>{i < at ? <Icon name="check" size={18} /> : i === at && <span className="spinner" />}</i><span>{name}{part !== null && <small>{Math.round(part * 100)}%</small>}</span>{part !== null && <span className="meter"><i style={{ width: `${part * 100}%` }} /></span>}</li>
            })}</ul>
          </Scroll>
          {run?.state === 'busy' && run.text === 'Uploading' && <footer className="thumb"><button className="soft wide" onClick={stopSending}>Stop</button></footer>}
        </>
      )}
    </>
  )
}

// ---- one that is there

const useOne = (name: string) => { useList(); return useServices((s) => s.list?.services.find((x) => x.name === name)) }

export function ServiceSettings({ name }: { name: string }) {
  const s = useOne(name)
  return s ? <Settings service={s} /> : <><Bar title="Settings" /><Spinner text="Reading the service…" /></>
}

function Settings({ service: s }: { service: Service }) {
  const [draft, setDraft] = useState<Draft | null>(null)
  const [before, setBefore] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (draft) return
    let mine = true
    configFor(s).then((c) => { if (mine) { setDraft(draftOf(c)); setBefore(JSON.stringify(draftOf(c))) } }, (e) => mine && setProblem(toSshError(e).message))
    return () => void (mine = false)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once: a new list every two seconds must not undo what you type
  }, [s.name])
  const same = !draft || JSON.stringify(draft) === before
  useBack(!same, () => ask({ title: 'Drop your changes?', text: `The settings of ${titleOf(s)} stay as they were.`, answers: [{ label: 'Go back' }, { label: "Don't save", run: leavePage }] }))
  async function save(restart: boolean) {
    const config = configOf(draft!)
    if (typeof config === 'string') { buzz(40); return setProblem(config) }
    setBusy(true)
    // Saved for later, a port may still be in use now.
    const wrong = (restart && (await portTrouble(config))) || (await saveChanges(s, config, restart))
    setBusy(false)
    setProblem(wrong)
    if (wrong) return buzz(40)
    setBefore(JSON.stringify(draft))
    leavePage()
  }
  const onlyName = !same && JSON.stringify({ ...draft, name: (JSON.parse(before) as Draft).name }) === before
  return (
    <form className="contents" onSubmit={(e) => { e.preventDefault(); void save(!onlyName) }}>
      <Bar title="Settings" note={titleOf(s)} />
      <Scroll>{draft ? <Setup draft={draft} set={(part) => { setProblem(null); setDraft({ ...draft, ...part }) }} fixed entries={[]} /> : !problem && <Spinner text="Reading the settings…" />}{!draft && problem && <p className="problem">{problem}</p>}</Scroll>
      {draft && !same && (
        <footer className={onlyName ? 'thumb' : 'thumb two wraps'}>
          {problem && <p className="problem" role="alert">{problem}</p>}
          {!onlyName && <button type="button" className="soft" disabled={busy} onClick={() => void save(false)}>For later</button>}
          <button className={onlyName ? 'strong wide' : 'strong'} disabled={busy}>{busy && <i className="spinner" />}{onlyName ? 'Save' : s.pid === null ? 'Save, start' : 'Save, restart'}</button>
        </footer>
      )}
    </form>
  )
}

/** Sends a new version of the files. The old ones go to the Trash. */
export function NewVersion({ name }: { name: string }) {
  const s = useOne(name)
  const { parcel, looking } = useServices()
  const [run, setRun] = useState<{ text: string; part: number | null } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => { goTo({ at: 'service', name }) }, [name])
  useBack(true, () => { if (run) return tell({ text: 'One moment, it is still at work.' }); goTo({ at: 'list' }); leavePage() })
  if (!s) return <><Bar title="New version" /><Spinner text="Reading the service…" /></>
  async function go() {
    setProblem(null)
    setRun({ text: 'Uploading', part: 0 })
    const wrong = await replaceFiles(s!, parcel!, (text, part) => setRun({ text, part }))
    setRun(null)
    if (wrong) { buzz(40); return setProblem(wrong) }
    goTo({ at: 'list' })
    tell({ text: `${titleOf(s!)} has its new version.` })
    leavePage()
  }
  return (
    <>
      <Bar title="New version" note={titleOf(s)} />
      <Scroll>
        <p className="lead"><small>Files with the same name go to the Trash, the others stay. Then the service starts again.</small></p>
        {problem && <p className="problem" role="alert">{problem}</p>}
        {parcel && <ParcelCard parcel={parcel} runner={s.runner} />}
        {run ? <div className="card work-list one" role="status"><span>{run.text}…{run.part !== null && <small>{Math.round(run.part * 100)}%</small>}</span>{run.part !== null && <span className="meter"><i style={{ width: `${run.part * 100}%` }} /></span>}</div> : <Group title={parcel ? 'Or choose others' : 'From this phone'}><Picks looking={looking} /></Group>}
      </Scroll>
      {parcel && <footer className="thumb">{run ? <button className="soft wide" disabled={run.text !== 'Uploading'} onClick={stopSending}>Stop</button> : <button className="strong wide" onClick={() => void go()}><Icon name="upload" size={22} />Send and restart</button>}</footer>}
    </>
  )
}
