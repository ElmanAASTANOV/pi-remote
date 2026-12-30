import { useEffect, useState, type ReactNode } from 'react'
import { askToStart, askToStop, flipPort, loadFirewall, removeRule, saveRule, careful, setFresh, setOut, setPorts, useFirewall } from '../../firewall'
import { asApp, doorsIn, inOf, keyOf, PLACES, placesOf, portsText, spareDoors, toggled, whereTo, whoIn, type Door, type Firewall, type NetApp, type Place, type Rule, type Way } from '../../probe/firewall'
import { useApp } from '../../store'
import { Icon } from '../icons'
import { useSeen } from '../Monitor'
import { RunnerTile } from '../ServiceParts'
import { Choices, Panel, PLACE_SIGNS, PortLabel } from './FirewallParts'
import { Scene } from './FirewallScene'
import { newRule, RuleForm } from './RuleForm'
import { Page, Switch, Tile } from './parts'
import { COMPUTER } from '../../system'

const several = (n: number) => (n === 1 ? '1 port' : `${n} ports`)
const NEW = '+'

/** Who may reach which app of the device, and where the apps may go. */
export function FirewallPage() {
  const { firewall: f, problem, refused, until } = useFirewall()
  const [near, setNear] = useState<string | null>(null)
  const [chosen, setChosen] = useState<string | null>(null)
  const seen = useSeen('settings')
  useEffect(() => {
    if (!seen) return
    void loadFirewall()
    // Programs come and go, and so do their ports.
    const timer = setInterval(() => void loadFirewall(), 5000)
    return () => clearInterval(timer)
  }, [seen])
  const [draft, setDraft] = useState<Rule | null>(null)
  const model = useApp((s) => s.info!.model)
  const open = f ? doorsIn(f).filter((d) => d.open.length > 0).length : 0
  const shown = near ?? chosen
  return (
    <Page icon="shield" tint="brick" title="Firewall"
      about={!f ? 'Reading…' : f.other ? `${f.other} looks after the ports` : f.on ? `On, ${several(open)} open` : 'Off, every port is open'}
      actions={f && !f.other && <Switch on={f.on} label="Firewall" disabled={!!until} onChange={(to) => (to ? askToStart() : askToStop())} />}>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {refused && <p className="problem" role="alert">{refused}</p>}
      {f?.broken && !until && <p className="problem" role="alert">The firewall should be on, but the device could not start it. Every port is open. Turn it on again.</p>}
      {!f && !problem && <div className="reading"><span className="spinner" /> Looking at the ports…</div>}
      {f && (
        <>
          <Scene f={f} model={model} app={draft ? asApp({ ...draft, title: draft.title || 'New rule' }) : (f.apps.find((a) => keyOf(a) === shown) ?? f.own.filter((r) => r.id === shown).map(asApp)[0] ?? null)} />
          {!f.other && <Trial until={until} />}
          {!draft && !f.other && f.on && spareDoors(f).map(({ app, spare, front }) => (
            <section key={spare.port} className="fw-spare">
              <span className="fw-two" aria-hidden="true"><i>{front.port}</i><i>{spare.port}</i></span>
              <p><b>{app.title} has two ways in</b><small>Visitors use port {front.port}. Nobody needs port {spare.port}.</small></p>
              <button className="pill" onClick={() => void setPorts([{ port: spare.port, open: [] }])}>Close {spare.port}</button>
            </section>
          ))}
          {draft && f.on && !f.other
            ? <RuleForm f={f} rule={draft} set={setDraft} onShow={(key) => { setDraft(null); setChosen(key) }} />
            : <><Apps f={f} chosen={chosen} onChoose={setChosen} onNear={setNear} onRule={setDraft} /><Rest f={f} /></>}
        </>
      )}
    </Page>
  )
}

/** Counts down while the device tries new rules. */
function Trial({ until }: { until: number | null }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!until) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(timer)
  }, [until])
  const left = until ? Math.max(0, Math.ceil((until - now) / 1000)) : 0
  return (
    <div className={until ? 'fw-trial on' : 'fw-trial'} role="status">
      {until && (
        <p>
          <span className="fw-clock"><svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15" /><circle key={until} className="run" cx="18" cy="18" r="15" /></svg><b>{left}</b></span>
          <span><b>Checking that this {COMPUTER} can still reach the device…</b><small>If not, the device takes the old rules back by itself.</small></span>
        </p>
      )}
    </div>
  )
}

