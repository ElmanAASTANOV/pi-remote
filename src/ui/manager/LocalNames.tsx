import { useEffect, useState, type ReactNode } from 'react'
import { rich, say } from '../../language'
import { shortModel } from '../../board/boards'
import { changeFlue, knowsFlue, loadFlue, useFlue, useKnown } from '../../flue'
import { goToPage } from '../../manager'
import { dropHandName, findName, loadNames, openNameSheet, startAvahi, useNames, type Found } from '../../names'
import { adaptersOf, bareName, isAddress, kindOfDevice, LOCAL, type HandName, type NameFacts } from '../../probe/names'
import { answersTo, FLUE, namesOfFlue, opensNothing, urlOf, type FlueSettings, type FlueSite } from '../../probe/flue'
import { copyPorts, titleOf, type Service } from '../../probe/services'
import { leaveServices, openServices, openUrl, useServices } from '../../services'
import { ask, showMenu, useApp } from '../../store'
import { Icon } from '../icons'
import { useSeen } from '../Monitor'
import { RunnerTile } from '../ServiceParts'
import { Copy } from '../settings/parts'
import { NameSheets } from './NameSheet'
import { NamesScene, type Asked, type Talk } from './NamesScene'
import { Hero, Loading, useReading } from './shared'
import { SiteTile } from './WebParts'

const NO_APPS: Service[] = []

