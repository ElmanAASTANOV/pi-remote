/** One address: its name, what it opens, and its lock. Also puts a new website online. */
import { useEffect, useRef, type ReactNode } from 'react'
import { say } from '../../src/language'
import { askToDropSite, chooseWebsite, closeSite, nameOf, useFlue, type SiteAsk } from '../../src/flue'
import { bytes } from '../../src/format'
import { useFree } from '../../src/freeName'
import { BALANCES, fullHost, hostTrouble, websiteName, WEBSITES, type Balance, type FlueSettings } from '../../src/probe/flue'
import { titleOf, type Service } from '../../src/probe/services'
import { stopSending, webHost } from '../../src/services'
import { FRESH, last, useSite, type Wrong } from '../../src/site'
import { openApp, tell, useApp } from '../../src/store'
import { Icon } from '../../src/ui/icons'
import { Scheme } from '../../src/ui/Scheme'
import { useWalk } from '../../src/walk'
import { DomainCheck, Where } from './DomainCheck'
import { Says } from './Names'
import { openApp as openOwn, openNewApp, useBack } from './nav'
import { Badge, Bar, buzz, Chips, Field, Group, IconButton, Next, Row, Scroll, Spinner, SwitchRow, TextButton } from './parts'
import { useList } from './Services'
import { AppBadge, Linked, SiteBadge, Target, useApps } from './WebParts'

export function SitePage() {
  useList()
  const { sheet, settings } = useFlue()
  const apps = useApps()
  // Another address in the same place starts anew.
  const now = useRef({ sheet, n: 0 })
  if (now.current.sheet !== sheet) now.current = { sheet, n: now.current.n + 1 }
  return sheet && settings ? <Site key={now.current.n} f={settings} asked={sheet} apps={apps} /> : null
}

const Choose = ({ lead, title, note, on, disabled, onClick }: { lead: ReactNode; title: string; note: string; on: boolean; disabled: boolean; onClick: () => void }) => (
  <button type="button" className="row" role="radio" aria-checked={on} disabled={disabled} onClick={() => { buzz(6); onClick() }}>{lead}<span className="row-text"><b>{title}</b><small>{note}</small></span><span className="radio" /></button>
)

