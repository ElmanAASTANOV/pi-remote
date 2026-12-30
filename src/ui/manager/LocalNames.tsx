import { useEffect, useState, type ReactNode } from 'react'
import { shortModel } from '../../board/boards'
import { changeFlue, knowsFlue, loadFlue, useFlue, useKnown } from '../../flue'
import { goToPage } from '../../manager'
import { dropHandName, findName, loadNames, openNameSheet, startAvahi, useNames, type Found } from '../../names'
import { adaptersOf, bareName, isAddress, kindOfDevice, LOCAL, type HandName, type NameFacts } from '../../probe/names'
import { answersTo, FLUE, opensNothing, urlOf, type FlueSettings, type FlueSite } from '../../probe/flue'
import { copyPorts, titleOf, type Service } from '../../probe/services'
import { leaveServices, openServices, openUrl, useServices } from '../../services'
import { ask, showMenu, useApp } from '../../store'
import { COMPUTER } from '../../system'
import { Icon } from '../icons'
import { useSeen } from '../Monitor'
import { RunnerTile } from '../ServiceParts'
import { Copy } from '../settings/parts'
import { NameSheets } from './NameSheet'
import { NamesScene, type Asked, type Talk } from './NamesScene'
import { Hero, Loading, useReading } from './shared'
import { SiteTile } from './WebParts'

/** The addresses that Flue tells the home network, with the device's own name left out. */
export const namesOfFlue = (f: FlueSettings | null, own: string) => (f?.site ?? []).filter((s) => s.host.endsWith(LOCAL) && !s.host.startsWith('*') && s.host !== `${own}${LOCAL}`)
const NO_APPS: Service[] = []