function Apps({ f, chosen, onChoose, onNear, onRule }: { f: Firewall; chosen: string | null; onChoose: (key: string | null) => void; onNear: (key: string | null) => void; onRule: (rule: Rule) => void }) {
  const places = placesOf(f)
  const edit = f.on && !f.other
  const row = (key: string, sign: ReactNode, title: string, ports: { port: number | string; open: Place[] }[], text: string, ins: Place[], outs: Place[] | null, body: ReactNode) => (
    <li key={key} className={chosen === key && edit ? 'open' : ''} onPointerEnter={() => onNear(key)} onPointerLeave={() => onNear(null)}>
      <button className="fw-row" disabled={!edit} aria-expanded={edit ? chosen === key : undefined} onClick={() => onChoose(chosen === key ? null : key)}>
        {sign}
        <span className="fw-name"><b>{title}</b>{ports.map((p) => <PortLabel key={p.port} port={p.port} open={edit ? p.open : null} />)}<small>{text}</small></span>
        {edit && <><Lights way="in" open={ins} places={places} /><Lights way="out" open={outs} places={places} /><Icon name="chevron" size={15} /></>}
      </button>
      {edit && <div className="fw-fold" inert={chosen !== key}><div><div className="fw-ways">{body}</div></div></div>}
    </li>
  )
  return (
    <section className="fw-apps">
      <header><h3>{edit ? 'Your apps' : 'Ports in use'}</h3>{edit && <><small>Click one to open or close its ways in and out</small><button className="pill" onClick={() => { onNear(null); onRule(newRule(f)) }}><Icon name="plus" size={13} /> New rule</button></>}</header>
      <ul>
        {f.apps.map((a) => {
          const ssh = a.doors.some((d) => d.fixed.length > 0)
          return row(keyOf(a), ssh ? <Tile icon="lock" tint="slate" size={34} /> : a.runner ? <RunnerTile runner={a.runner} size={34} /> : <Tile icon="program" tint="teal" size={34} />,
            a.title, a.doors, f.other ? `${f.other} decides who can reach it` : !f.on ? 'Everybody can reach it' : a.doors.length ? whoIn(inOf(a), places) : 'Nobody has to reach it',
            inOf(a), a.out, <><In app={a} places={places} /><Out app={a} places={places} /></>)
        })}
        {edit && f.own.map((r) => row(r.id, <Tile icon="edit" tint="indigo" size={34} />, r.title, [{ port: portsText(r), open: r.in }], whoIn(r.in, places), r.in, r.out,
          <><RuleWays rule={r} set={(rule) => void saveRule(rule)} places={places} />
            <p className="fw-tools"><button className="pill" onClick={() => { onNear(null); onRule(r) }}><Icon name="edit" size={14} /> Edit</button><button className="pill" onClick={() => removeRule(r)}><Icon name="trash" size={14} /> Remove</button></p></>))}
        {edit && row(NEW, <span className="fw-plus"><Icon name="plus" size={17} /></span>, 'New apps', [], f.fresh.in.length ? `They start like this. ${whoIn(f.fresh.in, places).replace(/it$/, 'them')}` : 'Closed until you open them here', f.fresh.in, f.fresh.out,
          <>
            <Panel way="in" open={places.filter((p) => f.fresh.in.includes(p))} text="Who may use a port that opens later" onSwitch={(to) => setFresh('in', to ? places.filter((p) => p !== 'internet') : [])}>
              <Choices way="in" label="New apps, in" places={places} open={f.fresh.in} onFlip={(p, to) => setFresh('in', toggled(f.fresh.in, p, to))} />
            </Panel>
            {f.noLimits ? <Panel way="out" open={places} text="Where a new service may go" locked="Always open"><p className="fw-none">Always open. {f.noLimits}</p></Panel> : <Panel way="out" open={places.filter((p) => f.fresh.out.includes(p))} text="Where a new service may go" onSwitch={(to) => setFresh('out', to ? places : [])}>
              <Choices way="out" label="New apps, out" places={places} open={f.fresh.out} onFlip={(p, to) => setFresh('out', toggled(f.fresh.out, p, to))} />
            </Panel>}
          </>)}
      </ul>
    </section>
  )
}

/** Three small lights: which places are open one way. */
const Lights = ({ way, open, places }: { way: Way; open: Place[] | null; places: Place[] }) => {
  const lit = (p: Place) => open === null || open.includes(p)
  const names = places.filter(lit).map((p) => PLACES[p].short)
  return (
    <span className={`fw-lights ${way}`} role="img" aria-label={`${way === 'in' ? 'In' : 'Out'}: ${names.join(', ') || 'closed'}`} title={`${way === 'in' ? 'In from' : 'Out to'}: ${names.join(', ') || 'nobody'}`}>
      <small>{way === 'in' ? 'In' : 'Out'}</small>{places.map((p) => <i key={p} className={lit(p) ? 'lit' : ''}><Icon name={PLACE_SIGNS[p]} size={12} /></i>)}
    </span>
  )
}