export function LocalNames() {
  const { facts, problem, found } = useNames()
  const known = useKnown()
  const locked = useFlue((s) => !s.settings)
  const told = useFlue((s) => s.settings?.names ?? true)
  const apps = useServices((s) => s.list)?.services ?? NO_APPS
  const device = useApp((s) => s.device!.id)
  const model = useApp((s) => (s.info?.model ? shortModel(s.info.model) : say('localNames.thisDevice')))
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

  if (!facts) return <>{pace}<div className="sm-page">{problem ? <p className="sm-strip bad" role="alert"><Icon name="warning" size={16} /><span>{problem}</span></p> : <Loading text={say('localNames.askingWhichNamesThere')} />}</div></>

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
          title={all.length ? (lost ? rich('localNames.someWork', { works: all.length - lost, all: all.length, big: (words) => <b className="mg-count">{words}</b> }) : rich('localNames.allWork', { n: all.length, big: (words) => <b className="mg-count">{words}</b> })) : say('localNames.noNamesYet')}
          about={say('localNames.namesInsteadNumbersEvery')}
          below={<NamesScene talks={talks} asked={question} silent={all.length === 0} />}>
          <button className="sm-go mg-light" onClick={() => openNameSheet({ at: 'new' })}><Icon name="plus" size={15} /> {say('localNames.newName')}</button>
        </Hero>
        {problem && <p className="sm-strip bad" role="alert"><Icon name="warning" size={16} /><span>{problem}</span></p>}
        {facts.avahi === 'off' && <p className="sm-strip bad" role="alert"><Icon name="warning" size={16} /><span>{say('localNames.avahiStoppedTellsHome', { own })}</span><button onClick={() => void startAvahi()}>{say('localNames.startIt')}</button></p>}
        {facts.avahi === 'missing' && <p className="sm-strip"><Icon name="warning" size={16} /><span>{rich('localNames.deviceHasNoAvahi')}</span></p>}
        {clash && <p className="sm-strip bad" role="alert"><Icon name="warning" size={16} /><span>{rich('localNames.anotherDeviceHomeCalled', { own: facts.own, LOCAL, called: facts.called })}</span><button onClick={() => openNameSheet({ at: 'own' })}>{say('localNames.changeName')}</button></p>}

        {own !== '' && <section className="fl-things">
          <header><h3>{say('localNames.thisDevice')}</h3><small>{say('localNames.ownName')}</small></header>
          <Row {...row(own)} url={`http://${own}`} note={facts.address ?? say('localNames.ownName2')} change={() => openNameSheet({ at: 'own' })} hint={say('localNames.changeName')} pen drops={web === false}>
            <span className="nm-tile"><Icon name="board" size={22} /></span>
            <div><b>{model}</b><p>{web === false ? <><i /><span>{say('localNames.nothingListensHere')}</span></> : web ? <><i className="up" /><span>{say('localNames.answersHere')}</span></> : <span>{say('localNames.deviceItself')}</span>}</p></div>
          </Row>
        </section>}

        {sites.length > 0 && <section className="fl-things">
          <header><h3>{say('localNames.appsWebsites')}</h3><small>{say('localNames.setTheseUpPage')}</small><button className="pill" onClick={() => goToPage('web')}>{say('localNames.openWeb')}</button></header>
          {!told && sites.length > 0 && <p className="sm-strip"><Icon name="warning" size={16} /><span>{say('localNames.flueDoesNotTell')}</span><button onClick={() => void changeFlue((f) => ({ ...f, names: true }), say('localNames.flueTellsHomeThese'))}>{say('localNames.tellThem')}</button></p>}
          {sites.map((s) => <SiteRow key={s.host} f={known!} site={s} apps={apps} row={row(s.host)} locked={locked} />)}
        </section>}

        <section className="fl-things">
          <header><h3>{say('localNames.namesAdded')}</h3><small>{say('localNames.theyWorkWhileDevice')}</small></header>
          {hand.map((h) => <HandRow key={`${h.name} ${h.address}`} hand={h} row={row(h.name)} facts={facts} adapter={adapterOf(h)} mine={onPi(h)} web={answers(h.name)} />)}
          {hand.length === 0 && <button className="fl-drop nm-drop" disabled={facts.avahi === 'missing'} onClick={() => openNameSheet({ at: 'new' })}><Icon name="printer" size={26} /><span><b>{say('localNames.addName')}</b><small>{say('localNames.printerCameraOrDevice')}</small></span></button>}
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
  const says = waits ? say('localNames.asking') : none ? say('localNames.notFound') : `${found.millis} ms`
  const face = <><span className="fl-sign nm-sign"><Icon name="tag" size={17} /></span><span><b>{bareName(name)}<i>{LOCAL}</i></b><small>{note}</small></span></>
  return (
    <article className={`fl-thing nm-row${none ? ' none' : ''}${waits ? ' waits' : ''}${falls ? ' drops' : ''}`}>
      <div className="fl-plate">
        {change ? <button title={hint ?? say('localNames.change', { name })} onClick={change}>{face}</button> : <div>{face}</div>}
        <span className="nm-tools"><Copy text={name} />{!drops && <button className="copy" title={say('localNames.open', { name })} aria-label={say('localNames.open', { name })} onClick={() => openUrl(url)}><Icon name="open" size={14} /></button>}{pen && <button className="nm-pen" title={say('localNames.changeName')} aria-label={say('localNames.changeName2', { name })} onClick={change}><Icon name="edit" size={14} /></button>}</span>
      </div>
      <button className="nm-way" title={none ? say('localNames.doesNotFindClick', { name }) : say(waits ? 'localNames.asksFor' : 'localNames.finds', { name })} aria-label={say('localNames.askAgain', { name })} onClick={test}>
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
  const title = site.files ? site.files.slice(site.files.lastIndexOf('/') + 1) : app ? titleOf(app) : to[0] ?? (locked ? say('localNames.aWebsite') : say('localNames.nothingYet'))
  const show = () => goToPage('web')
  return (
    <Row {...row} url={urlOf(f, site, site.host)} note={site.certificate ? say('localNames.httpsEncrypted') : 'http'} change={show} hint={say('localNames.openPageWeb')} drops={!locked && opensNothing(site)}>
      {app ? <RunnerTile runner={app.runner} size={42} /> : <SiteTile size={42} />}
      <div><b>{title}</b><p>{app ? (copyPorts(app).length > 1 ? say('localNames.appDeviceCopies', { n: copyPorts(app).length }) : say('localNames.appDevice')) : to.length ? say('localNames.onThisDevice') : site.files || locked ? say('localNames.websiteDevice') : say('localNames.connectPageWeb')}</p></div>
    </Row>
  )
}

function HandRow({ hand: h, row, facts, adapter, mine, web }: { mine: boolean; web: boolean | null; hand: HandName; row: Asking; facts: NameFacts; adapter?: ReturnType<typeof adaptersOf>[number] }) {
  const change = () => openNameSheet({ at: 'hand', was: h })
  const drop = () => ask({ title: say('localNames.delete', { name: h.name }), text: say('localNames.nameLeadsNowhereThen', { address: h.address }), answers: [{ label: say('localNames.cancel') }, { label: say('localNames.delete2'), is: 'harm', run: () => void dropHandName(h) }] })
  const kind = h.address === facts.router ? 'router' : kindOfDevice(h.name)
  return (
    <Row {...row} url={`http://${h.name}`} note={say('localNames.addedByHand')} change={isAddress(h.address) ? change : undefined} drops={mine && web === false}>
      <span className={mine ? 'nm-tile' : 'nm-tile other'}><Icon name={mine ? 'board' : kind} size={22} /></span>
      <div><b>{h.address}</b><p>{mine && web === false && <i />}{!mine && h.up !== null && <i className={h.up ? 'up' : ''} />}<span>{mine ? (web === false ? say('localNames.deviceNothingListensHere') : adapter ? say('localNames.thisDeviceAt', { adapter: adapter.title }) : say('localNames.thisDevice')) : h.up === false ? say('localNames.anotherDeviceNoAnswer') : say('localNames.anotherDevice')}</span></p></div>
      <button className="fl-more" title={say('localNames.more')} aria-label={say('localNames.moreFor', { name: h.name })} onClick={(e) => showMenu(e, [...(isAddress(h.address) ? [{ label: say('localNames.change2'), run: change }] : []), { label: say('localNames.delete3'), run: drop }])}><Icon name="dots" size={16} /></button>
    </Row>
  )
}