export function LocalNames() {
  const { facts, problem, found } = useNames()
  const known = useKnown()
  const locked = useFlue((s) => !s.settings)
  const told = useFlue((s) => s.settings?.names ?? true)
  const apps = useServices((s) => s.list)?.services ?? NO_APPS
  const device = useApp((s) => s.device!.id)
  const model = useApp((s) => (s.info?.model ? shortModel(s.info.model) : 'This Pi'))
  const cards = useApp((s) => s.info?.network?.cards)
  const adapters = adaptersOf(cards ?? [])
  const seen = useSeen('services')
  const [asked, setAsked] = useState<{ name: string; turn: number } | null>(null)
  const pace = useReading('names', loadNames)
  useEffect(() => {
    if (!seen) return
    void openServices()
    if (knowsFlue()) void loadFlue()
    return leaveServices
  }, [seen, device])

  const sites = facts ? namesOfFlue(known, facts.own) : []
  const own = facts ? (facts.called ?? `${facts.own}${LOCAL}`) : ''
  // Flue holds the port for all names, so only its settings tell if somebody listens at this one.
  const answers = (name: string) => (known ? answersTo(known, name, locked) : (facts?.web ?? null))
  const web = answers(own)
  // Once an app or a website has the name, it stands with those.
  const hand = facts?.hand.filter((h) => !sites.some((s) => s.host === h.name)) ?? []
  const all = facts ? [...(facts.avahi === 'on' ? [own] : []), ...(told ? sites.map((s) => s.host) : []), ...hand.map((h) => h.name)] : []
  // This computer asks for each name once, so the page says what is true and not what should be.
  useEffect(() => {
    if (seen) for (const name of all) if (!useNames.getState().found[name]) void findName(name)
  }, [seen, all.join()]) // eslint-disable-line react-hooks/exhaustive-deps -- the names are what counts

  if (!facts) return <>{pace}<div className="sm-page">{problem ? <p className="sm-strip bad" role="alert"><Icon name="warning" size={16} /><span>{problem}</span></p> : <Loading text="Asking which names there are…" />}</div></>

  /** Asks once more and shows it on top. The next click or a while later, the picture goes on by itself. */
  function test(name: string) {
    const turn = Date.now()
    setAsked({ name, turn })
    void findName(name).then(() => setTimeout(() => setAsked((a) => (a?.turn === turn ? null : a)), 7000))
  }
  const adapterOf = (h: HandName) => adapters.find((a) => a.address === h.address)
  const onPi = (h: HandName) => h.address === facts.address || !!adapterOf(h)
  const talks: Talk[] = [
    ...(facts.avahi === 'on' ? [{ name: own, address: facts.address, mine: true }] : []),
    ...(told ? sites.map((s) => ({ name: s.host, address: facts.address, mine: true })) : []),
    ...hand.map((h) => ({ name: h.name, address: h.address, mine: onPi(h) })),
  ]
  const lost = all.filter((name) => { const f = found[name]; return f !== undefined && f !== 'asking' && f.addresses.length === 0 }).length
  const question: Asked | null = asked && { ...asked, answer: found[asked.name] ?? 'asking' }
  const clash = facts.avahi === 'on' && facts.called !== null && facts.called !== `${facts.own}${LOCAL}`
  const row = (name: string) => ({ name, found: found[name], test: () => test(name) })
  return (
    <>
      {pace}
      <div className="sm-page nm">
        <Hero tone="berry" icon="tag"
          title={all.length ? <><b className="mg-count">{all.length - lost}</b> {lost ? `of ${all.length} names work` : all.length === 1 ? 'name works' : 'names work'} at home</> : 'No names yet'}
          about="Names instead of numbers, on every phone and computer at home."
          below={<NamesScene talks={talks} asked={question} silent={all.length === 0} />}>
          <button className="sm-go mg-light" onClick={() => openNameSheet({ at: 'new' })}><Icon name="plus" size={15} /> New name</button>
        </Hero>
        {problem && <p className="sm-strip bad" role="alert"><Icon name="warning" size={16} /><span>{problem}</span></p>}
        {facts.avahi === 'off' && <p className="sm-strip bad" role="alert"><Icon name="warning" size={16} /><span>Avahi is stopped. It tells the home network the name of this Pi, so {own} does not work now.</span><button onClick={() => void startAvahi()}>Start it</button></p>}
        {facts.avahi === 'missing' && <p className="sm-strip"><Icon name="warning" size={16} /><span>This Pi has no Avahi, the program that tells the home network its name. To add it, type <code>sudo apt install avahi-daemon</code> in the Terminal.</span></p>}
        {clash && <p className="sm-strip bad" role="alert"><Icon name="warning" size={16} /><span>Another device at home is called {facts.own}{LOCAL} too, so this Pi goes by <b>{facts.called}</b> for now. Give one of them another name.</span><button onClick={() => openNameSheet({ at: 'own' })}>Change the name</button></p>}

        {own !== '' && <section className="fl-things">
          <header><h3>This Pi</h3><small>Its own name</small></header>
          <Row {...row(own)} url={`http://${own}`} note={facts.address ?? 'its own name'} change={() => openNameSheet({ at: 'own' })} hint="Change the name" pen drops={web === false}>
            <span className="nm-tile"><Icon name="board" size={22} /></span>
            <div><b>{model}</b><p>{web === false ? <><i /><span>Nothing listens here</span></> : web ? <><i className="up" /><span>Answers here</span></> : <span>The Pi itself</span>}</p></div>
          </Row>
        </section>}

        {sites.length > 0 && <section className="fl-things">
          <header><h3>Apps and websites</h3><small>You set these up on the page Web</small><button className="pill" onClick={() => goToPage('web')}>Open Web</button></header>
          {!told && sites.length > 0 && <p className="sm-strip"><Icon name="warning" size={16} /><span>Flue does not tell anybody these names, so they only work where somebody set them up by hand.</span><button onClick={() => void changeFlue((f) => ({ ...f, names: true }), 'Flue tells your home these names now.')}>Tell them</button></p>}
          {sites.map((s) => <SiteRow key={s.host} f={known!} site={s} apps={apps} row={row(s.host)} locked={locked} />)}
        </section>}

        <section className="fl-things">
          <header><h3>Names you added</h3><small>They work while the Pi is on</small></header>
          {hand.map((h) => <HandRow key={`${h.name} ${h.address}`} hand={h} row={row(h.name)} facts={facts} adapter={adapterOf(h)} mine={onPi(h)} web={answers(h.name)} />)}
          {hand.length === 0 && <button className="fl-drop nm-drop" disabled={facts.avahi === 'missing'} onClick={() => openNameSheet({ at: 'new' })}><Icon name="printer" size={26} /><span><b>Add a name</b><small>For a printer, a camera or this Pi, so nobody types 192.168.1.8 again.</small></span></button>}
        </section>
        <NameSheets facts={facts} />
      </div>
    </>
  )
}

interface Asking { name: string; found: Found | undefined; test: () => void }

/**
 * A name, the way it goes, and what it leads to. The way says if this computer finds it, and asks again when clicked.
 * With `drops`, nothing listens at the end: a request gets there, breaks and falls down.
 */
