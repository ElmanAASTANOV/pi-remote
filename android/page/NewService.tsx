/** Makes a service of files, step by step, and changes one that is there. */
import { say } from '../../src/language'
import { useUpdateOf } from '../../src/shop'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { runsOnce, useThere } from '../../src/apps'
import { backend, toSshError } from '../../src/backend'
import { askToStart, openFor } from '../../src/firewall'
import { addFlue, knowsFlue, openSite, unlock, useFlue } from '../../src/flue'
import { bytes } from '../../src/format'
import { loadPeople, usePeople } from '../../src/people'
import { PLACES, placesOf, toggled, whoIn, type Place } from '../../src/probe/firewall'
import { BALANCES, hostTrouble, urlOf, type Balance } from '../../src/probe/flue'
import { APPS_FOLDER, configOf, draftOf, idFor, MOST_COPIES, movePort, newDraft, sameRun, titleOf, type Draft, type Parcel, type Runner, type Service } from '../../src/probe/services'
import { useWayIn } from '../../src/reach'
import { goTo, holderOf, launch, leaveForm, madeName, openUrl, portTrouble, replaceFiles, saveChanges, setupOf, showPart, stopSending, takeFiles, THROUGH, useServices, webAddress, webHost } from '../../src/services'
import { ask, tell, useApp } from '../../src/store'
import { Icon, type IconName } from '../../src/ui/icons'
import { Fan } from '../../src/ui/ServiceCopies'
import { useWall } from '../../src/ui/ServiceReach'
import { drop, leavePage, open, useBack } from './nav'
import { Badge, Bar, buzz, Chips, copy, Empty, Field, Group, LongField, Next, Row, Scroll, Spinner, SwitchRow, TextButton } from './parts'
import { Log, useList } from './Services'
import { FlueBadge } from './WebParts'

const SIGNS: Record<Place, IconName> = { home: 'home', tailscale: 'mesh', internet: 'network' }
const RUNNERS: { value: Runner; name: string; icon: IconName; note: string }[] = [
  { value: 'node', name: say('newService.nodeApp'), icon: 'node', note: say('newService.javascript') }, { value: 'program', name: say('kinds.program'), icon: 'program', note: say('serviceForm.noteProgram') },
]
const choose = (folder: boolean) => {
  useServices.setState({ looking: true })
  void backend.chooseFiles(folder).then(takeFiles).catch((e) => tell({ bad: true, text: toSshError(e).message })).finally(() => useServices.setState({ looking: false }))
}

// ---- the settings of a service