/** The ways in and out of a rule made by hand. */
export function RuleWays({ rule: r, set, places }: { rule: Rule; set: (rule: Rule) => void; places: Place[] }) {
  const near = places.filter((p) => p !== 'internet')
  const flipIn = (p: Place, to: boolean) => {
    const run = () => set({ ...r, in: toggled(r.in, p, to) })
    if (p === 'internet' && to) careful(`port ${portsText(r)}`, r.title || 'it', run)
    else run()
  }
  return (
    <>
      <Panel way="in" open={places.filter((p) => r.in.includes(p))} text="Who may use this port" onSwitch={(to) => set({ ...r, in: to ? near : [] })}>
        <Choices way="in" label="In" places={places} open={r.in} onFlip={flipIn} />
      </Panel>
      <Panel way="out" open={places.filter((p) => r.out.includes(p))} text="Where the device may use it" onSwitch={(to) => set({ ...r, out: to ? places : [] })}>
        <Choices way="out" label="Out" places={places} open={r.out} onFlip={(p, to) => set({ ...r, out: toggled(r.out, p, to) })} />
      </Panel>
    </>
  )
}

function In({ app: a, places }: { app: NetApp; places: Place[] }) {
  const fixed = a.doors.flatMap((d) => d.fixed)[0]
  if (a.doors.length === 0) return <Panel way="in" open={[]} text="It has no port, so there is no way in" locked="It has no port"><p className="fw-none">Give it a port in Service Manager if somebody has to reach it.</p></Panel>
  // The port behind another one stays closed. Nobody needs it.
  const front = a.doors.filter((d) => !a.doors.some((x) => x.to === d.port))
  const by = (d: Door) => a.doors.find((x) => x.to === d.port)!.port
  return (
    <Panel way="in" open={places.filter((p) => inOf(a).includes(p))} text="Who may use it" locked="Pi Remote comes in here, so one way always stays open"
      onSwitch={fixed ? undefined : (to) => void setPorts(a.doors.map((d) => ({ port: d.port, open: to && front.includes(d) ? places.filter((p) => p !== 'internet') : [] })))}>
      {a.doors.map((d) => (
        <div key={d.port} className="fw-door">
          <p><PortLabel port={d.port} open={d.open} /><small>{!d.open.length && <b>Blocked. </b>}{front.includes(d) ? whoIn(d.open, places) : d.open.length ? `${whoIn(d.open, places)}, but port ${by(d)} is enough` : `Visitors use port ${by(d)} instead`}</small></p>
          <Choices way="in" label={`Port ${d.port}`} places={places} open={d.open} fixed={d.fixed} onFlip={(p, to) => flipPort(d.port, p, to)} />
        </div>
      ))}
      {fixed && <p className="fw-none">You are connected over {PLACES[fixed].in} right now, so that way stays open.</p>}
    </Panel>
  )
}

function Out({ app: a, places }: { app: NetApp; places: Place[] }) {
  if (!a.out || !a.group) return <Panel way="out" open={places} text="Where it may go" locked="Always open"><p className="fw-none">Always open. {a.why}</p></Panel>
  return (
    <Panel way="out" open={places.filter((p) => a.out!.includes(p))} text="Where it may go" onSwitch={(to) => void setOut(a.group!, to ? places : [])}>
      <div className="fw-door">
        <p><small>{whereTo(a.out, places)}</small></p>
        <Choices way="out" label="Out" places={places} open={a.out} onFlip={(p, to) => void setOut(a.group!, toggled(a.out!, p, to))} />
      </div>
      <p className="fw-none">{a.doors.some((d) => d.fixed.length > 0) ? "This can't cut you off: whoever signs in still gets answers. Programs you start in the Terminal are not part of it." : 'Visitors still get their answers.'}</p>
    </Panel>
  )
}

const Rest = ({ f }: { f: Firewall }) => (
  <p className="fw-rest">
    <Icon name="check" size={14} />
    <span>
      {f.inside.length > 0 && <>{f.inside.map((d) => `${d.title} (${d.port})`).join(', ')} {f.inside.length === 1 ? 'listens' : 'listen'} only on the device itself, so nobody else can reach {f.inside.length === 1 ? 'it' : 'them'}. </>}
      {!f.other && `Updates of the device, names like pi.local${f.tailscale ? ' and Tailscale' : ''} always work.`}
    </span>
  </p>
)
