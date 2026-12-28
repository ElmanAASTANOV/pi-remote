import { useEffect, useId, useRef, useState, type ClipboardEvent, type ReactNode } from 'react'
import { openFor } from '../firewall'
import { addFlue, knowsFlue, loadFlue, openSite, unlock, useFlue } from '../flue'
import { bytes } from '../format'
import { loadPeople, usePeople } from '../people'
import { placesOf, whoIn, type Place } from '../probe/firewall'
import { hostTrouble, urlOf, waysTo } from '../probe/flue'
import { APPS_FOLDER, configOf, idFor, movePort, newDraft, readEnv, wantedPorts, writeEnv, type Draft, type Parcel, type PortUse, type Runner } from '../probe/services'
import { chooseFiles, goTo, holderOf, installStoker, launch, leaveForm, madeName, portsInUse, portTrouble, openUrl, stopSending, THROUGH, useServices, webAddress, webHost } from '../services'
import { useApp } from '../store'
import { Icon } from './icons'
import { Copies } from './ServiceCopies'
import { boxed, Wires, type Wire } from './FlueWires'
import { AskReach, useWall } from './ServiceReach'
import { FlueSign } from './FlueSign'
import { LiveLog, RUNNERS, RunnerTile } from './ServiceParts'
import { Copy, Meter, Switch } from './settings/parts'

const plain = { autoComplete: 'off', autoCapitalize: 'off', autoCorrect: 'off', spellCheck: false } as const

/** What was chosen on this Mac, and what of it may give trouble. */
export function ParcelView({ parcel, runner, children }: { parcel: Parcel; runner: Runner; children?: ReactNode }) {
  const names = parcel.paths.map((p) => p.slice(p.lastIndexOf('/') + 1))
  const unfit = runner === 'program' ? parcel.entries.find((e) => e.runner === runner && e.problem) : undefined
  return (
    <div className="sm-parcel">
      <div>
        <RunnerTile runner={runner} size={40} />
        <p><b>{names.slice(0, 4).join(', ')}{names.length > 4 && ` and ${names.length - 4} more`}</b><small>{parcel.files} {parcel.files === 1 ? 'file' : 'files'}, {bytes(parcel.size)}</small></p>
        {children}
      </div>
      {[...parcel.warnings, ...(unfit ? [`${unfit.path}: ${unfit.problem}`] : [])].map((w) => <p key={w} className="sm-caution"><Icon name="warning" size={16} />{w}</p>)}
    </div>
  )
}

export const Sending = ({ text, part }: { text: string; part: number | null }) => (
  <div className="sm-sending" role="status"><span>{text}…{part !== null && ` ${Math.round(part * 100)}%`}</span>{part !== null && <Meter part={part} label={text} />}</div>
)

const Row = ({ name, hint, children }: { name: string; hint?: ReactNode; children: ReactNode }) => (
  <label className="sm-row"><span>{name}{hint && <small>{hint}</small>}</span>{children}</label>
)

const RUNNER_NOTES: Record<Runner, string> = { node: 'JavaScript, with its node_modules', program: 'Finished, from Rust, Go, C and others' }

