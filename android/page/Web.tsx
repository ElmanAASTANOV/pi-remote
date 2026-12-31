/** Names, websites and ports that Flue leads visitors by. */
import { useState } from 'react'
import { count as asNumber, list as allOf, rich, say, sentences } from '../../src/language'
import { askToDisconnect, askToDropPort, askToDropSite, askToMove, askToTrashWebsite, chooseWebsite, openFlue, openSite, unlock, useFlue } from '../../src/flue'
import { bytes, percent } from '../../src/format'
import { addressOf, balanceOf, keyOfPort, opensNothing, paceText, shownBy, urlOf, type FlueSettings, type Shown } from '../../src/probe/flue'
import { copyPorts, shortSpan, titleOf, type Service } from '../../src/probe/services'
import { openUrl, useServices, webAddress, webHost } from '../../src/services'
import { openApp, useApp } from '../../src/store'
import { Spark } from '../../src/ui/Chart'
import { GOOD_FOR, Scene } from '../../src/ui/FlueScene'
import { FlueSign } from '../../src/ui/FlueSign'
import { Icon } from '../../src/ui/icons'
import { open, openNewApp } from './nav'
import { RefreshBar } from './Refresh'
import { Badge, Bar, copy, Empty, Group, IconButton, Next, Restarting, Row, Scroll, Sheet, showActions, Spinner, TextButton, type Action } from './parts'
import { useList } from './Services'
import { AppBadge, FlueBadge, Linked, SiteBadge, Target, UpdateStrip, useApps, useFlueLive, WallHints, type Way } from './WebParts'

