/** The names the device gives out at home, such as photos.local, and whether this phone finds them. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useFree, type Free } from '../../src/freeName'
import { changeFlue, knowsFlue, loadFlue, useKnown, useFlue } from '../../src/flue'
import { dropHandName, findName, loadNames, lookAround, renameDevice, setHandName, startAvahi, useNames, type Found } from '../../src/names'
import { usePageVisible } from '../../src/pace'
import { adaptersOf, bareName, isAddress, kindOfDevice, LOCAL, nameTrouble, wholeName, type HandName, type NameFacts } from '../../src/probe/names'
import { answersTo, FLUE, namesOfFlue, opensNothing, urlOf } from '../../src/probe/flue'
import { copyPorts, titleOf } from '../../src/probe/services'
import { leaveServices, openServices, openUrl, useServices } from '../../src/services'
import { ask, tell, useApp } from '../../src/store'
import { Icon, type IconName } from '../../src/ui/icons'
import { BoardView } from './Board'
import { move, SPRING, whileMoving } from './move'
import { open } from './nav'
import { Badge, Bar, buzz, Chips, copy, Empty, Field, FormSheet, Group, Scroll, showActions, Spinner, TextButton, type Action } from './parts'
import { useReading } from './Refresh'

type Sheet = 'own' | 'new' | HandName | null

export function NamesPage() {
  const { facts, problem, found } = useNames()
  const known = useKnown()
  const locked = useFlue((s) => !s.settings)
  const told = useFlue((s) => s.settings?.names ?? true)
  const apps = useServices((s) => s.list?.services)
  const model = useApp((s) => s.info?.model ?? null)
  const cards = useApp((s) => s.info?.network?.cards)
  const seen = usePageVisible()
  const pace = useReading('names', loadNames)
  const [sheet, setSheet] = useState<Sheet>(null)
  const [asked, setAsked] = useState<string | null>(null)
  useEffect(() => { if (seen && knowsFlue()) void loadFlue() }, [seen])

  const adapters = adaptersOf(cards ?? [])
  const sites = facts ? namesOfFlue(known, facts.own) : []
  // Only to say which app a name leads to, so one answer is enough.
  const asks = seen && sites.length > 0 && !apps
  useEffect(() => { if (asks) { void openServices(); return leaveServices } }, [asks])
  const own = facts ? (facts.called ?? `${facts.own}${LOCAL}`) : ''
  const answers = (name: string) => (known ? answersTo(known, name, locked) : (facts?.web ?? null))
  const hand = facts?.hand.filter((h) => !sites.some((s) => s.host === h.name)) ?? []
  const all = facts ? [...(facts.avahi === 'on' ? [own] : []), ...(told ? sites.map((s) => s.host) : []), ...hand.map((h) => h.name)] : []
  // This phone asks for each name once, so the page says what is true and not what should be.
  useEffect(() => {
    if (seen) for (const name of all) if (!useNames.getState().found[name]) void findName(name)
  }, [seen, all.join()]) // eslint-disable-line react-hooks/exhaustive-deps -- the names are what counts

  if (!facts) return <><Bar title="Names" />{problem ? <Empty icon="warning" title="No answer yet" text={problem}><button className="strong" onClick={() => void loadNames()}>Try again</button></Empty> : <Spinner text="Asking which names there are…" />}</>
  const lost = all.filter((name) => { const f = found[name]; return f !== undefined && f !== 'asking' && !f.addresses.length }).length
  const again = (name: string) => { buzz(6); setAsked(name); void findName(name) }
  const clash = facts.avahi === 'on' && facts.called !== null && facts.called !== `${facts.own}${LOCAL}`
  const act = (name: string, note: string, url: string | null, items: (Action | null)[]) => () => showActions({ title: name, note, items: [
    ...(url ? [{ label: 'Open it', icon: 'open' as const, run: () => openUrl(url) }] : []),
    { label: 'Copy the name', icon: 'copy', run: () => copy(name, 'Name copied') }, { label: 'Ask for it again', icon: 'refresh', run: () => again(name) }, ...items,
  ] })
  const drop = (h: HandName) => ask({ title: `Delete ${h.name}?`, text: `The name leads nowhere then. The device itself stays as it is, at ${h.address}.`, answers: [{ label: 'Cancel' }, { label: 'Delete', run: () => void dropHandName(h) }] })
  const talk = asked && all.includes(asked) ? asked : (all[0] ?? null)
  return (
    <>
      <Bar title="Names" note="On every phone and computer at home" />
      <Scroll onRefresh={async () => { useNames.setState({ found: {} }); await loadNames() }}>
        <Hero title={!all.length ? 'No names yet' : lost ? `${all.length - lost} of ${all.length} names work` : `${all.length} ${all.length === 1 ? 'name works' : 'names work'} at home`} name={talk} found={talk ? found[talk] : undefined} model={model} />
        {pace}
        {problem && <p className="problem" role="alert">{problem}</p>}
        {facts.avahi === 'off' && <div className="problem" role="alert"><b>Avahi is stopped</b><p>It tells the home network the name of this device, so {own} does not work now.</p><button className="soft" onClick={() => void startAvahi()}>Start it</button></div>}
        {facts.avahi === 'missing' && <div className="problem"><b>This device has no Avahi</b><p>That program tells the home network its name. To add it, type this in the Terminal:</p><button className="soft" onClick={() => copy('sudo apt install avahi-daemon', 'Command copied')}><code>sudo apt install avahi-daemon</code></button></div>}
        {clash && <div className="problem" role="alert"><b>Two devices are called {facts.own}{LOCAL}</b><p>So this device goes by {facts.called} for now. Give one of them another name.</p><button className="soft" onClick={() => setSheet('own')}>Change the name</button></div>}

        {own !== '' && <Group title="This device" action={<TextButton onClick={() => setSheet('own')}>Rename</TextButton>}><div className="card list">
          <Name name={own} note={facts.address ?? 'Its own name'} found={found[own]} to={answers(own) === false ? 'nothing listens' : 'the device'} run={act(own, 'The device itself', answers(own) === false ? null : `http://${own}`, [null, { label: 'Rename the device', icon: 'edit', run: () => setSheet('own') }])} />
        </div></Group>}

        {sites.length > 0 && <Group title="Apps and websites" action={<TextButton onClick={() => open({ is: 'web' })}>Open Web</TextButton>}>
          {!told && <div className="problem"><p>Flue does not tell anybody these names, so they only work where somebody set them up by hand.</p><button className="soft" onClick={() => void changeFlue((f) => ({ ...f, names: true }), 'Flue tells your home these names now.')}>Tell them</button></div>}
          <div className="card list">{sites.map((s) => {
            const to = s.route?.find((r) => r.path === '/')?.to ?? []
            const app = apps?.find((x) => x.name !== FLUE && copyPorts(x).some((p) => to.some((t) => t.endsWith(`:${p}`))))
            const title = s.files ? s.files.slice(s.files.lastIndexOf('/') + 1) : app ? titleOf(app) : to[0] ?? (locked ? 'website' : 'nothing yet')
            return <Name key={s.host} name={s.host} note={s.certificate ? 'https, encrypted' : 'http'} found={found[s.host]} to={title} run={act(s.host, `Leads to ${title}`, !locked && opensNothing(s) ? null : urlOf(known!, s, s.host), [null, { label: 'Change it on the page Web', icon: 'network', run: () => open({ is: 'web' }) }])} />
          })}</div>
        </Group>}

        <Group title="Names you added" note="They work while the device is on">{hand.length ? <div className="card list">{hand.map((h) => {
          const adapter = adapters.find((a) => a.address === h.address)
          const mine = h.address === facts.address || !!adapter
          const kind = h.address === facts.router ? 'router' : kindOfDevice(h.name)
          return <Name key={`${h.name} ${h.address}`} name={h.name} icon={mine ? 'board' : kind} note={h.address} found={found[h.name]} to={mine ? `this device${adapter ? `, ${adapter.title}` : ''}` : h.up === false ? 'is off' : 'another device'} run={act(h.name, h.address, mine && answers(h.name) === false ? null : `http://${h.name}`, [null, ...(isAddress(h.address) ? [{ label: 'Change', icon: 'edit' as const, run: () => setSheet(h) }] : []), { label: 'Delete', icon: 'trash', bad: true, run: () => drop(h) }])} />
        })}</div> : <button type="button" className="card row name-first" disabled={facts.avahi === 'missing'} onClick={() => setSheet('new')}><Badge icon="printer" tint="berry" /><span className="row-text"><b>Add a name</b><small>For a printer, a camera or this device, so nobody types 192.168.1.8 again</small></span></button>}</Group>
      </Scroll>
      {facts.avahi !== 'missing' && <button className="fab wide" onClick={() => setSheet('new')}><Icon name="plus" size={24} />New name</button>}
      {sheet === 'own' ? <OwnName facts={facts} onClose={() => setSheet(null)} /> : sheet && <HandSheet facts={facts} was={sheet === 'new' ? null : sheet} onClose={() => setSheet(null)} onDone={(name) => setAsked(name)} />}
    </>
  )
}

/** This phone asks, and whoever has the name answers. It moves only for a new question. */
function Hero({ title, name, found, model }: { title: string; name: string | null; found: Found | undefined; model: string | null }) {
  const [ask, tells] = [useRef<HTMLParagraphElement>(null), useRef<HTMLParagraphElement>(null)]
  const waits = found === undefined || found === 'asking'
  const answer = waits ? null : found.addresses[0] ? `That's me, ${found.addresses[0]}` : 'Nobody answers'
  useEffect(() => { if (name) void whileMoving([move(ask.current, [{ transform: 'translateY(12px) scale(.8)', opacity: 0 }, { transform: 'none', opacity: 1 }], 380, SPRING)]) }, [name, ask])
  useEffect(() => { if (answer) void whileMoving([move(tells.current, [{ transform: 'translateY(12px) scale(.8)', opacity: 0 }, { transform: 'none', opacity: 1 }], 380, SPRING)]) }, [answer, tells])
  return (
    <section className="names-hero">
      <h2>{title}</h2>
      {name && <p ref={ask} className="asks">Who is <b>{name}</b>?</p>}
      {name && answer && <p ref={tells} className={found !== undefined && found !== 'asking' && found.addresses.length ? 'tells' : 'tells none'}>{answer}</p>}
      <span className="names-phone"><Icon name="phone" size={28} /></span>
      <span className="names-board"><BoardView model={model} /></span>
    </section>
  )
}