/** All settings of a service, in groups. `fixed` leaves out what can't change once it is there. */
export function Cards({ draft: d, set, fixed = false, entries, needsFolder = false, host = '', children }: { draft: Draft; host?: string; set: (part: Partial<Draft>) => void; children?: ReactNode; fixed?: boolean; entries: Parcel['entries']; needsFolder?: boolean }) {
  const people = usePeople((s) => s.people)
  const id = useId()
  useEffect(() => void (fixed || loadPeople()), [fixed])
  const text = (name: keyof Draft, hint = '') => ({ className: 'sm-field', name, value: String(d[name]), placeholder: hint, onChange: (e: { target: { value: string } }) => set({ [name]: e.target.value }), ...plain })
  const users = [...new Set([d.user, ...(people?.all.filter((p) => p.canSignIn || p.name === 'root').map((p) => p.name) ?? [])])]
  const others = useServices((s) => s.list)?.services.map((s) => s.name).filter((n) => n !== madeName()) ?? []
  const folder = `${APPS_FOLDER}/${d.id || madeName() || idFor(d.name || 'my-app', others)}`
  return (
    <>
      <section className="sm-card">
        <h3>What runs</h3>
        <div className="sm-runners" role="radiogroup" aria-label="Runs with">
          {(['node', 'program'] as const).map((r) => (
            <button key={r} type="button" role="radio" aria-checked={d.runner === r}
              onClick={() => set({ runner: r, ...(entries.length > 0 && { entry: entries.find((e) => e.runner === r && !e.problem)?.path ?? '' }) })}>
              <RunnerTile runner={r} size={34} /><span><b>{RUNNERS[r].name}</b><small>{RUNNER_NOTES[r]}</small></span><Icon name="check" size={16} />
            </button>
          ))}
        </div>
        <Row name="Name" hint="Any name you like"><input {...text('name', 'My app')} maxLength={60} /></Row>
        <Row name="Start file" hint={d.runner === 'node' ? 'The file that Node runs' : 'The program itself'}>
          <input {...text('entry', d.runner === 'node' ? 'server.js' : 'my-app')} list={id} />
          <datalist id={id}>{entries.filter((e) => e.runner === d.runner).map((e) => <option key={e.path} value={e.path} />)}</datalist>
        </Row>
        <Row name="Arguments" hint="Your app gets them at each start"><input {...text('args', 'none')} /></Row>
        {!fixed && needsFolder && <Row name="Folder on the Pi" hint="Where the files are"><input {...text('dir', '/home/pi/my-app')} /></Row>}
      </section>
      <section className="sm-card">
        <h3>How to reach it</h3>
        <Ports draft={d} set={set} text={text} service={d.id || (madeName() ?? '')} host={host} />
        {knowsFlue() && <Copies draft={d} set={set} />}
        {children}
      </section>
      <section className="sm-card">
        <h3>Variables</h3>
        <Variables env={d.env} set={(env) => set({ env })} />
      </section>
      <section className="sm-card">
        <h3>How it runs</h3>
        {!fixed && <Row name="User" hint={d.user === 'root' ? 'Root may do everything. Choose another user if you can.' : 'It can do what this user can'}><select className="sm-field" value={d.user} onChange={(e) => set({ user: e.target.value })}>{users.map((u) => <option key={u}>{u}</option>)}</select></Row>}
        <Row name="When it ends"><select className="sm-field" value={d.restart} onChange={(e) => set({ restart: e.target.value as Draft['restart'] })}>
          <option value="always">Always start it again</option><option value="on-failure">Start it again if it failed</option><option value="never">Leave it stopped</option>
        </select></Row>
        <Row name="Memory limit" hint="In MB. Above it, the service starts again"><input {...text('memory', 'none')} inputMode="numeric" /></Row>
        {!fixed && !needsFolder && <Row name="Folder on the Pi" hint="Empty for a new one"><input {...text('dir', folder)} /></Row>}
        <div className="sm-row"><span>Start with the Pi</span><Switch on={d.autostart} label="Start with the Pi" onChange={(autostart) => set({ autostart })} /></div>
      </section>
    </>
  )
}

const TYPING = 350

