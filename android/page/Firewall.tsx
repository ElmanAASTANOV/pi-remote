/** Who may reach which app of the device, and where the apps may go. */
import { useEffect, useState, type ReactNode } from 'react'
import { count, list, say } from '../../src/language'
import { askToStart, dontStart, lettingIn, loadFirewall, removeRule, saveRule, setOut, setPorts, start, useFirewall } from '../../src/firewall'
import { doorsIn, holderIn, inOf, keyOf, PLACES, placesOf, portsText, readPorts, spareDoors, toggled, whereTo, whoIn, type Door, type Firewall, type Kind, type NetApp, type Place, type Rule } from '../../src/probe/firewall'
import { isResting } from '../../src/rest'
import { useApp } from '../../src/store'
import { BoardView } from './Board'
import { Icon, type IconName } from '../../src/ui/icons'
import { THINK } from '../../src/guard'
import { askToTurnFirewallOff, flipPort, letIn, setFresh } from './careful'
import { Badge, Bar, buzz, Chips, Field, FormSheet, Group, Row, Scroll, Sheet, Spinner, SwitchRow, TextButton, Trial, useEvery } from './parts'

const SIGNS: Record<Place, IconName> = { home: 'home', tailscale: 'mesh', internet: 'network' }
const NEW = '+'

export function FirewallPage() {
  const { firewall: f, problem, until } = useFirewall()
  const [chosen, setChosen] = useState<string | null>(null)
  const [draft, setDraft] = useState<Rule | null>(null)
  // Programs come and go, and so do their ports.
  useEvery(loadFirewall, 5)
  const edit = !!f?.on && !f.other
  const places = f ? placesOf(f) : []
  return (
    <>
      <Bar title={say('firewall.firewall')} note={!f ? say('firewall.reading') : f.other ? say('firewall.looksAfterPorts', { other: f.other }) : f.on ? say('wifiMenu.on') : say('firewall.offEveryPortOpen')} />
      <Scroll onRefresh={loadFirewall}>
        {problem && <p className="problem" role="alert">{problem}</p>}
        {f?.broken && !until && <p className="problem" role="alert">{say('firewall.firewallShouldBeBut')}</p>}
        {!f ? !problem && <Spinner text={say('firewall.lookingPorts')} /> : (
          <>
            <Scene f={f} />
            <Trial until={until} text={say('firewall.checkingPhoneStillReaches')} />
            {f.other ? <p className="strip"><Icon name="shield" size={22} />{say('firewallScene.hasAlready')}</p>
              : f.on ? <div className="card list"><SwitchRow lead={<Badge icon="shield" tint="berry" />} title={say('firewall.firewall')} note={f.sentAway === null ? say('wifiMenu.on') : say('firewall.sentAway', { value: count(f.sentAway) })} on disabled={!!until} onChange={() => void askToTurnFirewallOff()} /></div>
                : <button className="strong wide" disabled={!!until} onClick={askToStart}><Icon name="shield" size={22} />{say('firewall.turnFirewall')}</button>}
            {edit && spareDoors(f).map(({ app, spare, front }) => (
              <div key={spare.port} className="strip spare"><p><b>{say('firewall.hasTwoWays', { title: app.title })}</b><small>{say('firewall.visitorsUsePortNobody', { port: front.port, port2: spare.port })}</small></p><button className="soft" onClick={() => void setPorts([{ port: spare.port, open: [] }])}>{say('firewall.close', { port: spare.port })}</button></div>
            ))}
            <Group title={edit ? say('firewall.yourApps') : say('firewall.portsUse')} action={edit && <TextButton onClick={() => setDraft(newRule(f))}>{say('firewall.newRule')}</TextButton>}>
              <div className="card list">
                {f.apps.map((a) => (
                  <Line key={keyOf(a)} lead={<Badge icon={a.doors.some((d) => d.fixed.length) ? 'lock' : a.runner === 'node' ? 'node' : 'program'} tint={a.doors.some((d) => d.fixed.length) ? 'slate' : a.runner === 'node' ? 'green' : 'teal'} />} title={a.title}
                    ports={a.doors.map((d) => ({ port: String(d.port), open: edit ? d.open : null }))} text={f.other ? say('firewall.decidesWhoCanReach', { other: f.other }) : !f.on ? say('firewall.everybodyCanReach') : a.doors.length ? whoIn(inOf(a), places) : say('firewall.nobodyHasReach')} onClick={edit ? () => setChosen(keyOf(a)) : undefined} />
                ))}
                {edit && f.own.map((r) => <Line key={r.id} lead={<Badge icon="edit" tint="violet" />} title={r.title} ports={[{ port: portsText(r), open: r.in }]} text={whoIn(r.in, places)} onClick={() => setChosen(r.id)} />)}
                {edit && <Line lead={<Badge icon="plus" tint="blue" />} title={say('firewall.newApps')} ports={[]} text={f.fresh.in.length ? say('firewall.theyStartLike', { value: whoIn(f.fresh.in, places).replace(/it$/, 'them') }) : say('firewall.closedUntilOpenThem2')} onClick={() => setChosen(NEW)} />}
              </div>
            </Group>
            <p className="footnote">
              {f.inside.length > 0 && `${say('firewall.onlyInside', { n: f.inside.length, names: list(f.inside.map((d) => `${d.title} (${d.port})`)) })} `}
              {!f.other && say(f.tailscale ? 'firewall.alwaysWorkTailscale' : 'firewall.alwaysWork')}
            </p>
          </>
        )}
      </Scroll>
      {f && chosen && edit && !draft && <Ways f={f} id={chosen} onClose={() => setChosen(null)} onEdit={setDraft} />}
      {f && draft && <RuleForm key={draft.id} f={f} rule={draft} onClose={() => { setDraft(null); setChosen(null) }} onShow={(id) => { setDraft(null); setChosen(id) }} />}
    </>
  )
}

