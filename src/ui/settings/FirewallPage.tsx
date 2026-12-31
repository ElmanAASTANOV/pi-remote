import { useEffect, useState, type ReactNode } from 'react'
import { say } from '../../language'
import { askToStart, askToStop, flipPort, loadFirewall, removeRule, saveRule, careful, setFresh, setOut, setPorts, lettingIn, useFirewall } from '../../firewall'
import { asApp, doorsIn, inOf, keyOf, PLACES, placesOf, portsText, spareDoors, toggled, whereTo, whoIn, type Door, type Firewall, type NetApp, type Place, type Rule, type Way } from '../../probe/firewall'
import { useApp } from '../../store'
import { Icon } from '../icons'
import { useSeen } from '../Monitor'
import { RunnerTile } from '../ServiceParts'
import { Choices, Panel, PLACE_SIGNS, PortLabel } from './FirewallParts'
import { Scene } from './FirewallScene'
import { newRule, RuleForm } from './RuleForm'
import { Page, Switch, Tile } from './parts'

const several = (n: number) => (n === 1 ? say('firewall.n1Port') : say('firewall.ports', { n }))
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
    <Page icon="shield" tint="brick" title={say('firewall.firewall')}
      about={!f ? say('firewall.reading') : f.other ? say('firewall.looksAfterPorts', { other: f.other }) : f.on ? say('firewall.onOpen', { open: several(open) }) : say('firewall.offEveryPortOpen')}
      actions={f && !f.other && <Switch on={f.on} label={say('firewall.firewall')} disabled={!!until} onChange={(to) => (to ? askToStart() : askToStop())} />}>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {refused && <p className="problem" role="alert">{refused}</p>}
      {f?.broken && !until && <p className="problem" role="alert">{say('firewall.firewallShouldBeBut')}</p>}
      {!f && !problem && <div className="reading"><span className="spinner" /> {say('firewall.lookingPorts')}</div>}
      {f && (
        <>
          <Scene f={f} model={model} app={draft ? asApp({ ...draft, title: draft.title || say('firewall.newRule') }) : (f.apps.find((a) => keyOf(a) === shown) ?? f.own.filter((r) => r.id === shown).map(asApp)[0] ?? null)} />
          {!f.other && <Trial until={until} />}
          {!draft && !f.other && f.on && spareDoors(f).map(({ app, spare, front }) => (
            <section key={spare.port} className="fw-spare">
              <span className="fw-two" aria-hidden="true"><i>{front.port}</i><i>{spare.port}</i></span>
              <p><b>{say('firewall.hasTwoWays', { title: app.title })}</b><small>{say('firewall.visitorsUsePortNobody', { port: front.port, port2: spare.port })}</small></p>
              <button className="pill" onClick={() => void setPorts([{ port: spare.port, open: [] }])}>{say('firewall.close', { port: spare.port })}</button>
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
          <span><b>{say('firewall.checkingCanStillReach')}</b><small>{say('firewall.ifNotDeviceTakes')}</small></span>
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
      <header><h3>{edit ? say('firewall.yourApps') : say('firewall.portsUse')}</h3>{edit && <><small>{say('firewall.clickOneOpenOr')}</small><button className="pill" onClick={() => { onNear(null); onRule(newRule(f)) }}><Icon name="plus" size={13} /> {say('firewall.newRule')}</button></>}</header>
      <ul>
        {f.apps.map((a) => {
          const ssh = a.doors.some((d) => d.fixed.length > 0)
          return row(keyOf(a), ssh ? <Tile icon="lock" tint="slate" size={34} /> : a.runner ? <RunnerTile runner={a.runner} size={34} /> : <Tile icon="program" tint="teal" size={34} />,
            a.title, a.doors, f.other ? say('firewall.decidesWhoCanReach', { other: f.other }) : !f.on ? say('firewall.everybodyCanReach') : a.doors.length ? whoIn(inOf(a), places) : say('firewall.nobodyHasReach'),
            inOf(a), a.out, <><In app={a} places={places} /><Out app={a} places={places} /></>)
        })}
        {edit && f.own.map((r) => row(r.id, <Tile icon="edit" tint="indigo" size={34} />, r.title, [{ port: portsText(r), open: r.in }], whoIn(r.in, places), r.in, r.out,
          <><RuleWays rule={r} set={(rule) => void saveRule(rule)} places={places} />
            <p className="fw-tools"><button className="pill" onClick={() => { onNear(null); onRule(r) }}><Icon name="edit" size={14} /> {say('firewall.edit')}</button><button className="pill" onClick={() => removeRule(r)}><Icon name="trash" size={14} /> {say('firewall.remove')}</button></p></>))}
        {edit && row(NEW, <span className="fw-plus"><Icon name="plus" size={17} /></span>, say('firewall.newApps'), [], f.fresh.in.length ? say('firewall.theyStartLike', { value: whoIn(f.fresh.in, places).replace(/it$/, 'them') }) : say('firewall.closedUntilOpenThem'), f.fresh.in, f.fresh.out,
          <>
            <Panel way="in" open={places.filter((p) => f.fresh.in.includes(p))} text={say('firewall.whoMayUsePort')} onSwitch={(to) => setFresh('in', to ? places.filter((p) => p !== 'internet') : [])}>
              <Choices way="in" label={say('firewall.newApps2')} places={places} open={f.fresh.in} onFlip={(p, to) => setFresh('in', toggled(f.fresh.in, p, to))} />
            </Panel>
            {f.noLimits ? <Panel way="out" open={places} text={say('firewall.whereNewServiceMay')} locked={say('firewall.alwaysOpen')}><p className="fw-none">{say('firewall.alwaysOpen2', { noLimits: f.noLimits })}</p></Panel> : <Panel way="out" open={places.filter((p) => f.fresh.out.includes(p))} text={say('firewall.whereNewServiceMay')} onSwitch={(to) => setFresh('out', to ? places : [])}>
              <Choices way="out" label={say('firewall.newAppsOut')} places={places} open={f.fresh.out} onFlip={(p, to) => setFresh('out', toggled(f.fresh.out, p, to))} />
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
    <span className={`fw-lights ${way}`} role="img" aria-label={names.length ? `${way === 'in' ? say('firewall.in') : say('firewall.out')}: ${names.join(', ')}` : say(way === 'in' ? 'firewall.inClosed' : 'firewall.outClosed')} title={names.length ? `${way === 'in' ? say('firewall.inFrom') : say('firewall.outTo')}: ${names.join(', ')}` : say(way === 'in' ? 'firewall.inNobody' : 'firewall.outNobody')}>
      <small>{way === 'in' ? say('firewall.in') : say('firewall.out')}</small>{places.map((p) => <i key={p} className={lit(p) ? 'lit' : ''}><Icon name={PLACE_SIGNS[p]} size={12} /></i>)}
    </span>
  )
}

/** The ways in and out of a rule made by hand. */
export function RuleWays({ rule: r, set, places }: { rule: Rule; set: (rule: Rule) => void; places: Place[] }) {
  const near = places.filter((p) => p !== 'internet')
  const flipIn = (p: Place, to: boolean) => {
    const run = () => set({ ...r, in: toggled(r.in, p, to) })
    if (p === 'internet' && to) careful(...lettingIn([portsText(r)], r.title), run)
    else run()
  }
  return (
    <>
      <Panel way="in" open={places.filter((p) => r.in.includes(p))} text={say('firewall.whoMayUsePort2')} onSwitch={(to) => set({ ...r, in: to ? near : [] })}>
        <Choices way="in" label={say('firewall.in')} places={places} open={r.in} onFlip={flipIn} />
      </Panel>
      <Panel way="out" open={places.filter((p) => r.out.includes(p))} text={say('firewall.whereDeviceMayUse')} onSwitch={(to) => set({ ...r, out: to ? places : [] })}>
        <Choices way="out" label={say('firewall.out')} places={places} open={r.out} onFlip={(p, to) => set({ ...r, out: toggled(r.out, p, to) })} />
      </Panel>
    </>
  )
}

function In({ app: a, places }: { app: NetApp; places: Place[] }) {
  const fixed = a.doors.flatMap((d) => d.fixed)[0]
  if (a.doors.length === 0) return <Panel way="in" open={[]} text={say('firewall.hasNoPortSo')} locked={say('firewall.hasNoPort')}><p className="fw-none">{say('firewall.givePortServiceManager')}</p></Panel>
  // The port behind another one stays closed. Nobody needs it.
  const front = a.doors.filter((d) => !a.doors.some((x) => x.to === d.port))
  const by = (d: Door) => a.doors.find((x) => x.to === d.port)!.port
  return (
    <Panel way="in" open={places.filter((p) => inOf(a).includes(p))} text={say('firewall.whoMayUse')} locked={say('firewall.piRemoteComesHere')}
      onSwitch={fixed ? undefined : (to) => void setPorts(a.doors.map((d) => ({ port: d.port, open: to && front.includes(d) ? places.filter((p) => p !== 'internet') : [] })))}>
      {a.doors.map((d) => (
        <div key={d.port} className="fw-door">
          <p><PortLabel port={d.port} open={d.open} /><small>{!d.open.length && <b>{say('firewall.blocked')} </b>}{front.includes(d) ? whoIn(d.open, places) : d.open.length ? say('firewall.butPortEnough', { open: whoIn(d.open, places), by: by(d) }) : say('firewall.visitorsUsePortInstead', { by: by(d) })}</small></p>
          <Choices way="in" label={say('firewall.port', { port: d.port })} places={places} open={d.open} fixed={d.fixed} onFlip={(p, to) => flipPort(d.port, p, to)} />
        </div>
      ))}
      {fixed && <p className="fw-none">{say('firewall.areConnectedOverRight', { in: PLACES[fixed].in })}</p>}
    </Panel>
  )
}

function Out({ app: a, places }: { app: NetApp; places: Place[] }) {
  if (!a.out || !a.group) return <Panel way="out" open={places} text={say('firewall.whereMayGo')} locked={say('firewall.alwaysOpen')}><p className="fw-none">{say('firewall.alwaysOpen3', { why: a.why })}</p></Panel>
  return (
    <Panel way="out" open={places.filter((p) => a.out!.includes(p))} text={say('firewall.whereMayGo')} onSwitch={(to) => void setOut(a.group!, to ? places : [])}>
      <div className="fw-door">
        <p><small>{whereTo(a.out, places)}</small></p>
        <Choices way="out" label={say('firewall.out')} places={places} open={a.out} onFlip={(p, to) => void setOut(a.group!, toggled(a.out!, p, to))} />
      </div>
      <p className="fw-none">{a.doors.some((d) => d.fixed.length > 0) ? say('firewall.cantCutOffWhoever') : say('firewall.visitorsStillGetTheir')}</p>
    </Panel>
  )
}

const Rest = ({ f }: { f: Firewall }) => (
  <p className="fw-rest">
    <Icon name="check" size={14} />
    <span>
      {f.inside.length > 0 && `${say('firewall.onlyInside', { n: f.inside.length, names: f.inside.map((d) => `${d.title} (${d.port})`).join(', ') })} `}
      {!f.other && say(f.tailscale ? 'firewall.updatesWorkTailscale' : 'firewall.updatesWork')}
    </span>
  </p>
)
