import { useEffect, useId, useRef, useState, type ClipboardEvent, type ReactNode } from 'react'
import { rich, say, sentences } from '../language'
import { openFor } from '../firewall'
import { addFlue, knowsFlue, openSite, unlock, useFlue } from '../flue'
import { bytes, whole } from '../format'
import { loadPeople, usePeople } from '../people'
import { placesOf, whoIn, type Place } from '../probe/firewall'
import { hostTrouble, isDomain, urlOf } from '../probe/flue'
import { APPS_FOLDER, configOf, idFor, movePort, newDraft, readEnv, writeEnv, type Draft, type Parcel, type Runner } from '../probe/services'
import { chooseFiles, goTo, holderOf, launch, leaveForm, madeName, portTrouble, openUrl, stopSending, THROUGH, useServices, webAddress, webHost } from '../services'
import { useWayIn } from '../reach'
import { useApp } from '../store'
import { Choice } from './Monitor'
import { homeOrDomain } from './manager/Where'
import { showInStore, useUpdateOf } from '../shop'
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
        <p><b>{names.length > 4 ? say('serviceForm.andMore', { names: names.slice(0, 4).join(', '), n: names.length - 4 }) : names.join(', ')}</b><small>{say('files.filesSize', { n: parcel.files, size: bytes(parcel.size) })}</small></p>
        {children}
      </div>
      {[...parcel.warnings, ...(unfit ? [`${unfit.path}: ${unfit.problem}`] : [])].map((w) => <p key={w} className="sm-caution"><Icon name="warning" size={16} />{w}</p>)}
    </div>
  )
}

export const Sending = ({ text, part }: { text: string; part: number | null }) => (
  <div className="sm-sending" role="status"><span>{text}…{part !== null && ` ${whole(part * 100)}`}</span>{part !== null && <Meter part={part} label={text} />}</div>
)

const Row = ({ name, hint, children }: { name: string; hint?: ReactNode; children: ReactNode }) => (
  <label className="sm-row"><span>{name}{hint && <small>{hint}</small>}</span>{children}</label>
)

const RUNNER_NOTES: Record<Runner, string> = { node: say('serviceForm.noteNode'), program: say('serviceForm.noteProgram') }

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
        <h3>{say('serviceForm.whatRuns')}</h3>
        <div className="sm-runners" role="radiogroup" aria-label={say('serviceForm.runsWith')}>
          {(['node', 'program'] as const).map((r) => (
            <button key={r} type="button" role="radio" aria-checked={d.runner === r}
              onClick={() => set({ runner: r, ...(entries.length > 0 && { entry: entries.find((e) => e.runner === r && !e.problem)?.path ?? '' }) })}>
              <RunnerTile runner={r} size={34} /><span><b>{RUNNERS[r].name}</b><small>{RUNNER_NOTES[r]}</small></span><Icon name="check" size={16} />
            </button>
          ))}
        </div>
        <Row name={say('serviceForm.name')} hint={say('serviceForm.anyNameLike')}><input {...text('name', say('serviceForm.myApp'))} maxLength={60} /></Row>
        <Row name={say('serviceForm.startFile')} hint={d.runner === 'node' ? say('serviceForm.fileNodeRuns') : say('serviceForm.programItself')}>
          <input {...text('entry', d.runner === 'node' ? 'server.js' : 'my-app')} list={id} />
          <datalist id={id}>{entries.filter((e) => e.runner === d.runner).map((e) => <option key={e.path} value={e.path} />)}</datalist>
        </Row>
        <Row name={say('serviceForm.arguments')} hint={say('serviceForm.appGetsThemEach')}><input {...text('args', say('serviceForm.none'))} /></Row>
        {!fixed && needsFolder && <Row name={say('serviceForm.folderDevice')} hint={say('serviceForm.whereFilesAre')}><input {...text('dir', '/home/pi/my-app')} /></Row>}
      </section>
      <section className="sm-card">
        <h3>{say('serviceForm.howReach')}</h3>
        <Ports draft={d} set={set} text={text} service={d.id || (madeName() ?? '')} host={host} />
        {knowsFlue() && <Copies draft={d} set={set} />}
        {children}
      </section>
      <section className="sm-card">
        <h3>{say('serviceForm.variables')}</h3>
        <Variables env={d.env} set={(env) => set({ env })} />
      </section>
      <section className="sm-card">
        <h3>{say('serviceForm.howRuns')}</h3>
        {!fixed && <Row name={say('serviceForm.user')} hint={d.user === 'root' ? say('serviceForm.rootMayDoEverything') : say('serviceForm.canDoWhatUser')}><select className="sm-field" value={d.user} onChange={(e) => set({ user: e.target.value })}>{users.map((u) => <option key={u}>{u}</option>)}</select></Row>}
        <Row name={say('serviceForm.whenEnds')}><select className="sm-field" value={d.restart} onChange={(e) => set({ restart: e.target.value as Draft['restart'] })}>
          <option value="always">{say('serviceForm.alwaysStartAgain')}</option><option value="on-failure">{say('serviceForm.startAgainIfFailed')}</option><option value="never">{say('serviceForm.leaveStopped')}</option>
        </select></Row>
        <Row name={say('serviceForm.memoryLimit')} hint={say('serviceForm.mbAboveServiceStarts')}><input {...text('memory', say('serviceForm.none'))} inputMode="numeric" /></Row>
        {!fixed && !needsFolder && <Row name={say('serviceForm.folderDevice')} hint={say('serviceForm.emptyNewOne')}><input {...text('dir', folder)} /></Row>}
        <div className="sm-row"><span>{say('serviceForm.startWithDevice')}</span><Switch on={d.autostart} label={say('serviceForm.startWithDevice')} onChange={(autostart) => set({ autostart })} /></div>
      </section>
    </>
  )
}