const Port = ({ port, open }: { port: string; open: Place[] | null }) => <span className={open === null ? 'port' : open.length ? 'port open' : 'port shut'}>{open?.length === 0 && <Icon name="lock" size={13} />}{port}</span>

function Line({ lead, title, ports, text, onClick }: { lead: ReactNode; title: string; ports: { port: string; open: Place[] | null }[]; text: string; onClick?: () => void }) {
  return <Row lead={lead} title={title} note={text} onClick={onClick} end={ports.length > 0 && <span className="ports">{ports.map((p) => <Port key={p.port} {...p} />)}</span>} />
}

// ---- the picture: visitors come down to the wall, each with the port they ask for, and apps go out

const WALK = 3000
interface Walker { port: number | null; open: Place[] }

function Scene({ f }: { f: Firewall }) {
  const model = useApp((s) => s.info!.model)
  const places = placesOf(f)
  const state = f.other ? 'other' : f.on ? 'on' : 'off'
  const walkers = f.apps.flatMap((a): Walker[] => [...a.doors.map((d) => ({ port: d.port, open: f.on ? d.open : places })), ...(a.out ? [{ port: null, open: f.on ? a.out : places }] : [])])
  const open = doorsIn(f).filter((d) => d.open.length > 0).length
  return (
    <section className={`fw is-${state}`}>
      <h2>{f.other ? say('firewallScene.isInCharge', { other: f.other }) : f.on ? say('firewall.portsOpen', { n: open }) : say('firewallScene.everybodyEveryPort')}</h2>
      <div className="fw-lanes">{places.map((p, i) => <Lane key={p} place={p} f={f} walkers={walkers} at={i} still={f.other !== null} />)}</div>
      <div className="fw-board"><BoardView model={model} /></div>
    </section>
  )
}