function Name({ name, note, found, to, icon = 'tag', run }: { name: string; note: string; found: Found | undefined; to: string; icon?: IconName; run: () => void }) {
  const waits = found === undefined || found === 'asking'
  const none = !waits && !found.addresses.length
  return (
    <button type="button" className="row name-row" onClick={run}>
      <Badge icon={icon} tint="berry" /><span className="row-text"><b>{bareName(name)}<i>{LOCAL}</i></b><small>{note}</small></span>
      <span className="name-end">{waits ? <i className="spinner small" /> : <b className={none ? 'bad' : 'good'}>{none ? 'No answer' : `${found.millis} ms`}</b>}<small>{to}</small></span>
    </button>
  )
}

/** Whether a name is free at home. */
export const Says = ({ free, name, wrong }: { free: Free; name: string; wrong: ReactNode }) => {
  if (wrong) return <p className="free-sign bad" role="alert"><Icon name="warning" size={18} />{wrong}</p>
  if (free.is === 'asking') return <p className="free-sign" role="status"><i className="spinner small" />Asking at home who has {name}…</p>
  if (free.is === 'free') return <p className="free-sign good" role="status"><Icon name="check" size={18} />It is free. Nobody at home answers to it</p>
  return free.is === 'taken' ? <p className="free-sign bad" role="alert"><Icon name="warning" size={18} />{free.by} at home has it already</p> : null
}
const end = <span className="peek name-local">{LOCAL}</span>