function Site({ f, asked, apps }: { f: FlueSettings; asked: SiteAsk; apps: Service[] }) {
  const {
    site, root, leads, lead, to, pick, web, chosen, at, websites, links, online, names, first, spare, moving, setMoving,
    host, name, type, typed, home, real, where, fit, safe, url, mayBeAll, holds, idle, same, hint, offered, free: spot,
    certificates, setCertificate, pages, take, looking, onPi, fromPi, folder, setFolder, usePi, copy, otherFolder, single, setSingle,
    more, setMore, balance, setBalance, key, setKey, cache, setCache, limit, setLimit, size, setSize, health, setHealth, wrong, busy, save, button,
  } = useSite(f, asked, apps, () => openOwn('names'))
  // An answer from the Pi itself takes no name away from anybody.
  const ours = useApp((s) => s.info?.network?.cards.flatMap((c) => c.ipv4).join() ?? '').split(',')
  const free = useFree(name, !home || !name || !!site || !!holds || idle || !!hostTrouble(name), ours)
  const says = useRef<HTMLParagraphElement>(null)
  useBack(true, () => (busy ? tell({ text: say('newService.oneMomentStillWork') }) : closeSite()))
  useEffect(() => {
    if (!wrong) return
    buzz(40)
    says.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [wrong])
  const bad = (at: Wrong['at']) => wrong?.at === at && <p ref={says} className="problem after-map" role="alert">{wrong.text}</p>
  const newer = (fresh: boolean) => chooseWebsite((paths) => void take(paths, !fresh))

  const files = web && (
    <div className="stack">
      {chosen === null && !busy && <Chips label={say('site.whereAreFiles')} value={onPi ? 'pi' : 'here'} options={[{ value: 'here', name: say('newService.onThisPhone'), icon: 'phone' }, { value: 'pi', name: say('site.onTheDevice'), icon: 'board' }]} onChange={(v) => fromPi(v === 'pi')} />}
      {busy?.part != null ? <div className="card work-list one" role="status"><span>{say('site.sendingWebsite2')}<small>{Math.round(busy.part * 100)}%</small></span><span className="meter"><i style={{ width: `${busy.part * 100}%` }} /></span></div>
        : looking ? <Spinner text={say('site.lookingThroughFiles')} />
          : pages ? <div className="card list"><Row lead={<SiteBadge />} title={`${pages.name}${pages.inside ? `/${pages.inside}` : ''}`} note={say('files.filesSize', { n: pages.files, size: bytes(pages.size) })} end={<TextButton onClick={() => newer(chosen === null)}>{say('site.others')}</TextButton>} /></div>
            : onPi ? (folder ? <div className="card list"><Row lead={<SiteBadge />} title={last(folder)} note={folder} end={<TextButton onClick={() => setFolder('')}>{say('site.others')}</TextButton>} /></div> : <PiFolder start={useApp.getState().home ?? ''} use={(path) => void usePi(path)} />)
              : chosen ? <div className="card list">
                {!moving && <Row lead={<SiteBadge />} title={last(chosen)} note={links[chosen] ?? chosen} />}
                {!links[chosen] && <Row lead={<Badge icon="upload" tint="blue" />} title={say('site.sendNewVersion')} note={say('site.takesPlaceFiles', { chosen: last(chosen) })} end={<Next />} onClick={() => newer(false)} />}
                <Row lead={<Badge icon="folder" tint="amber" />} title={say('web.showFiles')} end={<Next />} onClick={() => { closeSite(); openApp('files', true, links[chosen] ?? chosen) }} />
              </div>
                : <button type="button" className="pick-files" onClick={() => newer(true)}><span><Icon name="upload" size={30} /></span><b>{say('site.chooseWebsite')}</b><small>{say('site.folderWithIndexHtmlOr')}</small></button>}
      {bad('files')}
      {!busy && chosen === null && <p className="hint">{onPi
        ? !folder ? say('site.filesStayFolderChoose') : copy ? say('site.flueMayNotReadFolder', { spot: spot(last(folder).replace(/[^a-zA-Z0-9]/g, '-')) }) : say('site.filesStayThereWhat')
        : pages ? say('site.filesGoInto', { folder: spot(pages.name) }) : say('site.filesGoNew', { folder: WEBSITES })}</p>}
      {pages && chosen && websiteName(chosen) && <p className="hint">{say('site.theyTakePlaceFiles', { chosen: last(chosen) })}</p>}
      {!busy && !pages && !moving && site?.files && <TextButton onClick={otherFolder}>{chosen ? say('site.useAnotherFolder') : say('site.keepFolderHas')}</TextButton>}
      {(pages || at) && (name || !spare) && <div className="card list"><SwitchRow title={say('site.onePageAllAddresses')} note={say('site.sitesMadeWithReact')} on={single} onChange={setSingle} /></div>}
      {key && <p className="problem">{say('site.soFarAddressAskedKey')}</p>}
    </div>
  )
  const what = (
    <Group key="what" title={moving ? say('site.whatShouldOpen') : spare ? say('site.yourWebsite') : say('site.peopleSee')} note={first ? say('site.notNeededNowCanConnectLater') : undefined}>
      {moving && (
        <div className="stack" role="radiogroup" aria-label={say('site.whatShouldOpen')}>
          <div><p className="label">{say('site.myApps')}</p><div className="card list">
            {leads.map((x) => <Choose key={x.id} lead={<AppBadge runner={x.s.runner} />} title={titleOf(x.s)} note={names(x).join(', ') || (x.ports.length > 1 ? say('site.copies', { n: x.ports.length }) : say('certificates.port3', { port: x.port }))} on={to === x.id} disabled={!!busy} onClick={() => pick(x.id)} />)}
            <Row lead={<Badge icon="plus" tint="teal" />} title={say('site.newApp')} note={say('site.setUpServices')} end={<Next />} onClick={() => openNewApp(typed && name && name !== '*' ? name : undefined)} />
          </div></div>
          <div><p className="label">{say('site.myWebsites')}</p><div className="card list">
            {websites.map((w) => <Choose key={w} lead={<SiteBadge />} title={last(w)} note={online(w).join(', ') || say('site.offline2')} on={to === `web:${w}`} disabled={!!busy} onClick={() => pick(`web:${w}`)} />)}
            <Choose lead={<Badge icon="plus" tint="teal" />} title={say('site.newWebsite')} note={say('site.fromPhoneOrDevice')} on={to === FRESH} disabled={!!busy} onClick={() => pick(FRESH)} />
          </div></div>
        </div>
      )}
      {!moving && !web && <div className="card list"><Row lead={lead ? <AppBadge runner={lead.s.runner} /> : <Badge icon="program" tint="slate" />} title={lead ? titleOf(lead.s) : say('site.somethingElse')} note={lead ? (lead.ports.length > 1 ? say('site.copies', { n: lead.ports.length }) : say('certificates.port3', { port: lead.port })) : root?.to[0]} /></div>}
      {moving && web ? <div className="inset">{files}</div> : files}
      {!web && bad('files')}
      {!moving && site && !busy && <TextButton onClick={() => setMoving(true)}>{say('site.connectSomethingElse')}</TextButton>}
    </Group>
  )
  const full = name || !spare
  const naming = (
    <Group key="name" title={first ? say('site.name') : say('site.itsAddress')} note={spare ? say('site.notNeededNowCanConnectOne') : undefined}>
      <Where real={real && name !== '*'} set={where} disabled={!!busy} />
      {name === '*' ? <div className="card list"><Row lead={<Badge icon="board" tint="teal" />} title={webHost()} note={say('site.nameDeviceItself')} end={<TextButton onClick={() => type(lead?.s.name ?? pages?.name ?? '')}>{say('store.change')}</TextButton>} /></div>
        : <div className={real || host.trim().includes('.') ? '' : 'with-ending'}><Field label={real ? say('site.yourDomain') : say('site.name')} kind="url" value={host} onChange={type} hint={real ? 'photos.example.com' : web ? 'my-site' : 'weather'} end={!real && !host.trim().includes('.') && <span className="ending">{'.local'}</span>} /></div>}
      {spare && (pages || folder) && !name && <TextButton onClick={() => type(offered)}>{say('site.use', { offered: fullHost(offered) })}</TextButton>}
      {bad('name') || (idle ? <p className="hint">{say('site.thereAlreadyOpensNothingYet', { name: nameOf(name) })}</p>
        : holds ? <p className="strip caution"><Icon name="warning" size={22} /><span>{same ? say('site.opensAlreadyChooseAnother', { name: nameOf(name) }) : say('site.opensNowMoveHereOr', { name: nameOf(name), name2: holds.name })}</span></p>
          : home && free.is !== 'nothing' && free.is !== 'unknown' ? <Says free={free} name={name} wrong={null} /> : full && <p className="hint under">{hint}</p>)}
      {real && name !== '*' && <DomainCheck f={f} name={hostTrouble(name) ? '' : name} safe={!!safe} fit={!!fit} />}
      {!real && name !== '*' && mayBeAll && full && <TextButton onClick={() => type('*')}>{say('site.useDevicesOwnName', { webHost: webHost() })}</TextButton>}
      {f.https > 0 && name !== '*' && full && (!real || certificates.length > 0) && (
        <div className="card list">
          <SwitchRow lead={<Badge icon="lock" tint={safe ? 'green' : 'slate'} />} title={say('site.encryptWithHttps')} note={home ? say('site.alsoCalledTlsEach') : fit ? say('site.withCertificateYours') : say('site.noneCertificatesDomain')} on={!!safe} disabled={!home && !fit && !safe} onChange={(on) => setCertificate(on ? (home ? 'home' : fit!) : '')} />
        </div>
      )}
      {safe && certificates.length > 0 && <><p className="label inset">{say('site.certificate')}</p><Chips label={say('site.certificate')} value={safe} options={[...(home ? [{ value: 'home', name: say('site.madeByFlue') }] : []), ...certificates.map((c) => ({ value: c.name, name: c.hosts[0] ? say('site.for', { name: c.name, hosts: c.hosts[0] }) : c.name }))]} onChange={setCertificate} /></>}
    </Group>
  )
  const target = web ? { lead: <SiteBadge />, title: chosen ? last(chosen) : (pages?.name ?? (last(at) || say('site.newWebsite'))), note: pages ? `${pages.files} ${pages.files === 1 ? 'file' : 'files'}` : at ? say('ruleForm.website') : say('site.noFilesYet2') }
    : lead ? { lead: <AppBadge runner={lead.s.runner} />, title: titleOf(lead.s), note: lead.ports.length > 1 ? say('site.copies', { n: lead.ports.length }) : say('certificates.port3', { port: lead.port }) }
      : { lead: <span className="leads-sign none"><Icon name={root ? 'program' : 'link'} size={20} /></span>, title: root ? say('site.somethingElse') : say('site.nothingYet'), note: root?.to[0] ?? say('site.connectAnyTime2') }
  const ready = !!(web ? pages || at : lead || root)
  return (
    <form className="contents" onSubmit={(e) => { e.preventDefault(); void save() }}>
      <Bar title={site ? say('site.changeAddress') : spare || web ? say('site.newWebsite') : say('site.newAddress')}>{site && <IconButton icon="trash" label={say('site.takeAway')} disabled={!!busy} onClick={() => askToDropSite(site, closeSite)} />}</Bar>
      <Scroll>
        <Linked loose={!ready || !name} ways={name ? [{ key: 'name', name: <><Scheme on={!!safe} />{url.replace(/^https?:\/\//, '')}</>, note: safe ? say('certificateParts.encrypted') : say('certificateParts.notEncrypted'), safe: !!safe, icon: safe ? 'lock' : 'network', pace: undefined }] : []} blank={{ text: spare ? say('site.noAddressYet') : say('site.yourAddress'), note: spare ? say('site.connectOneAnyTime2') : say('site.typeName2') }}><Target {...target} /></Linked>
        {first ? <>{naming}{what}</> : <>{what}{naming}</>}
        {!web && (lead || root) && (
          <section className="group">
            <div className="card list"><Row title={say('site.limitsKeysSpeed')} note={more ? undefined : say('site.nothingNeeded')} end={<span className={more ? 'unfold on' : 'unfold'}><Next /></span>} onClick={() => setMore(!more)} />
              {more && <><SwitchRow title={say('site.askApiKey')} note={say('site.onlyProgramsWithKey')} on={key} onChange={setKey} /><SwitchRow title={say('site.keepAnswersMemory')} note={say('site.onlyThoseAppMarks')} on={cache} onChange={setCache} /></>}</div>
            {more && (
              <div className="stack inset">
                {(lead?.ports.length ?? 0) > 1 && <div><p className="label">{say('site.shareVisitors')}</p><Chips label={say('site.shareVisitors')} value={balance} options={(Object.keys(BALANCES) as Balance[]).map((b) => ({ value: b, name: BALANCES[b].name }))} onChange={setBalance} /><p className="hint">{BALANCES[balance].about}</p></div>}
                <Field label={say(key ? 'site.requestsVisitorKey' : 'site.requestsVisitor')} kind="numeric" value={limit} hint={say('site.noLimit2')} onChange={setLimit} />
                <Field label={say('site.largestUploadMb')} kind="numeric" value={size} hint={say('site.noLimit2')} onChange={setSize} />
                <Field label={say('site.pageSaysAppFine2')} kind="url" value={health} hint="/health" onChange={setHealth} />
                {bad('more')}
              </div>
            )}
          </section>
        )}
      </Scroll>
      <footer className="thumb">{busy?.part != null ? <button type="button" className="soft wide" onClick={stopSending}>{say('site.stop')}</button> : <button className="strong wide" disabled={!!busy || looking}>{busy && <i className="spinner" />}{busy ? say('site.saving') : button}</button>}</footer>
    </form>
  )
}

/** Walks through the folders of the Pi until one has an index.html. */
function PiFolder({ start, use }: { start: string; use: (path: string) => void }) {
  const { wrong, setPath, folder } = useWalk(start)
  if (!folder) return wrong ? <p className="problem">{wrong}</p> : <Spinner text={say('piFolder.lookingFoldersDevice')} />
  const { here, parts, folders, ready } = folder
  return (
    <div className="card list walk">
      <div className="walk-head"><b>{parts.at(-1) ?? say('piFolder.wholeDevice')}</b><small>{here}</small></div>
      {wrong && <p className="problem inset">{wrong}</p>}
      {ready && parts.length > 0 && <button type="button" className="row ready" onClick={() => use(here)}><Badge icon="check" tint="green" /><span className="row-text"><b>{say('piFolder.useFolder')}</b><small>{say('site.hasIndexHtml')}</small></span></button>}
      {parts.length > 0 && <Row lead={<Badge icon="up" tint="slate" />} title={say('site.oneFolderUp')} onClick={() => setPath(`/${parts.slice(0, -1).join('/')}`)} />}
      {folders.map((e) => e.usable ? <Row key={e.name} lead={<Badge icon="folder" tint="amber" />} title={e.name} end={<Next />} onClick={() => setPath(`${here === '/' ? '' : here}/${e.name}`)} /> : <Row key={e.name} lead={<Badge icon="lock" tint="slate" />} title={e.name} note={say('site.mayNotOpen')} />)}
      {!folders.length && !ready && <Row title={say('piFolder.noFoldersHere')} />}
    </div>
  )
}