function Lane({ place, f, walkers, at, still }: { place: Place; f: Firewall; walkers: Walker[]; at: number; still: boolean }) {
  const [turn, setTurn] = useState(-1)
  useEffect(() => {
    // Without motion, the words above it say the same.
    if (still || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let timer: ReturnType<typeof setInterval>
    const begin = setTimeout(() => {
      setTurn(0)
      timer = setInterval(() => { if (!document.hidden && !isResting()) setTurn((t) => t + 1) }, WALK)
    }, 900 + at * (WALK / 3))
    return () => { clearTimeout(begin); clearInterval(timer) }
  }, [at, still])
  const ins = walkers.filter((w) => w.port !== null)
  const comes = ins.filter((w) => w.open.includes(place)).length
  const walker = turn < 0 || !walkers.length ? undefined : walkers[(turn + at * 2) % walkers.length]
  const passes = walker?.open.includes(place)
  return (
    <div className={comes ? 'lane' : 'lane shut'}>
      <span className="lane-from"><i><Icon name={SIGNS[place]} size={23} /></i><b>{PLACES[place].short}</b><small>{f.other ? '' : !f.on ? (place === 'internet' ? say('firewallScene.ifRouterLets') : say('firewall.getsIn')) : comes ? say('firewall.ofPorts', { comes, n: ins.length }) : say('firewall.staysOut')}</small></span>
      <div className="road" aria-hidden="true">
        <span className={walker ? (passes ? 'wall opens' : 'wall holds') : 'wall'} key={walker ? turn : 'still'}><i /><i /></span>
        {walker && <b key={`w${turn}`} className={`visitor ${walker.port === null ? 'out' : 'in'} ${passes ? 'goes' : 'stays'}`}>{walker.port ?? <Icon name="up" size={16} />}</b>}
      </div>
    </div>
  )
}

// ---- the ways in and out of one app

const Places = ({ places, open, fixed = [], text, onFlip }: { places: Place[]; open: Place[]; fixed?: Place[]; text: 'who' | 'what'; onFlip: (place: Place, to: boolean) => void }) => (
  <div className="card list">{places.map((p) => <SwitchRow key={p} lead={<span className={open.includes(p) ? 'row-sign on' : 'row-sign'}><Icon name={SIGNS[p]} size={21} /></span>} title={PLACES[p].name} note={fixed.includes(p) ? say('firewall.areConnectedWay') : PLACES[p][text]} on={open.includes(p)} disabled={fixed.includes(p)} onChange={(to) => onFlip(p, to)} />)}</div>
)
const Head = ({ icon, title, note }: { icon: IconName; title: ReactNode; note: string }) => <p className="way-head"><Icon name={icon} size={20} /><b>{title}</b><small>{note}</small></p>

function Ways({ f, id, onClose, onEdit }: { f: Firewall; id: string; onClose: () => void; onEdit: (rule: Rule) => void }) {
  const places = placesOf(f)
  const app = f.apps.find((a) => keyOf(a) === id)
  const rule = f.own.find((r) => r.id === id)
  const title = app?.title ?? rule?.title ?? say('firewall.newApps')
  // It is gone in the meantime, here or by its removal.
  useEffect(() => { if (!app && !rule && id !== NEW) onClose() }, [app, rule, id])
  if (!app && !rule && id !== NEW) return null
  return (
    <Sheet label={title} onClose={onClose}>
      <div className="sheet-form ways">
        <h2>{title}</h2>
        {app ? <AppWays app={app} places={places} /> : rule ? (
          <>
            <Head icon="enter" title={<>{say('firewall.inAt')} <Port port={portsText(rule)} open={rule.in} /></>} note={whoIn(rule.in, places)} />
            <Places places={places} open={rule.in} text="who" onFlip={(p, to) => flipIn(rule, p, to, (r) => void saveRule(r))} />
            <Head icon="leave" title={say('firewall.out')} note={say('firewall.whereDeviceMayUse')} />
            <Places places={places} open={rule.out} text="what" onFlip={(p, to) => void saveRule({ ...rule, out: toggled(rule.out, p, to) })} />
            <div className="answers"><button className="harm" onClick={() => removeRule(rule)}>{say('firewall.remove')}</button><button className="soft" onClick={() => onEdit(rule)}>{say('firewall.edit')}</button></div>
          </>
        ) : (
          <>
            <Head icon="enter" title={say('firewall.in')} note={say('firewall.whoMayUsePort')} />
            <Places places={places} open={f.fresh.in} text="who" onFlip={(p, to) => setFresh('in', toggled(f.fresh.in, p, to))} />
            <Head icon="leave" title={say('firewall.out')} note={f.noLimits ? say('firewall.alwaysOpen2', { noLimits: f.noLimits }) : say('firewall.whereNewServiceMay')} />
            {!f.noLimits && <Places places={places} open={f.fresh.out} text="what" onFlip={(p, to) => setFresh('out', toggled(f.fresh.out, p, to))} />}
          </>
        )}
      </div>
    </Sheet>
  )
}

/** Also on the page of a service. */
export function AppWays({ app: a, places }: { app: NetApp; places: Place[] }) {
  // The port behind another one stays closed. Nobody needs it.
  const front = (d: Door) => a.doors.find((x) => x.to === d.port)
  return (
    <>
      {!a.doors.length && <Head icon="enter" title={say('firewall.in')} note={say('firewall.hasNoPortSoThere')} />}
      {a.doors.map((d) => (
        <div key={d.port} className="way-block">
          <Head icon="enter" title={<>{say('firewall.inAt')} <Port port={String(d.port)} open={d.open} /></>} note={front(d) ? say('firewall.visitorsUsePortSo', { port: front(d)!.port }) : whoIn(d.open, places)} />
          <Places places={places} open={d.open} fixed={d.fixed} text="who" onFlip={(p, to) => flipPort(d.port, p, to)} />
        </div>
      ))}
      <Head icon="leave" title={say('firewall.out')} note={a.out && a.group ? whereTo(a.out, places) : say('firewall.alwaysOpen3', { why: a.why ?? '' })} />
      {a.out && a.group && <Places places={places} open={a.out} text="what" onFlip={(p, to) => void setOut(a.group!, toggled(a.out!, p, to))} />}
    </>
  )
}

function flipIn(r: Rule, place: Place, to: boolean, set: (rule: Rule) => void) {
  const run = () => set({ ...r, in: toggled(r.in, place, to) })
  if (place === 'internet' && to) letIn(...lettingIn([portsText(r)], r.title), run)
  else run()
}

// ---- a rule made by hand

const KNOWN: { title: string; port: number; kind: Kind }[] = [
  { title: say('ruleForm.website'), port: 80, kind: 'tcp' }, { title: say('ruleForm.secureWebsite'), port: 443, kind: 'tcp' }, { title: 'Home Assistant', port: 8123, kind: 'tcp' }, { title: say('ruleForm.sharedFolders'), port: 445, kind: 'tcp' },
  { title: 'MQTT', port: 1883, kind: 'tcp' }, { title: 'Pi-hole DNS', port: 53, kind: 'both' }, { title: 'Minecraft', port: 25565, kind: 'tcp' }, { title: 'WireGuard', port: 51820, kind: 'udp' },
]
/** Both ways are open at first. Only the internet has to be let in by hand. */
const newRule = (f: Firewall): Rule => ({ id: `rule-${Date.now().toString(36)}`, title: '', from: 0, to: 0, kind: 'tcp', in: placesOf(f).filter((p) => p !== 'internet'), out: placesOf(f) })

function RuleForm({ f, rule, onClose, onShow }: { f: Firewall; rule: Rule; onClose: () => void; onShow: (id: string) => void }) {
  const [r, set] = useState(rule)
  const [text, setText] = useState(rule.from ? portsText(rule) : '')
  const old = f.own.some((x) => x.id === rule.id)
  const ports = readPorts(text)
  const holder = typeof ports === 'string' ? null : holderIn(f, { ...ports, kind: r.kind }, r.id)
  const known = KNOWN.filter((k) => !holderIn(f, { from: k.port, to: k.port, kind: k.kind }, r.id))
  const places = placesOf(f)
  return (
    <FormSheet title={old ? say('ruleForm.editRule') : say('firewall.newRule')} text={say('firewall.portNoAppList')} button={old ? say('site.save') : say('backup.add')} onClose={onClose} run={() => {
      if (typeof ports === 'string') return ports
      if (holder) return say('ruleForm.portBelongsChangeThere', { port: holder.port, title: holder.title })
      void saveRule({ ...r, ...ports, title: r.title.trim() || known.find((k) => k.port === ports.from && ports.to === ports.from)?.title || say('firewall.port2', { ports: portsText(ports) }) })
    }}>
      {!old && <div className="chips edge">{known.map((k) => <button type="button" key={k.port} aria-pressed={text === String(k.port)} onClick={() => { buzz(6); setText(String(k.port)); set({ ...r, title: k.title, kind: k.kind }) }}>{k.title}</button>)}</div>}
      <Field label={say('devicePicker.port')} value={text} onChange={setText} hint={say('firewall.n8123Or50005010')} />
      {holder && <div className="strip"><p>{say('firewall.portBelongs', { port: holder.port, title: holder.title })}</p><button type="button" className="soft" onClick={() => onShow(holder.key)}>{say('appWindow.showIt')}</button></div>}
      <Field label={say('bluetooth.name')} value={r.title} onChange={(t) => set({ ...r, title: t.slice(0, 40) })} hint={say('ruleForm.whatIsItFor')} />
      <Chips label={say('domainCheck.type')} value={r.kind} onChange={(kind) => set({ ...r, kind })} options={[{ value: 'tcp', name: 'TCP' }, { value: 'udp', name: 'UDP' }, { value: 'both', name: say('ruleForm.both') }]} />
      <Head icon="enter" title={say('firewall.in')} note={say('firewall.whoMayUsePort2')} />
      <Places places={places} open={r.in} text="who" onFlip={(p, to) => flipIn(r, p, to, set)} />
      <Head icon="leave" title={say('firewall.out')} note={say('firewall.whereDeviceMayUse')} />
      <Places places={places} open={r.out} text="what" onFlip={(p, to) => set({ ...r, out: toggled(r.out, p, to) })} />
    </FormSheet>
  )
}

/** Says what changes before the firewall is turned on. */
export function FirewallSheets() {
  const { starting, firewall } = useFirewall()
  return starting && firewall ? <Start f={firewall} /> : null
}

function Start({ f }: { f: Firewall }) {
  const spare = spareDoors(f)
  const [shut, setShut] = useState(() => spare.map((s) => s.spare.port))
  const stays = f.apps.flatMap((a) => a.doors.filter((d) => !shut.includes(d.port) && d.open.length > 0).map((d) => `${a.title} (${d.port})`))
  return (
    <FormSheet title={say('firewall.turnFirewall')} sign={<span className="sheet-sign"><Icon name="shield" size={32} /></span>} button={say('firewall.turnOn')} wait={THINK} onClose={dontStart} run={() => void start(shut)}>
      <ul className="promises">
        <li><Icon name="check" size={20} /><p><b>{say('firewall.appsKeepWorking')}</b><small>{say(f.tailscale ? 'firewall.homeTailscaleCanStill' : 'firewall.homeCanStill', { ports: list(stays) })}</small></p></li>
        <li className="no"><Icon name="close" size={18} /><p><b>{say('firewall.internetStaysOut')}</b><small>{say('firewall.evenIfRouterLetsSomebody')}</small></p></li>
        <li><Icon name="lock" size={19} /><p><b>{say('firewall.cantLockYourselfOut')}</b><small>{say('firewall.sshStaysOpenIfPhone')}</small></p></li>
      </ul>
      {spare.length > 0 && <div className="card list">{spare.map(({ app, spare: s, front }) => <SwitchRow key={s.port} title={say('firewall.closePort', { port: s.port })} note={say('firewall.visitorsUsePort', { title: app.title, port: front.port })} on={shut.includes(s.port)} onChange={(on) => setShut(on ? [...shut, s.port] : shut.filter((p) => p !== s.port))} />)}</div>}
    </FormSheet>
  )
}