function Row({ name, found, test, url, note, change, hint, pen, drops, children }: Asking & { hint?: string; url: string; note: string; change?: () => void; pen?: boolean; drops?: boolean; children: ReactNode }) {
  const waits = found === undefined || found === 'asking'
  const none = !waits && found.addresses.length === 0
  const falls = !!drops && !waits && !none
  const says = waits ? 'asking…' : none ? 'not found' : `${found.millis} ms`
  const face = <><span className="fl-sign nm-sign"><Icon name="tag" size={17} /></span><span><b>{bareName(name)}<i>{LOCAL}</i></b><small>{note}</small></span></>
  return (
    <article className={`fl-thing nm-row${none ? ' none' : ''}${waits ? ' waits' : ''}${falls ? ' drops' : ''}`}>
      <div className="fl-plate">
        {change ? <button title={hint ?? `Change ${name}`} onClick={change}>{face}</button> : <div>{face}</div>}
        <span className="nm-tools"><Copy text={name} />{!drops && <button className="copy" title={`Open ${name}`} aria-label={`Open ${name}`} onClick={() => openUrl(url)}><Icon name="open" size={14} /></button>}{pen && <button className="nm-pen" title="Change the name" aria-label={`Change the name ${name}`} onClick={change}><Icon name="edit" size={14} /></button>}</span>
      </div>
      <button className="nm-way" title={none ? `This ${COMPUTER} does not find ${name}. Click to ask again` : `This ${COMPUTER} ${waits ? 'asks for' : 'finds'} ${name}. Click to ask again`} aria-label={`Ask for ${name} again`} onClick={test}>
        <svg viewBox="0 0 100 12" preserveAspectRatio="none" aria-hidden="true"><path d="M0 6H100" />{!none && !falls && <path className="run" d="M0 6H100" pathLength={100} />}</svg>
        {falls ? <><i className="nm-end-ring" /><span className="nm-shot"><i /></span><span className="nm-bits"><i /><i /><i /><i /></span></> : <Icon name={none ? 'close' : 'chevron'} size={12} />}
        <b>{!waits && !none && <Icon name="check" size={11} />}{says}</b>
      </button>
      <div className="fl-target">{children}</div>
    </article>
  )
}

function SiteRow({ f, site, apps, row, locked }: { f: FlueSettings; site: FlueSite; apps: Service[]; row: Asking; locked: boolean }) {
  const to = site.route?.find((r) => r.path === '/')?.to ?? []
  const app = apps.find((s) => s.name !== FLUE && copyPorts(s).some((p) => to.some((t) => t.endsWith(`:${p}`))))
  // Without the password, Flue does not say which folder a website has.
  const title = site.files ? site.files.slice(site.files.lastIndexOf('/') + 1) : app ? titleOf(app) : to[0] ?? (locked ? 'A website' : 'Nothing yet')
  const show = () => goToPage('web')
  return (
    <Row {...row} url={urlOf(f, site, site.host)} note={site.certificate ? 'https, encrypted' : 'http'} change={show} hint="Open the page Web" drops={!locked && opensNothing(site)}>
      {app ? <RunnerTile runner={app.runner} size={42} /> : <SiteTile size={42} />}
      <div><b>{title}</b><p>{app ? (copyPorts(app).length > 1 ? `App on this Pi, ${copyPorts(app).length} copies` : 'App on this Pi') : to.length ? 'on this Pi' : site.files || locked ? 'Website on this Pi' : 'Connect it on the page Web'}</p></div>
    </Row>
  )
}

function HandRow({ hand: h, row, facts, adapter, mine, web }: { mine: boolean; web: boolean | null; hand: HandName; row: Asking; facts: NameFacts; adapter?: ReturnType<typeof adaptersOf>[number] }) {
  const change = () => openNameSheet({ at: 'hand', was: h })
  const drop = () => ask({ title: `Delete ${h.name}?`, text: `The name leads nowhere then. The device itself stays as it is, at ${h.address}.`, answers: [{ label: 'Cancel' }, { label: 'Delete', run: () => void dropHandName(h) }] })
  const kind = h.address === facts.router ? 'router' : kindOfDevice(h.name)
  return (
    <Row {...row} url={`http://${h.name}`} note="added by hand" change={isAddress(h.address) ? change : undefined} drops={mine && web === false}>
      <span className={mine ? 'nm-tile' : 'nm-tile other'}><Icon name={mine ? 'board' : kind} size={22} /></span>
      <div><b>{h.address}</b><p>{mine && web === false && <i />}{!mine && h.up !== null && <i className={h.up ? 'up' : ''} />}<span>{mine ? (web === false ? 'This Pi, nothing listens here' : `This Pi${adapter ? `, ${adapter.title}` : ''}`) : h.up === false ? 'Another device, no answer now' : 'Another device'}</span></p></div>
      <button className="fl-more" title="More" aria-label={`More for ${h.name}`} onClick={(e) => showMenu(e, [...(isAddress(h.address) ? [{ label: 'Change…', run: change }] : []), { label: 'Delete…', run: drop }])}><Icon name="dots" size={16} /></button>
    </Row>
  )
}