export function Setup({ draft: d, set, fixed = false, entries, needsFolder = false, host = '', children }: { host?: string; draft: Draft; set: (part: Partial<Draft>) => void; fixed?: boolean; entries: Parcel['entries']; needsFolder?: boolean; children?: ReactNode }) {
  const people = usePeople((s) => s.people)
  const others = useServices((s) => s.list)?.services.map((s) => s.name).filter((n) => n !== madeName()) ?? []
  const [more, setMore] = useState(false)
  useEffect(() => void (fixed || loadPeople()), [fixed])
  const text = (name: 'name' | 'entry' | 'args' | 'dir' | 'memory') => ({ value: d[name], onChange: (t: string) => set({ [name]: t }) })
  const users = [...new Set([d.user, ...(people?.all.filter((p) => p.canSignIn || p.name === 'root').map((p) => p.name) ?? [])])]
  const fits = entries.filter((e) => e.runner === d.runner).slice(0, 6)
  return (
    <>
      <Group title={say('serviceForm.whatRuns')}>
        <div className="stack">
          <div className="ways" role="radiogroup" aria-label={say('serviceForm.runsWith')}>{RUNNERS.map((r) => (
            <button key={r.value} type="button" role="radio" aria-checked={d.runner === r.value} onClick={() => { buzz(6); set({ runner: r.value, ...(entries.length > 0 && { entry: entries.find((e) => e.runner === r.value && !e.problem)?.path ?? '' }) }) }}>
              <Badge icon={r.icon} tint={r.value === 'node' ? 'green' : 'amber'} /><b>{r.name}</b><small>{r.note}</small>
            </button>
          ))}</div>
          <Field label={say('bluetooth.name')} hint={say('serviceForm.myApp')} {...text('name')} />
          <Field label={d.runner === 'node' ? say('newService.startFileWhichNode') : say('newService.startFileProgramItself')} hint={d.runner === 'node' ? 'server.js' : 'my-app'} {...text('entry')} />
          {fits.length > 1 && <div className="chips edge" aria-label={say('newService.filesFound')}>{fits.map((e) => <button key={e.path} type="button" aria-pressed={d.entry === e.path} onClick={() => set({ entry: e.path })}>{e.path}</button>)}</div>}
          {!fixed && needsFolder && <Field label={say('newService.folderDeviceWhereFiles')} hint="/home/pi/my-app" {...text('dir')} />}
        </div>
      </Group>
      <Ports draft={d} set={set} service={d.id || (madeName() ?? '')} host={host} />
      {children}
      <Group title={say('serviceForm.howRuns')}>
        <div className="card list">
          <SwitchRow title={say('serviceForm.startWithDevice')} on={d.autostart} onChange={(autostart) => set({ autostart })} />
          <Row title={say('wifi.moreSettings')} note={say('newService.variablesArgumentsUserMemory')} end={<span className={more ? 'unfold on' : 'unfold'}><Next /></span>} onClick={() => setMore(!more)} />
        </div>
        {more && (
          <div className="stack inset">
            <LongField label={say('newService.variablesOneEachLine')} value={d.env} onChange={(env) => set({ env })} hint={say('newService.nameValueApiKey')} rows={4} />
            <Field label={say('newService.argumentsEachStart')} hint="none" {...text('args')} />
            <div><p className="label">{say('serviceForm.whenEnds')}</p><Chips label={say('serviceForm.whenEnds')} value={d.restart} onChange={(restart) => set({ restart })} options={[{ value: 'always', name: say('serviceForm.alwaysStartAgain') }, { value: 'on-failure', name: say('newService.ifFailed') }, { value: 'never', name: say('newService.leaveIt') }]} /></div>
            <Field label={say('newService.memoryLimitMb')} kind="numeric" hint="none" {...text('memory')} />
            {!fixed && <div><p className="label">{say('jobForm.runsAs')}</p><Chips label={say('jobForm.runsAs')} value={d.user} onChange={(user) => set({ user })} options={users.map((u) => ({ value: u, name: u }))} />{d.user === 'root' && <p className="hint">{say('newService.rootMayDoEverything')}</p>}</div>}
            {!fixed && !needsFolder && <Field label={say('newService.folderDeviceEmptyNew')} hint={`${APPS_FOLDER}/${d.id || madeName() || idFor(d.name || 'my-app', others)}`} {...text('dir')} />}
          </div>
        )}
      </Group>
    </>
  )
}