const last = (path: string) => path.slice(path.lastIndexOf('/') + 1)
const bare = (url: string) => url.replace(/^https?:\/\//, '')
const again = () => Promise.race([openFlue(), new Promise((done) => setTimeout(done, 900))])

const SHARED = { turns: 'web.copiesTurns', fewest: 'web.copiesFewest', visitor: 'web.copiesVisitor' } as const

export function WebPage() {
  useList(true)
  useFlueLive(true)
  const { flue, settings, locked, doing, problem } = useFlue()
  const away = useApp((s) => !!s.away)
  if (away) return <><Bar title={say('homeMenus.webAddresses')} /><Restarting /></>
  if (doing?.what === 'remove') return <><Bar title={say('homeMenus.webAddresses')} /><Spinner text={say('web.removingFlue')} /></>
  if (!flue) return <><Bar title={say('homeMenus.webAddresses')} />{problem ? <Empty icon="warning" title={say('names.noAnswerYet')} text={say('services.appKeepsTrying', { problem })} /> : <Spinner text={say('web.lookingDevice')} />}</>
  if (!flue.version) return <Setup kept={flue.kept} busy={doing?.step ?? null} problem={problem} />
  if (!settings) return (
    <>
      <Bar title={say('homeMenus.webAddresses')} />
      {locked ? <Empty icon="key" title={say('keys.forAdministrators')} text={say('web.typePasswordOnceSee')}><button className="strong" onClick={unlock}>{say('web.showThem')}</button></Empty>
        : problem ? <Empty icon="warning" title={say('names.noAnswerYet')} text={problem} /> : <Spinner text={say('homeLocks.readingAddresses')} />}
    </>
  )
  return <Open f={settings} />
}

function Setup({ kept, busy, problem }: { kept: boolean; busy: string | null; problem: string | null }) {
  const host = useApp((s) => s.info!.host)
  const stoker = useServices((s) => s.stoker)
  return (
    <>
      <Bar title={say('homeMenus.webAddresses')} />
      <Scroll>
        <section className="flue-hero first"><Scene lanes={3} busy={!!busy} /><h2>{say('web.giveAppsWebAddress')}</h2><p>{say('web.flueSmallWebServerLeads', { host })}</p></section>
        <div className="card list">{GOOD_FOR.map(([icon, title, text]) => <div key={title} className="row"><Badge icon={icon} tint="teal" /><span className="row-text full"><b>{title}</b><small>{text}</small></span></div>)}</div>
        <p className="footnote">{sentences(kept && say('web.keptSettings'), say('web.takesAbout'), stoker && !stoker.version && say('web.comesWithStoker'), say('web.canRemove'))}</p>
      </Scroll>
      <footer className="thumb">{problem && <p className="problem" role="alert">{problem}</p>}<button className="strong wide" disabled={!!busy} onClick={() => open({ is: 'store-app', id: 'flue' }, 'store')}>{busy ? <><i className="spinner" />{busy}…</> : say('web.getFlueFromStore')}</button></footer>
    </>
  )
}

function Open({ f }: { f: FlueSettings }) {
  const { status, paces, problem, keys, websites, links } = useFlue()
  const apps = useApps()
  const cpu = useServices((s) => s.history.flue?.at(-1)?.cpu)
  /** The address that shall open something else. */
  const [linking, setLinking] = useState<string | null>(null)
  const sites = f.site ?? []
  const forwards = f.forward ?? []
  const shown = shownBy(f, websites, apps.map(copyPorts))
  const served = apps.map((s, i) => ({ s, by: shown.apps[i]! })).filter(({ s }) => s.ports.length > 0)
  const count = sites.length - shown.free.length + forwards.length
  const total = status ? [...status.sites, ...status.forwards].reduce((n, s) => ({ requests: n.requests + s.count.requests, errors: n.errors + s.count.errors, cached: n.cached + s.count.cached }), { requests: 0, errors: 0, cached: 0 }) : null
  const all = (paces[''] ?? []).slice(-40).map((p) => p.requests)
  const locked = f.https ? sites.filter((s) => s.certificate).length : 0

  const website = () => chooseWebsite((paths) => void openSite({ host: null, website: true, paths }))
  const add = () => showActions({ title: say('web.whatNew'), items: [
    { label: say('ruleForm.website'), icon: 'picture', note: say('web.pagesFromPhoneOr'), run: () => void openSite({ host: null, website: true }) },
    { label: say('devicePicker.address'), icon: 'network', note: say('web.nameSuchAsPhotos'), run: () => void openSite({ host: null }) },
    { label: say('web.app'), icon: 'program', note: say('web.programStokerKeepsRunning'), run: () => openNewApp() },
  ] })
  const more = () => showActions({ title: say('newService.flue'), note: status ? say('web.upFor', { version: status.version, uptime_s: shortSpan(status.uptime_s) }) : undefined, lead: <FlueBadge />, items: [
    { label: say('web.whatUsesLog'), icon: 'gauge', run: () => open({ is: 'service', name: 'flue' }) },
    { label: say('web.settingsFile'), icon: 'folder', run: () => openApp('files', true, '/etc/flue', 'root') },
    null,
    { label: say('web.showFlueStore'), icon: 'store', run: () => open({ is: 'store-app', id: 'flue' }, 'store') },
  ] })

  const pace = (key: string, to: string[]) => ({ pace: paces[key]?.at(-1)?.requests, dead: to.length > 0 && to.every((t) => status?.targets.find((x) => x.address === t)?.down) })
  const waysOf = ({ sites, forwards }: Shown): Way[] => [
    ...sites.map((s): Way => {
      const root = s.route?.find((r) => r.path === '/')
      const [url, safe] = [urlOf(f, s, webHost()), !!s.certificate && f.https > 0]
      const special = [
        ...(s.host === '*' ? [say('web.allOtherNames')] : []), ...(s.route?.some((r) => r.api_key) ? [say('web.needsKey')] : []), ...(root?.requests_per_minute ? [say('web.upMinute', { requests_per_minute: root.requests_per_minute })] : []),
        ...(s.route ?? []).filter((r) => r.path !== '/').map((r) => say('web.goesTo', { path: r.path, to: r.to[0] })),
      ]
      const free = opensNothing(s)
      const items: (Action | null)[] = [
        ...(free ? [] : [{ label: say('https.openIt'), icon: 'open' as const, run: () => openUrl(url) }]),
        { label: say('https.copyAddress'), icon: 'copy', run: () => copy(url, say('https.addressCopied')) },
        { label: free ? say('web.connectIt') : say('web.connectSomethingElse'), icon: 'link', run: () => setLinking(s.host) },
        { label: say('web.nameHttpsLimits'), icon: 'gear', run: () => void openSite({ host: s.host }) },
        null,
        ...(free ? [] : [{ label: say('web.disconnect2'), icon: 'cut' as const, note: say('web.addressStays'), run: () => askToDisconnect(s) }]),
        { label: say('web.takeAway2'), icon: 'trash', bad: true, run: () => askToDropSite(s) },
      ]
      return { key: s.host, name: bare(url), note: special.join(', ') || (safe ? say('certificateParts.encrypted') : say('certificateParts.notEncrypted')), safe, icon: safe ? 'lock' : 'network', ...(!free && pace(s.host, root?.to ?? [])), run: () => showActions({ title: bare(url), note: safe ? say('web.encryptedWithHttps') : say('certificateParts.notEncrypted'), items }) }
    }),
    ...forwards.map((x): Way => {
      const [key, url] = [keyOfPort(x.port), webAddress(x.port)]
      return { key, name: bare(url), note: say('web.wholePort2'), safe: false, icon: 'cable', ...pace(key, x.to), run: () => showActions({ title: bare(url), note: say('web.fluePassesWholePort'), items: [
        { label: say('https.openIt'), icon: 'open', run: () => openUrl(url) }, { label: say('https.copyAddress'), icon: 'copy', run: () => copy(url, say('https.addressCopied')) },
        { label: say('web.connectSomethingElse'), icon: 'link', run: () => setLinking(key) }, null, { label: say('web.takeAway2'), icon: 'trash', bad: true, run: () => askToDropPort(x.port) },
      ] }) }
    }),
  ]

  function siteCard({ folder, ...by }: Shown & { folder: string }) {
    const [name, first, from] = [last(folder), by.sites[0], links[folder]]
    const give = () => void openSite({ host: null, website: true, folder })
    const actions = () => showActions({ title: name, note: from ?? folder, lead: <SiteBadge />, items: [
      ...(first && !from ? [{ label: say('site.sendNewVersion'), icon: 'upload' as const, run: () => chooseWebsite((paths) => void openSite({ host: first.host, website: true, paths })) }] : []),
      { label: first ? say('web.addAnotherAddress2') : say('web.giveAddress2'), icon: 'network', run: give }, { label: say('web.showFiles'), icon: 'folder', run: () => openApp('files', true, from ?? folder) },
      ...(first ? [] : [null, { label: from ? say('web.takeOffPage2') : say('carry.moveTrash'), icon: 'trash' as const, bad: true, run: () => askToTrashWebsite(folder) }]),
    ] })
    return <Linked key={folder} label={name} ways={waysOf(by)} off={!first} blank={{ text: say('web.giveAddress2'), note: say('web.soPeopleCanOpen2'), run: give }}><Target lead={<SiteBadge />} title={name} note={first ? say('ruleForm.website') : say('web.websiteOffline')} onClick={actions} /></Linked>
  }
  function appCard(s: Service, by: Shown) {
    const ports = copyPorts(s)
    const give = () => void openSite({ host: null, app: s.name })
    const note = ports.length > 1 && s.copies ? <><span className="lights">{ports.map((p) => { const t = status?.targets.find((x) => x.address === addressOf(p)); return <i key={p} className={!t ? '' : t.down ? 'down' : 'up'} /> })}</span>{say(SHARED[balanceOf(f, ports)], { n: ports.length })}</> : say('web.appPort2', { value: allOf(s.ports) })
    return <Linked key={s.name} label={titleOf(s)} ways={waysOf(by)} blank={{ text: say('web.giveAddress2'), note: say('web.soFar2', { ports: bare(webAddress(s.ports[0]!)) }), run: give }}>
      <Target lead={<AppBadge runner={s.runner} />} title={titleOf(s)} note={note} onClick={() => showActions({ title: titleOf(s), lead: <AppBadge runner={s.runner} />, items: [...(by.sites.length + by.forwards.length ? [{ label: say('web.showRequests'), icon: 'fork' as const, note: ports.length > 1 ? say('web.whichCopyGetsEach') : say('web.asTheyCome'), run: () => open({ is: 'requests', name: s.name }) }] : []), { label: say('web.showApp'), icon: 'gauge', run: () => open({ is: 'service', name: s.name }, 'services') }, { label: say('web.addAnotherAddress2'), icon: 'network', run: give }] })} />
    </Linked>
  }

  return (
    <>
      <Bar title={say('homeMenus.webAddresses')}><IconButton icon="dots" label={say('web.more')} onClick={more} /></Bar>
      <Scroll onRefresh={again}>
        <RefreshBar />
        <section className="flue-hero">
          <header><span><FlueSign size={26} /></span><div><h2>{count ? rich('web.online', { n: count, big: (words) => <b key={count}>{words}</b> }) : say('web.readyFirstAddress')}</h2><p>{all.length ? say(all.at(-1) ? 'web.paceNow' : 'web.noRequestsNow', { pace: paceText(all.at(-1)!) }) : say('web.countingVisitors')}</p></div></header>
          <span className="flue-spark" aria-hidden="true">{all.length > 1 && <Spark values={all} max={Math.max(1, ...all) * 1.15} width={320} height={44} />}</span>
          {!!total?.requests && <div className="flue-total"><p><b>{asNumber(total.requests)}</b><span>{say('web.requestsIn', { n: total.requests, span: shortSpan(status!.uptime_s) })}</span><small>{say('web.answeredFromMemory', { percent: percent((total.cached / total.requests) * 100) })}</small></p>
            <svg viewBox="0 0 104 104" aria-hidden="true"><circle cx="52" cy="52" r="42" /><circle className="part" cx="52" cy="52" r="42" pathLength="100" strokeDasharray={`${(total.cached / total.requests) * 100} 100`} /></svg></div>}
          <dl>
            <div><dt>{say('processPanel.connections')}</dt><dd>{status?.connections ?? '…'}</dd></div>
            <div className={total?.errors ? 'bad' : ''}><dt>{say('web.errors')}</dt><dd>{total ? asNumber(total.errors) : '…'}</dd></div>
            <div><dt>{say('web.flueUses')}</dt><dd>{status ? bytes(status.memory, 1024) : '…'}</dd>{cpu !== undefined && <small>{say('web.cpu', { percent: percent(cpu) })}</small>}</div>
          </dl>
        </section>
        {[...(problem ? [problem] : []), ...(status?.problems ?? [])].map((p) => <p key={p} className="problem" role="alert">{p}</p>)}
        <UpdateStrip />
        <WallHints f={f} apps={apps} />
        {shown.free.length > 0 && <Group title={say('web.notConnectedYet')} note={say('web.tapOneChooseWhat')}><div className="stack">{shown.free.map((s) => <Linked key={s.host} loose ways={waysOf({ sites: [s], forwards: [] })}><button className="row target" onClick={() => setLinking(s.host)}><span className="leads-sign none"><Icon name="link" size={20} /></span><span className="row-text"><b>{say('web.chooseWhatOpens')}</b><small>{say('web.appOrWebsite')}</small></span><Next /></button></Linked>)}</div></Group>}
        <Group title={say('web.websites')} note={say('web.flueShowsFilesItself')}>
          {shown.websites.length ? <div className="stack">{shown.websites.map(siteCard)}</div> : <div className="card list"><Row lead={<SiteBadge />} title={say('web.putWebsiteOnline')} note={say('web.folderWithIndexHtml')} end={<Next />} onClick={website} /></div>}
        </Group>
        <Group title={say('web.apps')} note={say('web.flueLeadsVisitorsThem')}>
          {served.length ? <div className="stack">{served.map(({ s, by }) => appCard(s, by))}</div> : <div className="card list"><Row lead={<Badge icon="program" tint="amber" />} title={say('web.addFirstApp')} note={say('web.stokerKeepsRunning')} end={<Next />} onClick={() => openNewApp()} /></div>}
        </Group>
        {shown.others.sites.length + shown.others.forwards.length > 0 && <Group title={say('web.somethingElse')} note={say('web.noneApps')}><div className="stack">
          {[...shown.others.sites.map((x) => ({ sites: [x], forwards: [], to: x.route?.find((r) => r.path === '/')?.to[0] })), ...shown.others.forwards.map((x) => ({ sites: [], forwards: [x], to: x.to[0] }))].map(({ to, ...by }) => { const ways = waysOf(by); return <Linked key={ways[0]!.key} ways={ways}><Target lead={<Badge icon="program" tint="slate" />} title={to ?? say('web.nothingYet')} note={say('web.notOneApps')} /></Linked> })}
        </div></Group>}
        <Group title={say('look.safety')}><div className="card list">
          <Row lead={<Badge icon="lock" tint="green" />} title={say('web.locksCertificates')} note={locked ? say('web.haveHttps', { locked, n: sites.length }) : say('web.noNameHasHttps')} end={<Next />} onClick={() => open({ is: 'https' })} />
          <Row lead={<Badge icon="key" tint="violet" />} title={say('web.apiKeys')} note={keys.length ? say('web.keysPrograms', { n: keys.length }) : say('web.programsUseApps')} end={<Next />} onClick={() => open({ is: 'keys' })} />
        </div></Group>
      </Scroll>
      <button className="fab wide" onClick={add}><Icon name="plus" size={26} /> {say('https.new')}</button>
      {linking && <Connect f={f} at={linking} apps={apps} websites={shown.websites.map((w) => w.folder)} onClose={() => setLinking(null)} />}
    </>
  )
}

/** What a desktop does by pulling an arrow: choose what an address opens. */
function Connect({ f, at, apps, websites, onClose }: { f: FlueSettings; at: string; apps: Service[]; websites: string[]; onClose: () => void }) {
  const site = f.site?.find((s) => s.host === at)
  const to = site?.route?.find((r) => r.path === '/')?.to ?? f.forward?.find((x) => keyOfPort(x.port) === at)?.to ?? []
  const has = (s: Service) => copyPorts(s).some((p) => to.includes(addressOf(p)))
  const go = (target: string) => { onClose(); askToMove(at, target) }
  const row = (key: string, lead: React.ReactNode, title: string, note: string, now: boolean) => <Row key={key} lead={lead} title={title} note={now ? say('web.opensNow') : note} end={now ? <Icon name="check" size={22} /> : <Next />} onClick={() => (now ? onClose() : go(key))} />
  const list = apps.filter((s) => s.ports.length)
  return (
    <Sheet label={say('site.whatShouldOpen')} onClose={onClose}>
      <header className="sheet-head"><div><h2>{at.startsWith(':') ? say('web.shouldPortOpen', { port: at.slice(1) }) : say('web.shouldOpen', { name: at === '*' ? webHost() : at })}</h2></div></header>
      <div className="connect">
        <h3 className="head">{say('services.myApps')}</h3>
        <div className="card list">{list.map((s) => row(`app:${s.name}`, <AppBadge runner={s.runner} />, titleOf(s), (s.copies?.length ?? 0) > 1 ? say('service.copies', { n: s.copies!.length }) : say('web.port', { value: allOf(s.ports) }), has(s)))}{!list.length && <Row title={say('web.noAppHasPort')} />}</div>
        {site && <><h3 className="head">{say('site.myWebsites')}</h3>
          <div className="card list">{websites.map((w) => row(`web:${w}`, <SiteBadge />, last(w), say('ruleForm.website'), site.files === w))}
            {!site.files && <Row lead={<Badge icon="plus" tint="teal" />} title={say('web.newWebsite')} note={say('site.fromPhoneOrDevice')} end={<Next />} onClick={() => { onClose(); void openSite({ host: at, website: true }) }} />}</div></>}
      </div>
      {!site && <p className="footnote">{say('web.websiteNeedsNamePort')}</p>}
      <TextButton onClick={onClose}>{say('web.cancel')}</TextButton>
    </Sheet>
  )
}