/** Another name for the Pi itself. */
function OwnName({ facts, onClose }: { facts: NameFacts; onClose: () => void }) {
  const [typed, setTyped] = useState(facts.own)
  const name = wholeName(typed)
  const same = bareName(name) === facts.own
  const listed = facts.hand.some((h) => h.name === name)
  const wrong = name ? nameTrouble(name) ?? (listed ? `You gave ${name} to something else already.` : null) : null
  const free = useFree(name, same || !!wrong)
  return (
    <FormSheet title="What should this device be called?" button="Change it" off={same || !name || !!wrong || free.is === 'taken' || free.is === 'asking'} onClose={onClose} run={async () => ((await renameDevice(name)) ? null : false)}>
      <Field label="Name of the device" value={typed} onChange={setTyped} focus end={end} />
      {!same && <Says free={free} name={name} wrong={wrong} />}
      <ul className="card list name-points">
        <li className="row"><Badge icon="link" tint="berry" /><span className="row-text full"><b>{facts.own}{LOCAL} stops working</b><small>Bookmarks and shared folders need the new name</small></span></li>
        <li className="row"><Badge icon="putBack" tint="green" /><span className="row-text full"><b>Nothing can go wrong for good</b><small>If the device can’t be found under the new name, it takes the old one back</small></span></li>
      </ul>
    </FormSheet>
  )
}