/** The way from a visitor to the app and all its copies, with a port at each end. */
function Ports({ draft: d, set, service, host }: { draft: Draft; set: (part: Partial<Draft>) => void; service: string; host: string }) {
  const { own, from, outside, wanted, answer, uses, many, missing, copies, names, led, direct, same } = useWayIn(d, service, host)
  const newer = useUpdateOf('stoker')
  const { flue, settings, locked, doing: adding } = useFlue()
  const cores = useApp((s) => s.info!.cores) ?? 1
  const single = d.ports.split(/[\s,]+/).filter(Boolean).length === 1 && own > 0
  const state = (port: number): ['' | 'bad' | 'good', string] => {
    if (same && port === own) return ['bad', say('serviceForm.twiceSame')]
    if (!port || !wanted.includes(port)) return ['', !port && names.size ? say('serviceForm.onlyByName') : '']
    if (!uses) return ['', answer === null ? say('password.checking') : say('serviceForm.notChecked')]
    return uses.some((u) => u.port === port) ? ['bad', say('newService.inUse')] : ['good', say('newService.free')]
  }
  const end = (label: string, value: string, hint: string, port: number, change: (t: string) => void) => {
    const [look, word] = state(port)
    return <div className={`port-end ${look}`}><Field label={label} kind="decimal" value={value} hint={hint} onChange={change} /><small role="status">{word || '\u00a0'}</small></div>
  }
  const once = useThere((s) => runsOnce(d.dir, s.apps))
  const part = useServices((s) => s.place.at === 'service' && s.place.show)
  const row = useRef<HTMLDivElement>(null)
  useEffect(() => showPart(row.current), [part])
  const times = (to: number) => { buzz(6); set({ times: Math.min(MOST_COPIES, Math.max(1, to)) }) }
  const front = from > 0 || names.size > 0
  const clear = state(own)[0] === 'good' && (!from || state(from)[0] === 'good')
  return (
    <Group title={say('serviceForm.howReach')} note={outside ? undefined : say('newService.leaveBothEmptyIf')}>
      <div className="card port-way">
        {names.size > 0 && <div className="port-names">{[...names].map(([name, { safe, there }]) => <button key={name} type="button" disabled={!there} onClick={() => void openSite({ host: name })}><Icon name={safe ? 'lock' : 'network'} size={20} /><span>{name}</span>{there && <Icon name="edit" size={18} />}</button>)}</div>}
        {end(names.size ? say('serviceForm.alsoPort') : say('serviceForm.visitorsUsePort'), d.forward, names.size ? say('newService.none') : own ? String(own) : '80', from, (forward) => set({ forward }))}
        <i className={clear ? 'port-pipe on' : 'port-pipe'} aria-hidden="true" />
        {led && <><div className="port-hub"><FlueBadge /><span><b>{say('newService.flue')}</b><small> {many ? say('newService.sharesVisitors') : say('newService.leadsVisitors')}</small></span></div><i className={clear ? 'port-pipe on' : 'port-pipe'} aria-hidden="true" /></>}
        {end(many ? say('serviceForm.firstCopyListens') : say('serviceForm.appListens'), d.ports, '3000', own, (ports) => set({ ports }))}
      </div>
      {same && <p className="problem after-map">{say('serviceForm.visitorsKeepPortSo', { own })}<button type="button" className="soft" onClick={() => set({ ports: String(own + 1) })}>{say('serviceForm.startCopies', { own: own + 1 })}</button></p>}
      {missing && <div className="strip after-map"><p><b>{many ? say('serviceForm.copiesNeedFlue') : say('serviceForm.portNeedsFlue', { from })}</b><small>{say(many ? 'newService.sharesMemory' : 'newService.leadsMemory')}</small></p><button type="button" className="soft" disabled={!!adding} onClick={() => void addFlue(80, 443, false)}>{adding ? <i className="spinner" /> : say('serviceForm.addFlue')}</button></div>}
      {many && !missing && !locked && !front && <p className="strip caution"><Icon name="warning" size={22} /><span>{say('newService.portItselfVisitorsOnly', { own })}</span></p>}
      {flue?.version && locked && <div className="strip after-map"><p>{say('serviceForm.passwordShowsWhichPorts')}</p><button type="button" className="soft" onClick={unlock}>{say('dockApps.show')}</button></div>}
      {typeof answer === 'string' && <p className="problem after-map">{answer}{newer && <TextButton onClick={() => open({ is: 'store-app', id: 'stoker' }, 'store')}>{say('dockApps.showStore')}</TextButton>}</p>}
      {uses?.map((u) => <p key={u.port} className="problem after-map" role="alert">{say('serviceForm.portUsedBy', { port: u.port, holderOf: holderOf(u) })}{u.free && <button type="button" className="soft" onClick={() => set(movePort(d, u.port, u.free!))}>{say('serviceForm.use', { free: u.free })}</button>}</p>)}
      {[...names].map(([name, { url }]) => <button key={name} type="button" className="row url" onClick={() => copy(url, say('https.addressCopied'))}><Icon name={url.startsWith('https') ? 'lock' : 'network'} size={20} /><span className="row-text"><b>{url.replace(/^https?:\/\//, '')}</b></span><Icon name="copy" size={20} /></button>)}
      {outside > 0 && outside < 65536 && (from > 0 || !names.size) && <button type="button" className="row url" onClick={() => copy(webAddress(outside), say('https.addressCopied'))}><Icon name="network" size={20} /><span className="row-text"><b>{webAddress(outside).replace('http://', '')}</b>{many && direct && <small>{say('serviceForm.onlyFirstCopy')}</small>}</span><Icon name="copy" size={20} /></button>}
      {led && !names.size && service && settings && own > 0 && <TextButton onClick={() => void openSite({ host: null, app: service })}>{say('service.giveWebAddress')}</TextButton>}
      {knowsFlue() && (
        <div className="card">
          <div className="stepper-row" ref={row}><span className="row-text full"><b>{say('serviceCopies.copies')}</b><small>{once ? say('serviceCopies.appRunsOnce') : !single ? say('serviceCopies.appWithOnePort') : many ? say('serviceCopies.ifOneFailsOr') : say('serviceCopies.withTwoOrMore')}</small></span>
            <span className="steps-by"><button type="button" aria-label={say('serviceCopies.oneLess')} disabled={d.times <= 1} onClick={() => times(d.times - 1)}>−</button><output key={d.times} aria-live="polite">{d.times}</output><button type="button" aria-label={say('serviceCopies.oneMore')} disabled={once || !single || d.times >= MOST_COPIES} onClick={() => times(d.times + 1)}>+</button></span></div>
        </div>
      )}
      {many && (
        <div className="stack inset">
          <Fan copies={[own || null, ...copies].map((port) => ({ port, up: !port || state(port)[0] !== 'bad' }))} balance={missing || !front ? null : d.balance} />
          <div className="card list balance" role="radiogroup" aria-label={say('serviceCopies.howVisitorsAreShared')}>{(Object.keys(BALANCES) as Balance[]).map((b) => <button key={b} type="button" className="row" role="radio" aria-checked={d.balance === b} onClick={() => { buzz(6); set({ balance: b }) }}><span className="row-text"><b>{BALANCES[b].name}</b><small>{BALANCES[b].about}</small></span><span className="radio" /></button>)}</div>
          <p className="hint">{cores === 1 ? say('newService.copiesOneCore') : say('newService.copiesCores', { cores })}</p>
        </div>
      )}
    </Group>
  )
}

/** Who may use the port, if the device has a firewall. */
function Reach({ port, inner, who, setWho, out, setOut }: { port: number; inner: number | null; who: Place[]; setWho: (to: Place[]) => void; out: boolean; setOut: (to: boolean) => void }) {
  const f = useWall()
  if (!f) return null
  if (!f.on) return port ? <Group title={say('gates.firewall')}><div className="card list"><Row lead={<Badge icon="shield" tint="slate" />} title={say('newService.itIsOff')} note={say('newService.everybodyWhoGetsAs', { port })} end={<TextButton onClick={askToStart}>{say('firewall.turnOn')}</TextButton>} /></div></Group> : null
  const places = placesOf(f)
  return (
    <Group title={say('gates.firewall')} note={port ? `${whoIn(who, places)}.${inner !== null ? say('newService.portBehindStaysClosed', { inner }) : ''}` : undefined}>
      <div className="card list">
        {port > 0 && places.map((p) => <SwitchRow key={p} lead={<Badge icon={SIGNS[p]} tint={who.includes(p) ? 'green' : 'slate'} />} title={PLACES[p].name} note={PLACES[p].who} on={who.includes(p)} onChange={(to) => setWho(toggled(who, p, to))} />)}
        {!f.noLimits && <SwitchRow lead={<Badge icon="leave" tint="blue" />} title={say('serviceReach.mayGoOutInternet')} note={out ? say('newService.updatesEmailOrOther') : say('newService.onlyAnswersVisitorsDevices')} on={out} onChange={setOut} />}
      </div>
    </Group>
  )
}

function ParcelCard({ parcel, runner }: { parcel: Parcel; runner: Runner }) {
  const names = parcel.paths.map((p) => p.slice(p.lastIndexOf('/') + 1))
  const unfit = runner === 'program' ? parcel.entries.find((e) => e.runner === runner && e.problem) : undefined
  return (
    <>
      <div className="card list"><Row lead={<Badge icon={runner === 'node' ? 'node' : 'program'} tint={runner === 'node' ? 'green' : 'amber'} />} title={names.slice(0, 3).join(', ') + (names.length > 3 ? say('newService.andMore', { n: names.length - 3 }) : '')} note={say('files.filesSize', { n: parcel.files, size: bytes(parcel.size) })} /></div>
      {[...parcel.warnings, ...(unfit ? [`${unfit.path}: ${unfit.problem}`] : [])].map((w) => <p key={w} className="strip caution"><Icon name="warning" size={22} />{w}</p>)}
    </>
  )
}

const Picks = ({ looking }: { looking: boolean }) => looking ? <Spinner text={say('serviceForm.lookingThroughFiles')} /> : (
  <div className="card list">
    <Row lead={<Badge icon="folder" tint="blue" />} title={say('choose.aFolder')} note={say('newService.nodeAppWithNode')} end={<Next />} onClick={() => choose(true)} />
    <Row lead={<Badge icon="program" tint="amber" />} title={say('apps.files')} note={say('newService.finishedProgramCanBe')} end={<Next />} onClick={() => choose(false)} />
  </div>
)

// ---- a new one

const DOOR = say('serviceForm.settingFirewall')
const WORK = [say('services.settingUp'), say('services.uploading'), say('services.starting'), THROUGH, DOOR]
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
  // Whoever comes from a new web address may have typed its name already.
  const [host, setHost] = useState(() => (place.at === 'new' && place.host) || '')
  const { flue, settings: f } = useFlue()
  const has = (name: string) => !!parcel?.paths.some((p) => p.endsWith(`/${name}`))
  const isWebsite = knowsFlue() && !madeName() && has('index.html') && !has('package.json')
  const name = host.trim().toLowerCase()
  const began = useRef(false)
  const own = parseInt(draft.ports) || 0
  const outside = parseInt(draft.forward) || own
  const busy = run?.state === 'busy'
  // Back from another page, it goes on as it was.
  useEffect(() => { if (useServices.getState().place.at !== 'new') goTo({ at: 'new' }) }, [])
  // leaveForm may ask first, and then says through the place that it is over.
  useEffect(() => {
    if (place.at === 'new') began.current = true
    else if (began.current) drop('new-service')
  }, [place])
  useBack(true, () => {
    if (busy) return tell({ text: say('newService.oneMomentStillWork') })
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
    const wrong = typeof config === 'string' ? config : !parcel && !config.dir ? say('serviceForm.fillFolderDeviceWhere') : (entry?.problem ?? null)
    const noName = name ? (hostTrouble(name) ?? (own ? null : say('serviceForm.fillPortAppListens'))) : null
    setProblem(wrong ?? noName)
    if (wrong || noName || typeof config === 'string') return buzz(40)
    setChecking(true)
    const clash = await portTrouble(config)
    setChecking(false)
    if (clash) { setProblem(clash); buzz(40); return setStep('setup') }
    setId(config.name)
    setStep('launch')
    setRun({ state: 'busy', text: WORK[0]!, part: null })
    const why = await launch(config, parcel, (text, part) => setRun({ state: 'busy', text, part }), { times: draft.times, balance: draft.balance, host: name || undefined })
    if (!why && wall?.on) {
      setRun({ state: 'busy', text: DOOR, part: null })
      setHeld(await openFor(config.name, [...(own && own !== outside ? [{ port: own, open: [] }] : []), ...(outside ? [{ port: outside, open: who }] : [])], placesOf(wall).filter((p) => out || p !== 'internet')))
    }
    buzz(why ? 40 : 18)
    setRun(why ? { state: 'failed', why, log: madeName() } : { state: 'done' })
  }

  const steps = (at: number) => <ol className="steps" aria-label={say('newService.step3', { at: at + 1 })}>{[say('apps.files'), say('serviceForm.setup'), say('serviceForm.launch')].map((name, i) => <li key={name} className={i < at || run?.state === 'done' ? 'done' : ''} aria-current={i === at ? 'step' : undefined}><i />{name}</li>)}</ol>
  if (step === 'files') return (
    <>
      <Bar title={say('serviceForm.newService')} />
      {steps(0)}
      <Scroll>
        <Empty icon="upload" title={say('newService.whereApp')} text={say('newService.nothingBuiltDeviceSo')} />
        <Group title={say('newService.onThisPhone')}><Picks looking={looking} /></Group>
        <Group title={say('newService.deviceAlready')}><div className="card list"><Row lead={<Badge icon="board" tint="teal" />} title={say('newService.useFolderThere')} note={say('newService.filesStayWhereThey')} end={<Next />} onClick={() => { setOnPi(true); setStep('setup') }} /></div></Group>
      </Scroll>
    </>
  )
  if (step === 'setup') return (
    <form className="contents" onSubmit={(e) => { e.preventDefault(); void go() }}>
      <Bar title={say('serviceForm.newService')} />
      {steps(1)}
      <Scroll>
        {parcel && <ParcelCard parcel={parcel} runner={draft.runner} />}
        {isWebsite && <div className="strip after-map"><p><b>{say('serviceForm.looksLikeWebsite')}</b><small>{say('serviceForm.plainPagesNeedNo')}</small></p><button type="button" className="soft" onClick={() => { const { paths, name } = parcel!; leaveForm(); drop('new-service'); void openSite({ host: null, website: true, paths, name }) }}>{say('site.putOnline')}</button></div>}
        <Setup draft={draft} set={change} entries={parcel?.entries ?? []} needsFolder={onPi} host={name}>
          {f && <Group title={say('serviceForm.webAddress')} note={say('newService.notNeededWorksEvery')}><Field label={say('bluetooth.name')} kind="url" value={host} hint={`${idFor(draft.name || 'my-app')}.local`} onChange={(t) => { setProblem(null); setHost(t) }} end={!host && draft.name ? <button type="button" className="peek" onClick={() => setHost(`${idFor(draft.name)}.local`)}>{say('serviceForm.useThis')}</button> : undefined} /></Group>}
          <Reach port={outside < 65536 ? outside : 0} inner={own && own !== outside ? own : null} who={who} setWho={setWho} out={out} setOut={setOut} />
        </Setup>
      </Scroll>
      <footer className="thumb">{problem && <p className="problem" role="alert">{problem}</p>}<button className="strong wide" disabled={checking}>{checking ? <i className="spinner" /> : <Icon name="play" size={22} />}{checking ? say('newService.checkingPorts') : say('serviceForm.launch')}</button></footer>
    </form>
  )
  const port = outside
  const address = f && name ? urlOf(f, { host: name }, webHost()) : webAddress(port)
  return (
    <>
      <Bar title={draft.name} />
      {steps(2)}
      {run?.state === 'failed' ? (
        <>
          <div className="service-head"><p className="problem" role="alert"><b>{say('newService.doesNotRunYet')}</b>{run.why}</p></div>
          {run.log ? <Log service={{ name: run.log, mine: draft.user === user }} /> : <Scroll>{null}</Scroll>}
          <footer className="thumb two"><button className="soft" onClick={() => setStep('setup')}>{say('serviceForm.changeSetup')}</button><button className="strong" onClick={() => void go()}>{say('appWindow.tryAgain')}</button></footer>
        </>
      ) : run?.state === 'done' ? (
        <>
          <Scroll>
            <section className="hero green"><span className="disc"><Icon name="check" size={44} /></span><h2>{say('serviceForm.isRunning', { name: draft.name })}</h2><p>{draft.autostart ? say('serviceForm.stokerKeepsRunningStarts') : say('serviceForm.stokerKeepsRunning')}{draft.times > 1 && say('newService.runsCopies', { times: draft.times })}</p></section>
            {port > 0 && <div className="card list"><Row lead={<Badge icon="network" tint="blue" />} title={address.replace('http://', '')} note={say('newService.tapOpen')} end={<Next />} onClick={() => openUrl(address)} />{wall?.on && <Row lead={<Badge icon="shield" tint={held ? 'green' : 'brick'} />} title={held ? whoIn(who, placesOf(wall)) : say('newService.firewallDidNotChange')} note={held ? undefined : say('newService.openPortFirewallPage')} />}</div>}
          </Scroll>
          <footer className="thumb"><button className="strong wide" onClick={() => { goTo({ at: 'list' }); setTimeout(() => open({ is: 'service', name: id }, 'services')) }}>{say('serviceForm.showService')}</button></footer>
        </>
      ) : (
        <>
          <Scroll>
            <section className="hero amber"><span className="disc busy"><Icon name="upload" size={40} /></span><h2>{say('serviceForm.launching', { name: draft.name })}</h2></section>
            <ul className="card work-list">{WORK.filter((w) => (parcel || w !== 'Uploading') && (w !== DOOR || wall?.on) && (w !== THROUGH || (flue?.version && (outside !== own || name || draft.times > 1)))).map((name, i, all) => {
              const at = run ? all.indexOf(run.text) : 0
              const part = run?.state === 'busy' && i === at ? run.part : null
              return <li key={name} className={i < at ? 'done' : i === at ? 'now' : ''}><i>{i < at ? <Icon name="check" size={18} /> : i === at && <span className="spinner" />}</i><span>{name}{part !== null && <small>{Math.round(part * 100)}%</small>}</span>{part !== null && <span className="meter"><i style={{ width: `${part * 100}%` }} /></span>}</li>
            })}</ul>
          </Scroll>
          {run?.state === 'busy' && run.text === 'Uploading' && <footer className="thumb"><button className="soft wide" onClick={stopSending}>{say('devicePicker.stop')}</button></footer>}
        </>
      )}
    </>
  )
}

// ---- one that is there

const useOne = (name: string) => { useList(); return useServices((s) => s.list?.services.find((x) => x.name === name)) }

export function ServiceSettings({ name }: { name: string }) {
  const s = useOne(name)
  return s ? <Settings service={s} /> : <><Bar title={say('apps.settings')} /><Spinner text={say('newService.readingService')} /></>
}

function Settings({ service: s }: { service: Service }) {
  const [draft, setDraft] = useState<Draft | null>(null)
  const [before, setBefore] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (draft) return
    let mine = true
    setupOf(s).then(({ config, balance }) => { if (mine) { const d = draftOf(config, balance); setDraft(d); setBefore(JSON.stringify(d)) } }, (e) => mine && setProblem(toSshError(e).message))
    return () => void (mine = false)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once: a new list every two seconds must not undo what you type
  }, [s.name])
  const same = !draft || JSON.stringify(draft) === before
  useBack(!same, () => ask({ title: say('newService.dropChanges'), text: say('newService.settingsStayAsThey', { titleOf: titleOf(s) }), answers: [{ label: say('services.goBack') }, { label: say('store.dontSave'), run: leavePage }] }))
  async function save(restart: boolean) {
    const config = configOf(draft!)
    if (typeof config === 'string') { buzz(40); return setProblem(config) }
    setBusy(true)
    // Saved for later, a port may still be in use now.
    const wrong = (restart && (await portTrouble(config))) || (await saveChanges(s, config, restart, { times: draft!.times, balance: draft!.balance }))
    setBusy(false)
    setProblem(wrong)
    if (wrong) return buzz(40)
    setBefore(JSON.stringify(draft))
    leavePage()
  }
  // A new name, more copies or another way in need no new start.
  const [old, now] = same ? ['', ''] : [configOf(JSON.parse(before) as Draft), configOf(draft!)]
  const live = typeof old !== 'string' && typeof now !== 'string' && sameRun(old, now)
  return (
    <form className="contents" onSubmit={(e) => { e.preventDefault(); void save(!live) }}>
      <Bar title={say('apps.settings')} note={titleOf(s)} />
      <Scroll>{draft ? <Setup draft={draft} set={(part) => { setProblem(null); setDraft({ ...draft, ...part }) }} fixed entries={[]} /> : !problem && <Spinner text={say('service.readingSettings')} />}{!draft && problem && <p className="problem">{problem}</p>}</Scroll>
      {draft && !same && (
        <footer className={live ? 'thumb' : 'thumb two wraps'}>
          {problem && <p className="problem" role="alert">{problem}</p>}
          {!live && <button type="button" className="soft" disabled={busy} onClick={() => void save(false)}>{say('newService.forLater')}</button>}
          <button className={live ? 'strong wide' : 'strong'} disabled={busy}>{busy && <i className="spinner" />}{live ? say('site.save') : s.pid === null ? say('newService.saveStart') : say('newService.saveRestart')}</button>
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
  useBack(true, () => { if (run) return tell({ text: say('newService.oneMomentStillWork') }); goTo({ at: 'list' }); leavePage() })
  if (!s) return <><Bar title={say('site.newVersion')} /><Spinner text={say('newService.readingService')} /></>
  async function go() {
    setProblem(null)
    setRun({ text: say('services.uploading'), part: 0 })
    const wrong = await replaceFiles(s!, parcel!, (text, part) => setRun({ text, part }))
    setRun(null)
    if (wrong) { buzz(40); return setProblem(wrong) }
    goTo({ at: 'list' })
    tell({ text: say('newService.hasNewVersion', { titleOf: titleOf(s!) }) })
    leavePage()
  }
  return (
    <>
      <Bar title={say('site.newVersion')} note={titleOf(s)} />
      <Scroll>
        <p className="lead"><small>{say('newService.filesWithSameName')}</small></p>
        {problem && <p className="problem" role="alert">{problem}</p>}
        {parcel && <ParcelCard parcel={parcel} runner={s.runner} />}
        {run ? <div className="card work-list one" role="status"><span>{run.text}…{run.part !== null && <small>{Math.round(run.part * 100)}%</small>}</span>{run.part !== null && <span className="meter"><i style={{ width: `${run.part * 100}%` }} /></span>}</div> : <Group title={parcel ? say('newService.orChooseOthers') : say('files.fromPhone')}><Picks looking={looking} /></Group>}
      </Scroll>
      {parcel && <footer className="thumb">{run ? <button className="soft wide" disabled={run.text !== 'Uploading'} onClick={stopSending}>{say('devicePicker.stop')}</button> : <button className="strong wide" onClick={() => void go()}><Icon name="upload" size={22} />{say('newService.sendRestart')}</button>}</footer>}
    </>
  )
}