/** Asks the device about the ports in the form, a moment after the last key. Null while the answer is on its way, a text if there is none. */
function usePorts(ports: number[], name: string): PortUse[] | string | null {
  const version = useServices((s) => s.stoker?.version)
  const key = `${ports.join()} ${version}`
  const [answer, setAnswer] = useState<{ key: string; uses: PortUse[] | string }>({ key: '', uses: [] })
  useEffect(() => {
    let current = true
    const timer = setTimeout(() => void portsInUse(ports, name).then((uses) => current && setAnswer({ key, uses })), TYPING)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [key, name])
  return answer.key === key ? answer.uses : null
}

/** Draws the way from visitors to the app and all its copies, with the ports on it, and says if somebody else has one of them. */
function Ports({ draft: d, set, text, service, host }: { host: string; draft: Draft; set: (part: Partial<Draft>) => void; text: (name: keyof Draft, hint?: string) => object; service: string }) {
  const own = Number(d.ports.split(/[\s,]+/).filter(Boolean)[0])
  const from = parseInt(d.forward)
  const outside = from || own
  const wanted = wantedPorts(d)
  const answer = usePorts(wanted, service)
  const uses = typeof answer === 'string' ? null : answer
  const { stoker, doing } = useServices()
  const { flue, settings, locked, doing: adding } = useFlue()
  useEffect(() => { if (knowsFlue()) void loadFlue() }, [])
  // Stoker went on passing visitors on where nobody added Flue. Only a new port needs it.
  const [had] = useState(d.forward)
  const many = knowsFlue() && d.times > 1
  const missing = knowsFlue() && flue && !flue.version && ((d.forward !== had && from > 0 && from !== own) || many)
  const copies = many ? Array.from({ length: d.times - 1 }, (_, i) => d.copies.filter((p) => p !== own)[i] ?? null) : []
  const ways = settings && own ? waysTo(settings, [own, ...d.copies]).flatMap((w) => (w.at === 'site' ? [w.site] : [])) : []
  // One that is only typed so far has no settings to open.
  const names = new Map<string, { safe: boolean; url: string; there: boolean }>()
  for (const s of ways) if (s.host !== '*') names.set(s.host, { safe: !!s.certificate, url: urlOf(settings!, s, webHost()), there: true })
  if (host && !names.has(host)) names.set(host, { safe: false, url: settings ? urlOf(settings, { host }, webHost()) : `http://${host}`, there: false })
  const shown = [...names].slice(0, 4)
  const led = many || !!missing || (!!flue?.version && ((from > 0 && from !== own) || names.size > 0))
  // The same port in and out is the app itself. Only copies need one port for visitors and others for themselves.
  const direct = !from || from === own
  const same = many && from > 0 && from === own
  const news = useRef<HTMLDivElement>(null)
  const clash = same || !!answer?.length
  // The bar with the buttons would cover it in a low window.
  useEffect(() => { if (clash) news.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [clash])
  const state = (port: number) => {
    if (same && port === own) return ['bad', 'Twice the same']
    if (!wanted.includes(port)) return ['', !port && names.size ? 'Only by name' : '']
    if (!uses) return ['', answer === null ? 'Checking…' : 'Not checked']
    return uses.some((u) => u.port === port) ? ['bad', 'In use'] : ['on', 'Free']
  }
  const box = (name: 'forward' | 'ports', title: string, hint: string, label: string, port: number) => {
    const [look, word] = state(port)
    return <label className={look}><span>{title}</span><input {...text(name, hint)} aria-label={label} aria-invalid={look === 'bad'} /><small>{word || '\u00a0'}</small></label>
  }
  // Whoever comes by name needs no port of its own.
  const wire = (port: number): Wire => (!port ? (names.size ? 'none' : 'off') : state(port)[0] === 'bad' ? 'dead' : 'on')
  const front = from > 0 || names.size > 0
  const into = (port: number | null): Wire => (port && state(port)[0] === 'bad' ? 'dead' : front ? 'on' : 'off')
  const clear = [from || own, own].every((p) => state(p)[0] === 'on')
  return (
    <>
      <div className={led ? 'sm-way led' : 'sm-way'}>
        <div>
          {box('forward', names.size ? 'Also at port' : 'Visitors use port', names.size ? 'none' : own ? String(own) : '80', 'Visitors use port', from)}
          {shown.map(([name, { safe, there }]) => there ? <button type="button" className="chip" key={name} title={`Change ${name}`} onClick={() => void openSite({ host: name })}><Icon name={safe ? 'lock' : 'network'} size={13} /><span>{name}</span><Icon name="edit" size={12} /></button> : <p key={name} title={name}><Icon name="network" size={13} /><span>{name}</span></p>)}
          {led && names.size === 0 && service && settings && own > 0 && <button type="button" className="chip add" onClick={() => void openSite({ host: null, app: service })}><Icon name="plus" size={13} /><span>Web address</span></button>}
        </div>
        {led ? <Wires from={boxed([wire(from), ...shown.map(() => 'on' as const)])} to={boxed([own ? into(own) : 'off', ...copies.map(into)])} balance={d.balance} asleep={!!missing} open={ways[0] ? () => void openSite({ host: ways[0]!.host }) : undefined} /> : <i className={clear ? 'on' : ''} aria-hidden="true" />}
        <div>
          {box('ports', many ? 'First copy listens on' : 'Your app listens on', '3000', 'Your app listens on port', own)}
          {copies.map((port, i) => <p key={i} className={port && state(port)[0] === 'bad' ? 'bad' : ''}><i /><span>{port ? `port ${port}` : 'new copy'}</span></p>)}
        </div>
      </div>
      <div ref={news} role="status" className="sm-clashes">
        {same && <p className="sm-caution bad"><Icon name="warning" size={16} /><span>Visitors keep port {own}, so the copies need others. Your app gets its port as the variable PORT.</span><button type="button" className="pill" onClick={() => set({ ports: String(own + 1) })}>Start the copies at {own + 1}</button></p>}
        {missing && <div className="fl-need"><FlueSign size={24} /><p><b>{many ? 'Copies need Flue' : `Port ${from} needs Flue`}</b><small>{many ? 'It shares the visitors between them.' : 'A small web server that leads visitors to your app.'} About 3 MB of memory.</small></p><button type="button" className="sm-go fl-go" disabled={!!adding} onClick={() => void addFlue(80, 443, false)}>{adding ? <><span className="spinner" /> {adding.step}…</> : 'Add Flue'}</button></div>}
        {many && !missing && !locked && !front && <p className="sm-caution"><Icon name="warning" size={16} /><span>On port {own} itself, visitors only meet the first copy. Fill in a port on the left, so Flue can share them.</span></p>}
        {flue?.version && locked && <p className="sm-caution"><Icon name="key" size={16} /><span>Your password shows which ports Flue passes on.</span><button type="button" className="pill" onClick={unlock}>Show them</button></p>}
        {typeof answer === 'string' && <p className="sm-caution"><Icon name="warning" size={16} /><span>{answer}</span>{stoker?.old && <button type="button" className="pill" disabled={doing !== null} onClick={() => void installStoker()}>{doing ? 'Updating…' : 'Update now'}</button>}</p>}
        {uses?.map((u) => (
          <p key={u.port} className="sm-caution bad"><Icon name="warning" size={16} /><span>Port {u.port} is used by {holderOf(u)}.</span>
            {u.free && <button type="button" className="pill" onClick={() => set(movePort(d, u.port, u.free!))}>Use {u.free}</button>}</p>
        ))}
      </div>
      {[...names].map(([name, { url, there }]) => <p key={name} className="sm-address"><Icon name={url.startsWith('https') ? 'lock' : 'network'} size={15} /><code>{url}</code><Copy text={url} /><small>{there ? 'By name, through Flue' : 'Once it runs'}</small></p>)}
      {/* With a name and no port for visitors, the port of the app is nobody's address. */}
      {!from && names.size > 0 ? null : outside > 0 && outside < 65536
        ? <p className="sm-address"><Icon name="network" size={15} /><code>{webAddress(outside)}</code><Copy text={webAddress(outside)} />{knowsFlue() && <small>{direct ? (many ? 'Only the first copy' : 'Straight to your app') : led ? 'Through Flue' : ''}</small>}</p>
        : <p className="hint">Leave both empty if nobody has to reach it. Your app gets its port as the variable PORT.</p>}
    </>
  )
}

/** A table of variables. Lines from an .env file can be pasted into any name. */
function Variables({ env, set }: { env: string; set: (env: string) => void }) {
  const [rows, setRows] = useState<[string, string][]>(() => {
    const read = readEnv(env)
    return typeof read === 'string' ? [] : Object.entries(read)
  })
  const [note, setNote] = useState<string | null>(null)
  function keep(next: [string, string][]) {
    setRows(next)
    setNote(null)
    // writeEnv takes odd names as they are, so that the check of the whole form can speak about them.
    set(next.filter(([name, value]) => name || value).map(([name, value]) => writeEnv({ [name]: value })).join('\n'))
  }
  function paste(e: ClipboardEvent, at: number) {
    const text = e.clipboardData.getData('text')
    if (!text.includes('=')) return
    e.preventDefault()
    const read = readEnv(text)
    if (typeof read === 'string') return setNote(read)
    keep([...rows.slice(0, at), ...Object.entries(read), ...rows.slice(at + 1)])
  }
  const edit = (at: number, part: 0 | 1, value: string) => keep(rows.map((r, i) => (i === at ? (part ? [r[0], value] : [value, r[1]]) : r)))
  return (
    <>
      {rows.map(([name, value], i) => (
        <div key={i} className="sm-var">
          <input className="sm-field" aria-label="Name" placeholder="NAME" value={name} autoFocus={!name && !value} onChange={(e) => edit(i, 0, e.target.value)} onPaste={(e) => paste(e, i)} {...plain} />
          <input className="sm-field" aria-label={`Value of ${name}`} placeholder="value" value={value} onChange={(e) => edit(i, 1, e.target.value)} {...plain} />
          <button type="button" title="Remove" aria-label={`Remove ${name}`} onClick={() => keep(rows.filter((_, x) => x !== i))}><Icon name="close" size={13} /></button>
        </div>
      ))}
      {note && <p className="sm-caution"><Icon name="warning" size={16} />{note}</p>}
      <p className="sm-add"><button type="button" className="pill" onClick={() => setRows([...rows, ['', '']])}><Icon name="plus" size={13} /> Add variable</button><small>You can paste a whole .env file into a name.</small></p>
    </>
  )
}

// ---- a new service, in three steps ----

const STEPS = ['Files', 'Setup', 'Launch']
const DOOR = 'Setting the firewall'
const WORK = ['Setting it up', 'Uploading', 'Starting', THROUGH, DOOR]
type Launch = { state: 'busy'; text: string; part: number | null } | { state: 'failed'; why: string; log: string | null } | { state: 'done' }

export function NewService() {
  const { parcel, looking } = useServices()
  const user = useApp((s) => s.info!.user)
  const [draft, setDraft] = useState(() => newDraft(user))
  const [typedName, setTypedName] = useState(false)
  const [onPi, setOnPi] = useState(false)
  const [step, setStep] = useState(parcel ? 1 : 0)
  const [problem, setProblem] = useState<string | null>(null)
  const [run, setRun] = useState<Launch | null>(null)
  const [checking, setChecking] = useState(false)
  const [id, setId] = useState('')
  const [open, setOpen] = useState<Place[]>(['home', 'tailscale'])
  const [out, setOut] = useState(true)
  const [held, setHeld] = useState(true)
  // Whoever comes from a new web address may have typed its name already.
  const [host, setHost] = useState(() => { const { place } = useServices.getState(); return (place.at === 'new' && place.host) || null })
  const flue = useFlue()
  const f = flue.settings
  const wall = useWall()
  const has = (name: string) => !!parcel?.paths.some((p) => p.endsWith(`/${name}`) || p.endsWith(`\\${name}`))
  const isWebsite = knowsFlue() && has('index.html') && !has('package.json')
  const own = parseInt(draft.ports) || 0
  const outside = parseInt(draft.forward) || own
  const change = (part: Partial<Draft>) => {
    setProblem(null)
    if ('name' in part) setTypedName(true)
    setDraft((d) => ({ ...d, ...part }))
  }
  // Fill in what the files tell. A name that was typed stays.
  useEffect(() => {
    if (!parcel) return
    const best = parcel.entries[0]
    setDraft((d) => ({ ...d, runner: best?.runner ?? d.runner, entry: best?.path ?? '', name: typedName ? d.name : parcel.name }))
    setProblem(null)
    setOnPi(false)
    setStep(1)
  }, [parcel])

  async function go() {
    const made = madeName()
    // Once it is on the device, another name must not send the files again.
    const config = configOf({ ...draft, id: made ?? '' }, useServices.getState().list?.services.map((s) => s.name))
    const entry = parcel?.entries.find((x) => x.path === draft.entry.trim())
    const wrong = typeof config === 'string' ? config : !parcel && !config.dir ? 'Fill in the folder on the Pi where the files are.' : (entry?.problem ?? null)
    const name = host?.trim().toLowerCase()
    const noName = name ? (hostTrouble(name) ?? (own ? null : 'Fill in the port your app listens on. Its web address leads there.')) : null
    setProblem(wrong ?? noName)
    if (wrong || noName || typeof config === 'string') return
    setChecking(true)
    const clash = await portTrouble(config)
    setChecking(false)
    if (clash) {
      setProblem(clash)
      return setStep(1)
    }
    setId(config.name)
    setStep(2)
    setRun({ state: 'busy', text: WORK[0]!, part: null })
    const why = await launch(config, parcel, (text, part) => setRun({ state: 'busy', text, part }), { times: draft.times, balance: draft.balance, host: name || undefined })
    if (!why && wall?.on) {
      setRun({ state: 'busy', text: DOOR, part: null })
      const held = await openFor(config.name, [...(own && own !== outside ? [{ port: own, open: [] }] : []), ...(outside ? [{ port: outside, open }] : [])], placesOf(wall).filter((p) => out || p !== 'internet'))
      setHeld(held)
    }
    setRun(why ? { state: 'failed', why, log: madeName() } : { state: 'done' })
  }
  const busy = run?.state === 'busy'

  return (
    <div className="sm-page new">
      <header className="sm-steps">
        <button className="sm-dots" title="All services" aria-label="All services" disabled={busy} onClick={leaveForm}><Icon name="back" size={17} /></button>
        <h2>New service</h2>
        <ol>{STEPS.map((name, i) => <li key={name} className={i < step || run?.state === 'done' ? 'done' : ''} aria-current={i === step ? 'step' : undefined}><i>{i < step || run?.state === 'done' ? <Icon name="check" size={13} /> : i + 1}</i>{name}</li>)}</ol>
      </header>

      {step === 0 && (
        <>
          <button className="sm-drop" disabled={looking} onClick={chooseFiles}>
            <span className="sm-stack" aria-hidden="true"><i><Icon name="node" size={26} /></i><i><Icon name="folder" size={26} /></i><i><Icon name="program" size={26} /></i></span>
            <b>{looking ? 'Looking through the files…' : 'Drop your app here'}</b>
            <span>A folder or single files. Or <u>choose them</u>.</span>
            <small>Nothing is built on the Pi. A Node app brings its node_modules folder, a program is finished.</small>
          </button>
          <p className="sm-other">Are the files on the Pi already? <button className="link" onClick={() => { setOnPi(true); setStep(1) }}>Use a folder there</button></p>
        </>
      )}

      {step === 1 && (
        <form className="sm-form" onSubmit={(e) => { e.preventDefault(); void go() }}>
          {parcel && <section className="sm-card"><ParcelView parcel={parcel} runner={draft.runner}><button type="button" className="pill" disabled={looking} onClick={chooseFiles}>{looking ? 'Looking…' : 'Choose others'}</button></ParcelView></section>}
          {isWebsite && <div className="fl-need"><FlueSign size={24} /><p><b>This looks like a website</b><small>Plain pages need no program. Flue shows them by itself.</small></p><button type="button" className="sm-go fl-go" onClick={() => { const { paths, name } = parcel!; leaveForm(); void openSite({ host: null, website: true, paths, name }) }}>Put it online</button></div>}
          <Cards draft={draft} set={change} entries={parcel?.entries ?? []} needsFolder={onPi} host={host?.trim().toLowerCase()}>
            {f && <Row name="Web address" hint="Optional. Works on every phone and computer at home"><span className="fl-give"><input className="sm-field" value={host ?? ''} placeholder={`${idFor(draft.name || 'my-app')}.local`} onChange={(e) => { setProblem(null); setHost(e.target.value) }} {...plain} />{!host && draft.name && <button type="button" className="pill" onClick={() => setHost(`${idFor(draft.name)}.local`)}>Use this</button>}</span></Row>}
            <AskReach port={outside < 65536 ? outside : 0} inner={own && own !== outside ? own : null} open={open} set={setOpen} out={out} setOut={setOut} />
          </Cards>
          <footer className="sm-end">
            <p role="alert" className="bad">{problem}</p>
            <button type="button" className="pill" onClick={leaveForm}>Cancel</button>
            <button className="sm-go" disabled={checking}>{checking ? 'Checking…' : 'Launch'}</button>
          </footer>
        </form>
      )}

      {step === 2 && run && (
        <div className="sm-launch">
          {run.state === 'done' ? <Done draft={draft} id={id} url={f && host ? urlOf(f, { host: host.trim().toLowerCase() }, webHost()) : null} who={!wall?.on ? null : held ? whoIn(open, placesOf(wall)) : 'The firewall could not be changed. Open the port in Settings, Firewall'} /> : (
            <section className="sm-card">
              <div className="sm-launch-top"><RunnerTile runner={draft.runner} size={46} /><h3>{busy ? `Launching ${draft.name}` : `${draft.name} does not run yet`}</h3></div>
              {run.state === 'busy' ? (
                <ol className="sm-work">
                  {WORK.filter((w) => (parcel || w !== 'Uploading') && (w !== DOOR || wall?.on) && (w !== THROUGH || (flue.flue?.version && (outside !== own || host || draft.times > 1)))).map((name, i, all) => {
                    const at = all.indexOf(run.text)
                    return <li key={name} className={i < at ? 'done' : i === at ? 'now' : ''}><i>{i < at ? <Icon name="check" size={13} /> : i === at ? <span className="spinner" /> : null}</i><div>{name}{i === at && run.part !== null && <><small>{Math.round(run.part * 100)}%</small><Meter part={run.part} label={name} /></>}</div></li>
                  })}
                </ol>
              ) : <p className="sm-caution bad" role="alert"><Icon name="warning" size={16} />{run.why}</p>}
              <div className="sm-launch-end">
                {run.state === 'busy' ? run.text === 'Uploading' && <button className="pill" onClick={stopSending}>Stop</button> : (
                  <><button className="pill" onClick={leaveForm}>Cancel</button><button className="pill" onClick={() => void go()}>Try again</button><button className="sm-go" onClick={() => setStep(1)}>Change the setup</button></>
                )}
              </div>
            </section>
          )}
          {run.state === 'failed' && run.log && <LiveLog service={{ name: run.log, mine: draft.user === user }} />}
        </div>
      )}
    </div>
  )
}

function Done({ draft, id, url, who }: { draft: Draft; id: string; url: string | null; who: string | null }) {
  const port = parseInt(draft.forward) || parseInt(draft.ports)
  const address = url ?? webAddress(port)
  return (
    <section className="sm-card sm-done">
      <span><Icon name="check" size={34} /></span>
      <h2>{draft.name} is running</h2>
      <p>{draft.autostart ? 'Stoker keeps it running and starts it together with the Pi.' : 'Stoker keeps it running.'}{draft.times > 1 && ` It runs ${draft.times} times.`}</p>
      {port > 0 && <p className="sm-address"><Icon name="network" size={15} /><code>{address}</code><Copy text={address} /></p>}
      {port > 0 && who && <p className="fw-say"><Icon name="shield" size={15} />{who}.</p>}
      <div className="sm-launch-end">
        {port > 0 && <button className="pill" onClick={() => openUrl(address)}>Open in the browser</button>}
        <button className="sm-go" autoFocus onClick={() => goTo({ at: 'service', name: id })}>Show the service</button>
      </div>
    </section>
  )
}
