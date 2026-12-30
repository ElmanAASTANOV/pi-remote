/** Names, websites and ports that Flue leads visitors by. */
import { useState } from 'react'
import { askToDisconnect, askToDropPort, askToDropSite, askToMove, askToTrashWebsite, chooseWebsite, openFlue, openSite, unlock, useFlue } from '../../src/flue'
import { bytes, percent } from '../../src/format'
import { addressOf, BALANCES, balanceOf, keyOfPort, opensNothing, paceText, shownBy, urlOf, type FlueSettings, type Shown } from '../../src/probe/flue'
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

export function WebPage() {
  useList(true)
  useFlueLive(true)
  const { flue, settings, locked, doing, problem } = useFlue()
  const away = useApp((s) => !!s.away)
  if (away) return <><Bar title="Web addresses" /><Restarting /></>
  if (doing?.what === 'remove') return <><Bar title="Web addresses" /><Spinner text="Removing Flue…" /></>
  if (!flue) return <><Bar title="Web addresses" />{problem ? <Empty icon="warning" title="No answer yet" text={`${problem} The app keeps trying.`} /> : <Spinner text="Looking at the device…" />}</>
  if (!flue.version) return <Setup kept={flue.kept} busy={doing?.step ?? null} problem={problem} />
  if (!settings) return (
    <>
      <Bar title="Web addresses" />
      {locked ? <Empty icon="key" title="For administrators" text="Type your password once to see the addresses and keys of this device."><button className="strong" onClick={unlock}>Show them</button></Empty>
        : problem ? <Empty icon="warning" title="No answer yet" text={problem} /> : <Spinner text="Reading the addresses…" />}
    </>
  )
  return <Open f={settings} />
}