/** A name for one of the addresses of the Pi, or for another device at home. */
function HandSheet({ facts, was, onClose, onDone }: { facts: NameFacts; was: HandName | null; onClose: () => void; onDone: (name: string) => void }) {
  const near = useNames((s) => s.near)
  const network = useApp((s) => s.info?.network ?? null)
  const router = network?.router ?? facts.router
  const own = adaptersOf(network?.cards ?? [])
  const here = facts.address ?? own[0]?.address ?? ''
  const isMine = (a: string) => a === here || own.some((o) => o.address === a)
  const [typed, setTyped] = useState(was ? bareName(was.name) : '')
  const [address, setAddress] = useState(was?.address ?? here)
  const [mine, setMine] = useState(!was || isMine(was.address))
  useEffect(() => void lookAround(), [])
  const name = wholeName(typed)
  const taken = name === `${facts.own}${LOCAL}` || facts.hand.some((h) => h.name === name && h.name !== was?.name)
  const wrong = name ? nameTrouble(name) ?? (taken ? `${name} is there already.` : null) : null
  const free = useFree(name, !!wrong || name === was?.name, [address, ...(was ? [was.address] : [])])
  const others = (near ?? []).filter((n) => !isMine(n.address)).map((n) => ({ address: n.address, icon: (n.address === router ? 'router' : kindOfDevice(n.name)) as IconName, title: n.name ? bareName(n.name) : n.address === router ? 'Router' : 'Unknown device' }))
  const rows = mine ? own : others
  const same = !!was && name === was.name && address === was.address
  return (
    <FormSheet title={was ? 'Change the name' : 'New name'} button={was ? 'Save' : 'Add it'} off={!name || !!wrong || same || !isAddress(address) || free.is === 'taken' || free.is === 'asking'} onClose={onClose} run={async () => {
      const no = await setHandName(was?.name ?? null, name, address)
      if (no !== null) return no || false // without a password nothing happened
      tell({ text: `${name} leads to ${isMine(address) ? 'this device' : address} now.` })
      onDone(name)
      return null
    }}>
      <Field label="Name" hint="printer" value={typed} onChange={setTyped} focus={!was} end={end} />
      <Says free={free} name={name} wrong={wrong} />
      <div className="task-choice"><p>Leads to</p><Chips label="Leads to" value={mine ? 'pi' : 'other'} options={[{ value: 'pi', name: 'This device', icon: 'board' }, { value: 'other', name: 'Another device', icon: 'network' }]} onChange={(v) => { buzz(6); setMine(v === 'pi'); setAddress(v === 'pi' ? (was && isMine(was.address) ? was.address : here) : was && !isMine(was.address) ? was.address : '') }} /></div>
      {!mine && <Field label="Address" kind="decimal" hint="192.168.1.8" value={address} onChange={(t) => setAddress(t.trim())} />}
      {(!mine || own.length > 1) && <div className="card list name-near" role="radiogroup" aria-label="Where it leads">
        {rows.map((x) => <button key={x.address} type="button" className="row" role="radio" aria-checked={x.address === address} onClick={() => { buzz(6); setAddress(x.address) }}><Icon name={x.icon} size={22} /><span className="row-text"><b>{x.title}</b><small>{x.address}</small></span><i className="radio" /></button>)}
        {!mine && near === null && <Spinner text="Looking for devices…" />}
        {!mine && near !== null && !others.length && <p className="footnote">Nobody was found. Type the address.</p>}
      </div>}
      {facts.more === false && <p className="hint">The first name takes longer: the device installs avahi-utils, a small program (320 KB) that gives names out.</p>}
    </FormSheet>
  )
}