/** Draws the way from visitors to the app and all its copies, with the ports on it, and says if somebody else has one of them. */
function Ports({ draft: d, set, text, service, host }: { host: string; draft: Draft; set: (part: Partial<Draft>) => void; text: (name: keyof Draft, hint?: string) => object; service: string }) {
  const { own, from, outside, wanted, answer, uses, many, missing, copies, names, ways, led, direct, same } = useWayIn(d, service, host)
  const newer = useUpdateOf('stoker')
  const { flue, settings, locked, doing: adding } = useFlue()
  const shown = [...names].slice(0, 4)
  const news = useRef<HTMLDivElement>(null)
  const clash = same || !!answer?.length
  // The bar with the buttons would cover it in a low window.
  useEffect(() => { if (clash) news.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }, [clash])
  const state = (port: number) => {
    if (same && port === own) return ['bad', say('serviceForm.twiceSame')]
    if (!wanted.includes(port)) return ['', !port && names.size ? say('serviceForm.onlyByName') : '']
    if (!uses) return ['', answer === null ? say('serviceForm.checking') : say('serviceForm.notChecked')]
    return uses.some((u) => u.port === port) ? ['bad', say('serviceForm.inUse')] : ['on', say('serviceForm.free')]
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
          {box('forward', names.size ? say('serviceForm.alsoPort') : say('serviceForm.visitorsUsePort'), names.size ? 'none' : own ? String(own) : '80', say('serviceForm.visitorsUsePort'), from)}
          {shown.map(([name, { safe, there }]) => there ? <button type="button" className="chip" key={name} title={say('serviceForm.change', { name })} onClick={() => void openSite({ host: name })}><Icon name={safe ? 'lock' : 'network'} size={13} /><span>{name}</span><Icon name="edit" size={12} /></button> : <p key={name} title={name}><Icon name="network" size={13} /><span>{name}</span></p>)}
          {led && names.size === 0 && service && settings && own > 0 && <button type="button" className="chip add" onClick={() => void openSite({ host: null, app: service })}><Icon name="plus" size={13} /><span>{say('serviceForm.webAddress')}</span></button>}
        </div>
        {led ? <Wires from={boxed([wire(from), ...shown.map(() => 'on' as const)])} to={boxed([own ? into(own) : 'off', ...copies.map(into)])} balance={d.balance} asleep={!!missing} open={ways[0] ? () => void openSite({ host: ways[0]!.host }) : undefined} /> : <i className={clear ? 'on' : ''} aria-hidden="true" />}
        <div>
          {box('ports', many ? say('serviceForm.firstCopyListens') : say('serviceForm.appListens'), '3000', say('serviceForm.appListensPort'), own)}
          {copies.map((port, i) => <p key={i} className={port && state(port)[0] === 'bad' ? 'bad' : ''}><i /><span>{port ? say('serviceCopies.port', { port }) : say('serviceCopies.newCopy')}</span></p>)}
        </div>
      </div>
      <div ref={news} role="status" className="sm-clashes">
        {same && <p className="sm-caution bad"><Icon name="warning" size={16} /><span>{say('serviceForm.visitorsKeepPortSo', { own })}</span><button type="button" className="pill" onClick={() => set({ ports: String(own + 1) })}>{say('serviceForm.startCopies', { own: own + 1 })}</button></p>}
        {missing && <div className="fl-need"><FlueSign size={24} /><p><b>{many ? say('serviceForm.copiesNeedFlue') : say('serviceForm.portNeedsFlue', { from })}</b><small>{say(many ? 'serviceForm.sharesVisitors' : 'serviceForm.leadsVisitors')}</small></p><button type="button" className="sm-go fl-go" disabled={!!adding} onClick={() => void addFlue(80, 443, false)}>{adding ? <><span className="spinner" /> {adding.step}…</> : say('serviceForm.addFlue')}</button></div>}
        {many && !missing && !locked && !front && <p className="sm-caution"><Icon name="warning" size={16} /><span>{say('serviceForm.portItselfVisitorsOnly', { own })}</span></p>}
        {flue?.version && locked && <p className="sm-caution"><Icon name="key" size={16} /><span>{say('serviceForm.passwordShowsWhichPorts')}</span><button type="button" className="pill" onClick={unlock}>{say('serviceForm.showThem')}</button></p>}
        {typeof answer === 'string' && <p className="sm-caution"><Icon name="warning" size={16} /><span>{answer}</span>{newer && <button type="button" className="pill" onClick={() => showInStore('stoker')}>{say('serviceForm.showStore')}</button>}</p>}
        {uses?.map((u) => (
          <p key={u.port} className="sm-caution bad"><Icon name="warning" size={16} /><span>{say('serviceForm.portUsedBy', { port: u.port, holderOf: holderOf(u) })}</span>
            {u.free && <button type="button" className="pill" onClick={() => set(movePort(d, u.port, u.free!))}>{say('serviceForm.use', { free: u.free })}</button>}</p>
        ))}
      </div>
      {[...names].map(([name, { url, there }]) => <p key={name} className="sm-address"><Icon name={url.startsWith('https') ? 'lock' : 'network'} size={15} /><code>{url}</code><Copy text={url} /><small>{there ? say('serviceForm.byNameThroughFlue') : say('serviceForm.onceRuns')}</small></p>)}
      {/* With a name and no port for visitors, the port of the app is nobody's address. */}
      {!from && names.size > 0 ? null : outside > 0 && outside < 65536
        ? <p className="sm-address"><Icon name="network" size={15} /><code>{webAddress(outside)}</code><Copy text={webAddress(outside)} />{knowsFlue() && <small>{direct ? (many ? say('serviceForm.onlyFirstCopy') : say('serviceForm.straightApp')) : led ? say('serviceForm.throughFlue') : ''}</small>}</p>
        : <p className="hint">{say('serviceForm.leaveBothEmptyIf')}</p>}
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
          <input className="sm-field" aria-label={say('serviceForm.name')} placeholder="NAME" value={name} autoFocus={!name && !value} onChange={(e) => edit(i, 0, e.target.value)} onPaste={(e) => paste(e, i)} {...plain} />
          <input className="sm-field" aria-label={say('serviceForm.valueOf', { name })} placeholder={say('serviceForm.value')} value={value} onChange={(e) => edit(i, 1, e.target.value)} {...plain} />
          <button type="button" title={say('serviceForm.remove')} aria-label={say('serviceForm.remove2', { name })} onClick={() => keep(rows.filter((_, x) => x !== i))}><Icon name="close" size={13} /></button>
        </div>
      ))}
      {note && <p className="sm-caution"><Icon name="warning" size={16} />{note}</p>}
      <p className="sm-add"><button type="button" className="pill" onClick={() => setRows([...rows, ['', '']])}><Icon name="plus" size={13} /> {say('serviceForm.addVariable')}</button><small>{say('serviceForm.canPasteWholeEnv')}</small></p>
    </>
  )
}