function Setup({ kept, busy, problem }: { kept: boolean; busy: string | null; problem: string | null }) {
  const host = useApp((s) => s.info!.host)
  const stoker = useServices((s) => s.stoker)
  return (
    <>
      <Bar title="Web addresses" />
      <Scroll>
        <section className="flue-hero first"><Scene lanes={3} busy={!!busy} /><h2>Give your apps a web address</h2><p>Flue is a small web server for {host}. It leads each visitor to the right app.</p></section>
        <div className="card list">{GOOD_FOR.map(([icon, title, text]) => <div key={title} className="row"><Badge icon={icon} tint="teal" /><span className="row-text full"><b>{title}</b><small>{text.replace('Drop a folder with pages here', 'Send a folder with pages')}</small></span></div>)}</div>
        <p className="footnote">{kept ? 'Your settings from last time are still there. ' : ''}About 3 MB of disk and 3 MB of memory.{stoker && !stoker.version ? ' It comes with Stoker, which keeps it running.' : ''} You can remove it here at any time.</p>
      </Scroll>
      <footer className="thumb">{problem && <p className="problem" role="alert">{problem}</p>}<button className="strong wide" disabled={!!busy} onClick={() => open({ is: 'store-app', id: 'flue' }, 'store')}>{busy ? <><i className="spinner" />{busy}…</> : 'Get Flue from the Store'}</button></footer>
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
  const add = () => showActions({ title: 'What is new?', items: [
    { label: 'Website', icon: 'picture', note: 'Pages from this phone or a folder on the device', run: () => void openSite({ host: null, website: true }) },
    { label: 'Address', icon: 'network', note: 'A name such as photos.local', run: () => void openSite({ host: null }) },
    { label: 'App', icon: 'program', note: 'A program that Stoker keeps running', run: () => openNewApp() },
  ] })
  const more = () => showActions({ title: 'Flue', note: status ? `${status.version}, up for ${shortSpan(status.uptime_s)}` : undefined, lead: <FlueBadge />, items: [
    { label: 'What it uses, and its log', icon: 'gauge', run: () => open({ is: 'service', name: 'flue' }) },
    { label: 'Its settings file', icon: 'folder', run: () => openApp('files', true, '/etc/flue', 'root') },
    null,
    { label: 'Show Flue in the Store', icon: 'store', run: () => open({ is: 'store-app', id: 'flue' }, 'store') },
  ] })

  const pace = (key: string, to: string[]) => ({ pace: paces[key]?.at(-1)?.requests, dead: to.length > 0 && to.every((t) => status?.targets.find((x) => x.address === t)?.down) })
  const waysOf = ({ sites, forwards }: Shown): Way[] => [
    ...sites.map((s): Way => {
      const root = s.route?.find((r) => r.path === '/')
      const [url, safe] = [urlOf(f, s, webHost()), !!s.certificate && f.https > 0]
      const special = [
        ...(s.host === '*' ? ['and all other names'] : []), ...(s.route?.some((r) => r.api_key) ? ['needs a key'] : []), ...(root?.requests_per_minute ? [`up to ${root.requests_per_minute} a minute`] : []),
        ...(s.route ?? []).filter((r) => r.path !== '/').map((r) => `${r.path} goes to ${r.to[0]}`),
      ]
      const free = opensNothing(s)
      const items: (Action | null)[] = [
        ...(free ? [] : [{ label: 'Open it', icon: 'open' as const, run: () => openUrl(url) }]),
        { label: 'Copy the address', icon: 'copy', run: () => copy(url, 'Address copied') },
        { label: free ? 'Connect it' : 'Connect to something else', icon: 'link', run: () => setLinking(s.host) },
        { label: 'Name, https and limits', icon: 'gear', run: () => void openSite({ host: s.host }) },
        null,
        ...(free ? [] : [{ label: 'Disconnect', icon: 'cut' as const, note: 'The address stays', run: () => askToDisconnect(s) }]),
        { label: 'Take it away', icon: 'trash', bad: true, run: () => askToDropSite(s) },
      ]
      return { key: s.host, name: bare(url), note: special.join(', ') || (safe ? 'Encrypted' : 'Not encrypted'), safe, icon: safe ? 'lock' : 'network', ...(!free && pace(s.host, root?.to ?? [])), run: () => showActions({ title: bare(url), note: safe ? 'Encrypted with https' : 'Not encrypted', items }) }
    }),
    ...forwards.map((x): Way => {
      const [key, url] = [keyOfPort(x.port), webAddress(x.port)]
      return { key, name: bare(url), note: 'The whole port', safe: false, icon: 'cable', ...pace(key, x.to), run: () => showActions({ title: bare(url), note: 'Flue passes the whole port on', items: [
        { label: 'Open it', icon: 'open', run: () => openUrl(url) }, { label: 'Copy the address', icon: 'copy', run: () => copy(url, 'Address copied') },
        { label: 'Connect to something else', icon: 'link', run: () => setLinking(key) }, null, { label: 'Take it away', icon: 'trash', bad: true, run: () => askToDropPort(x.port) },
      ] }) }
    }),
  ]

  function siteCard({ folder, ...by }: Shown & { folder: string }) {
    const [name, first, from] = [last(folder), by.sites[0], links[folder]]
    const give = () => void openSite({ host: null, website: true, folder })
    const actions = () => showActions({ title: name, note: from ?? folder, lead: <SiteBadge />, items: [
      ...(first && !from ? [{ label: 'Send a new version', icon: 'upload' as const, run: () => chooseWebsite((paths) => void openSite({ host: first.host, website: true, paths })) }] : []),
      { label: first ? 'Add another address' : 'Give it an address', icon: 'network', run: give }, { label: 'Show the files', icon: 'folder', run: () => openApp('files', true, from ?? folder) },
      ...(first ? [] : [null, { label: from ? 'Take it off this page' : 'Move to Trash', icon: 'trash' as const, bad: true, run: () => askToTrashWebsite(folder) }]),
    ] })
    return <Linked key={folder} label={name} ways={waysOf(by)} off={!first} blank={{ text: 'Give it an address', note: 'So people can open it', run: give }}><Target lead={<SiteBadge />} title={name} note={first ? 'Website' : 'Website, offline'} onClick={actions} /></Linked>
  }
  function appCard(s: Service, by: Shown) {
    const ports = copyPorts(s)
    const give = () => void openSite({ host: null, app: s.name })
    const note = ports.length > 1 && s.copies ? <><span className="lights">{ports.map((p) => { const t = status?.targets.find((x) => x.address === addressOf(p)); return <i key={p} className={!t ? '' : t.down ? 'down' : 'up'} /> })}</span>{ports.length} copies, {BALANCES[balanceOf(f, ports)].name.toLowerCase()}</> : `App, port ${s.ports.join(' and ')}`
    return <Linked key={s.name} label={titleOf(s)} ways={waysOf(by)} blank={{ text: 'Give it an address', note: `So far ${bare(webAddress(s.ports[0]!))}`, run: give }}>
      <Target lead={<AppBadge runner={s.runner} />} title={titleOf(s)} note={note} onClick={() => showActions({ title: titleOf(s), lead: <AppBadge runner={s.runner} />, items: [...(by.sites.length + by.forwards.length ? [{ label: 'Show its requests', icon: 'fork' as const, note: ports.length > 1 ? 'And which copy gets each one' : 'As they come in', run: () => open({ is: 'requests', name: s.name }) }] : []), { label: 'Show the app', icon: 'gauge', run: () => open({ is: 'service', name: s.name }, 'services') }, { label: 'Add another address', icon: 'network', run: give }] })} />
    </Linked>
  }

  return (
    <>
      <Bar title="Web addresses"><IconButton icon="dots" label="More" onClick={more} /></Bar>
      <Scroll onRefresh={again}>
        <RefreshBar />
        <section className="flue-hero">
          <header><span><FlueSign size={26} /></span><div><h2>{count ? <><b key={count}>{count}</b> {count === 1 ? 'address is' : 'addresses are'} online</> : 'Ready for the first address'}</h2><p>{all.length ? `${paceText(all.at(-1)!)}${all.at(-1) ? '' : ' requests'} right now` : 'Counting the visitors…'}</p></div></header>
          <span className="flue-spark" aria-hidden="true">{all.length > 1 && <Spark values={all} max={Math.max(1, ...all) * 1.15} width={320} height={44} />}</span>
          {!!total?.requests && <div className="flue-total"><p><b>{total.requests.toLocaleString('en')}</b><span>{total.requests === 1 ? 'request' : 'requests'} in {shortSpan(status!.uptime_s)}</span><small>{percent((total.cached / total.requests) * 100)} answered from memory</small></p>
            <svg viewBox="0 0 104 104" aria-hidden="true"><circle cx="52" cy="52" r="42" /><circle className="part" cx="52" cy="52" r="42" pathLength="100" strokeDasharray={`${(total.cached / total.requests) * 100} 100`} /></svg></div>}
          <dl>
            <div><dt>Connections</dt><dd>{status?.connections ?? '…'}</dd></div>
            <div className={total?.errors ? 'bad' : ''}><dt>Errors</dt><dd>{total ? total.errors.toLocaleString() : '…'}</dd></div>
            <div><dt>Flue uses</dt><dd>{status ? bytes(status.memory, 1024) : '…'}</dd>{cpu !== undefined && <small>{percent(cpu)} CPU</small>}</div>
          </dl>
        </section>
        {[...(problem ? [problem] : []), ...(status?.problems ?? [])].map((p) => <p key={p} className="problem" role="alert">{p}</p>)}
        <UpdateStrip />
        <WallHints f={f} apps={apps} />
        {shown.free.length > 0 && <Group title="Not connected yet" note="Tap one to choose what it opens"><div className="stack">{shown.free.map((s) => <Linked key={s.host} loose ways={waysOf({ sites: [s], forwards: [] })}><button className="row target" onClick={() => setLinking(s.host)}><span className="leads-sign none"><Icon name="link" size={20} /></span><span className="row-text"><b>Choose what it opens</b><small>An app or a website</small></span><Next /></button></Linked>)}</div></Group>}
        <Group title="Websites" note="Flue shows the files itself">
          {shown.websites.length ? <div className="stack">{shown.websites.map(siteCard)}</div> : <div className="card list"><Row lead={<SiteBadge />} title="Put a website online" note="A folder with an index.html" end={<Next />} onClick={website} /></div>}
        </Group>
        <Group title="Apps" note="Flue leads visitors to them">
          {served.length ? <div className="stack">{served.map(({ s, by }) => appCard(s, by))}</div> : <div className="card list"><Row lead={<Badge icon="program" tint="amber" />} title="Add your first app" note="Stoker keeps it running" end={<Next />} onClick={() => openNewApp()} /></div>}
        </Group>
        {shown.others.sites.length + shown.others.forwards.length > 0 && <Group title="Something else" note="None of your apps"><div className="stack">
          {[...shown.others.sites.map((x) => ({ sites: [x], forwards: [], to: x.route?.find((r) => r.path === '/')?.to[0] })), ...shown.others.forwards.map((x) => ({ sites: [], forwards: [x], to: x.to[0] }))].map(({ to, ...by }) => { const ways = waysOf(by); return <Linked key={ways[0]!.key} ways={ways}><Target lead={<Badge icon="program" tint="slate" />} title={to ?? 'Nothing yet'} note="Not one of your apps" /></Linked> })}
        </div></Group>}
        <Group title="Safety"><div className="card list">
          <Row lead={<Badge icon="lock" tint="green" />} title="Locks and certificates" note={locked ? `${locked} of ${sites.length} ${sites.length === 1 ? 'name has' : 'names have'} https` : 'No name has https yet'} end={<Next />} onClick={() => open({ is: 'https' })} />
          <Row lead={<Badge icon="key" tint="violet" />} title="API keys" note={keys.length ? `${keys.length} ${keys.length === 1 ? 'key' : 'keys'} for programs` : 'For programs that use your apps'} end={<Next />} onClick={() => open({ is: 'keys' })} />
        </div></Group>
      </Scroll>
      <button className="fab wide" onClick={add}><Icon name="plus" size={26} /> New</button>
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
  const row = (key: string, lead: React.ReactNode, title: string, note: string, now: boolean) => <Row key={key} lead={lead} title={title} note={now ? 'Opens it now' : note} end={now ? <Icon name="check" size={22} /> : <Next />} onClick={() => (now ? onClose() : go(key))} />
  const list = apps.filter((s) => s.ports.length)
  return (
    <Sheet label="What should it open?" onClose={onClose}>
      <header className="sheet-head"><div><h2>What should {at.startsWith(':') ? `port ${at.slice(1)}` : at === '*' ? webHost() : at} open?</h2></div></header>
      <div className="connect">
        <h3 className="head">My apps</h3>
        <div className="card list">{list.map((s) => row(`app:${s.name}`, <AppBadge runner={s.runner} />, titleOf(s), (s.copies?.length ?? 0) > 1 ? `${s.copies!.length} copies` : `Port ${s.ports.join(' and ')}`, has(s)))}{!list.length && <Row title="No app has a port yet" />}</div>
        {site && <><h3 className="head">My websites</h3>
          <div className="card list">{websites.map((w) => row(`web:${w}`, <SiteBadge />, last(w), 'Website', site.files === w))}
            {!site.files && <Row lead={<Badge icon="plus" tint="teal" />} title="New website" note="From this phone or the device" end={<Next />} onClick={() => { onClose(); void openSite({ host: at, website: true }) }} />}</div></>}
      </div>
      {!site && <p className="footnote">A website needs a name. A port alone leads to an app.</p>}
      <TextButton onClick={onClose}>Cancel</TextButton>
    </Sheet>
  )
}