// ---- a new service, in three steps ----

const STEPS = [say('serviceForm.files'), say('serviceForm.setup'), say('serviceForm.launch')]
const UPLOADING = say('services.uploading')
const DOOR = say('serviceForm.settingFirewall')
const WORK = [say('services.settingUp'), UPLOADING, say('services.starting'), THROUGH, DOOR]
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
  /** The web address is a domain on the internet. */
  const [real, setReal] = useState(() => isDomain(host ?? '') === true)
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
    const wrong = typeof config === 'string' ? config : !parcel && !config.dir ? say('serviceForm.fillFolderDeviceWhere') : (entry?.problem ?? null)
    const name = host?.trim().toLowerCase()
    const noName = name ? (hostTrouble(name) ?? (own ? null : say('serviceForm.fillPortAppListens'))) : null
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
        <button className="sm-dots" title={say('serviceForm.allServices')} aria-label={say('serviceForm.allServices')} disabled={busy} onClick={leaveForm}><Icon name="back" size={17} /></button>
        <h2>{say('serviceForm.newService')}</h2>
        <ol>{STEPS.map((name, i) => <li key={name} className={i < step || run?.state === 'done' ? 'done' : ''} aria-current={i === step ? 'step' : undefined}><i>{i < step || run?.state === 'done' ? <Icon name="check" size={13} /> : i + 1}</i>{name}</li>)}</ol>
      </header>

      {step === 0 && (
        <>
          <button className="sm-drop" disabled={looking} onClick={chooseFiles}>
            <span className="sm-stack" aria-hidden="true"><i><Icon name="node" size={26} /></i><i><Icon name="folder" size={26} /></i><i><Icon name="program" size={26} /></i></span>
            <b>{looking ? say('serviceForm.lookingThroughFiles') : say('serviceForm.dropAppHere')}</b>
            <span>{rich('serviceForm.folderOrSingleFiles')}</span>
            <small>{say('serviceForm.nothingBuiltDeviceNode')}</small>
          </button>
          <p className="sm-other">{rich('serviceForm.areFilesDeviceAlready', { link: (words) => <button className="link" onClick={() => { setOnPi(true); setStep(1) }}>{words}</button> })}</p>
        </>
      )}

      {step === 1 && (
        <form className="sm-form" onSubmit={(e) => { e.preventDefault(); void go() }}>
          {parcel && <section className="sm-card"><ParcelView parcel={parcel} runner={draft.runner}><button type="button" className="pill" disabled={looking} onClick={chooseFiles}>{looking ? say('serviceForm.looking') : say('serviceForm.chooseOthers')}</button></ParcelView></section>}
          {isWebsite && <div className="fl-need"><FlueSign size={24} /><p><b>{say('serviceForm.looksLikeWebsite')}</b><small>{say('serviceForm.plainPagesNeedNo')}</small></p><button type="button" className="sm-go fl-go" onClick={() => { const { paths, name } = parcel!; leaveForm(); void openSite({ host: null, website: true, paths, name }) }}>{say('serviceForm.putOnline')}</button></div>}
          <Cards draft={draft} set={change} entries={parcel?.entries ?? []} needsFolder={onPi} host={host?.trim().toLowerCase()}>
            {f && (
              <Row name={say('serviceForm.webAddress')} hint={real ? say('serviceForm.optionalAfterLaunchSee') : say('serviceForm.optionalWorksEveryPhone')}>
                <div className="nm-give">
                <Choice label={say('serviceForm.whereShouldWork')} value={real ? 'domain' : 'home'} options={[...homeOrDomain]} onChange={(v) => { setProblem(null); setReal(v === 'domain'); setHost(null) }} />
                <span className="fl-give"><input className="sm-field" aria-label={say('serviceForm.webAddress')} value={host ?? ''} placeholder={real ? say('serviceForm.exampleCom', { name: idFor(draft.name || 'my-app') }) : `${idFor(draft.name || 'my-app')}.local`} onChange={(e) => { setProblem(null); setHost(e.target.value); const is = isDomain(e.target.value); if (is !== null) setReal(is) }} {...plain} />{!host && !real && draft.name && <button type="button" className="pill" onClick={() => setHost(`${idFor(draft.name)}.local`)}>{say('serviceForm.useThis')}</button>}</span>
                </div>
              </Row>
            )}
            <AskReach port={outside < 65536 ? outside : 0} inner={own && own !== outside ? own : null} open={open} set={setOpen} out={out} setOut={setOut} />
          </Cards>
          <footer className="sm-end">
            <p role="alert" className="bad">{problem}</p>
            <button type="button" className="pill" onClick={leaveForm}>{say('serviceForm.cancel')}</button>
            <button className="sm-go" disabled={checking}>{checking ? say('serviceForm.checking') : say('serviceForm.launch')}</button>
          </footer>
        </form>
      )}

      {step === 2 && run && (
        <div className="sm-launch">
          {run.state === 'done' ? <Done draft={draft} id={id} url={f && host ? urlOf(f, { host: host.trim().toLowerCase() }, webHost()) : null} domain={f && host && real ? host.trim().toLowerCase() : null} who={!wall?.on ? null : held ? whoIn(open, placesOf(wall)) : say('serviceForm.firewallCouldNotBe')} /> : (
            <section className="sm-card">
              <div className="sm-launch-top"><RunnerTile runner={draft.runner} size={46} /><h3>{busy ? say('serviceForm.launching', { name: draft.name }) : say('serviceForm.doesNotRunYet', { name: draft.name })}</h3></div>
              {run.state === 'busy' ? (
                <ol className="sm-work">
                  {WORK.filter((w) => (parcel || w !== UPLOADING) && (w !== DOOR || wall?.on) && (w !== THROUGH || (flue.flue?.version && (outside !== own || host || draft.times > 1)))).map((name, i, all) => {
                    const at = all.indexOf(run.text)
                    return <li key={name} className={i < at ? 'done' : i === at ? 'now' : ''}><i>{i < at ? <Icon name="check" size={13} /> : i === at ? <span className="spinner" /> : null}</i><div>{name}{i === at && run.part !== null && <><small>{Math.round(run.part * 100)}%</small><Meter part={run.part} label={name} /></>}</div></li>
                  })}
                </ol>
              ) : <p className="sm-caution bad" role="alert"><Icon name="warning" size={16} />{run.why}</p>}
              <div className="sm-launch-end">
                {run.state === 'busy' ? run.text === UPLOADING && <button className="pill" onClick={stopSending}>{say('serviceForm.stop')}</button> : (
                  <><button className="pill" onClick={leaveForm}>{say('serviceForm.cancel')}</button><button className="pill" onClick={() => void go()}>{say('serviceForm.tryAgain')}</button><button className="sm-go" onClick={() => setStep(1)}>{say('serviceForm.changeSetup')}</button></>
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

function Done({ draft, id, url, who, domain }: { draft: Draft; id: string; url: string | null; who: string | null; /** Its address is a domain, which has to lead here first. */ domain: string | null }) {
  const port = parseInt(draft.forward) || parseInt(draft.ports)
  const address = url ?? webAddress(port)
  return (
    <section className="sm-card sm-done">
      <span><Icon name="check" size={34} /></span>
      <h2>{say('serviceForm.isRunning', { name: draft.name })}</h2>
      <p>{sentences(draft.autostart ? say('serviceForm.stokerKeepsRunningStarts') : say('serviceForm.stokerKeepsRunning'), draft.times > 1 && say('serviceForm.runsCopies', { times: draft.times }))}</p>
      {port > 0 && <p className="sm-address"><Icon name="network" size={15} /><code>{address}</code><Copy text={address} /></p>}
      {port > 0 && who && <p className="fw-say"><Icon name="shield" size={15} />{who}.</p>}
      <div className="sm-launch-end">
        {domain ? <button className="pill" onClick={() => void openSite({ host: domain })}>{say('serviceForm.seeWhatDomainNeeds')}</button> : port > 0 && <button className="pill" onClick={() => openUrl(address)}>{say('serviceForm.openBrowser')}</button>}
        <button className="sm-go" autoFocus onClick={() => goTo({ at: 'service', name: id })}>{say('serviceForm.showService')}</button>
      </div>
    </section>
  )
}
