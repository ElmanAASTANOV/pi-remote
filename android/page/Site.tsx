/** One address: its name, what it opens, and its lock. Also puts a new website online. */
import { useEffect, useRef, type ReactNode } from 'react'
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
  useBack(true, () => (busy ? tell({ text: 'One moment, it is still at work.' }) : closeSite()))
  useEffect(() => {
    if (!wrong) return
    buzz(40)
    says.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [wrong])
  const bad = (at: Wrong['at']) => wrong?.at === at && <p ref={says} className="problem after-map" role="alert">{wrong.text}</p>
  const newer = (fresh: boolean) => chooseWebsite((paths) => void take(paths, !fresh))

  const files = web && (
    <div className="stack">
      {chosen === null && !busy && <Chips label="Where are the files?" value={onPi ? 'pi' : 'here'} options={[{ value: 'here', name: 'On this phone', icon: 'phone' }, { value: 'pi', name: 'On the device', icon: 'board' }]} onChange={(v) => fromPi(v === 'pi')} />}
      {busy?.part != null ? <div className="card work-list one" role="status"><span>Sending your website…<small>{Math.round(busy.part * 100)}%</small></span><span className="meter"><i style={{ width: `${busy.part * 100}%` }} /></span></div>
        : looking ? <Spinner text="Looking through the files…" />
          : pages ? <div className="card list"><Row lead={<SiteBadge />} title={`${pages.name}${pages.inside ? `/${pages.inside}` : ''}`} note={`${pages.files} ${pages.files === 1 ? 'file' : 'files'}, ${bytes(pages.size)}`} end={<TextButton onClick={() => newer(chosen === null)}>Others</TextButton>} /></div>
            : onPi ? (folder ? <div className="card list"><Row lead={<SiteBadge />} title={last(folder)} note={folder} end={<TextButton onClick={() => setFolder('')}>Others</TextButton>} /></div> : <PiFolder start={useApp.getState().home ?? ''} use={(path) => void usePi(path)} />)
              : chosen ? <div className="card list">
                {!moving && <Row lead={<SiteBadge />} title={last(chosen)} note={links[chosen] ?? chosen} />}
                {!links[chosen] && <Row lead={<Badge icon="upload" tint="blue" />} title="Send a new version" note={`Takes the place of the files in ${last(chosen)}`} end={<Next />} onClick={() => newer(false)} />}
                <Row lead={<Badge icon="folder" tint="amber" />} title="Show the files" end={<Next />} onClick={() => { closeSite(); openApp('files', true, links[chosen] ?? chosen) }} />
              </div>
                : <button type="button" className="pick-files" onClick={() => newer(true)}><span><Icon name="upload" size={30} /></span><b>Choose your website</b><small>A folder with an index.html, or a single page</small></button>}
      {bad('files')}
      {!busy && chosen === null && <p className="hint">{onPi
        ? !folder ? 'The files stay in the folder you choose.' : copy ? `Flue may not read this folder, so it gets a copy in ${spot(last(folder).replace(/[^a-zA-Z0-9]/g, '-'))}, without hidden files.` : 'The files stay there. What you change in that folder shows at once.'
        : `Your files go to the device, into ${pages ? spot(pages.name) : `${WEBSITES}/ and a folder with their name`}.`}</p>}
      {pages && chosen && websiteName(chosen) && <p className="hint">They take the place of the files in {last(chosen)}.</p>}
      {!busy && !pages && !moving && site?.files && <TextButton onClick={otherFolder}>{chosen ? 'Use another folder' : 'Keep the folder it has'}</TextButton>}
      {(pages || at) && (name || !spare) && <div className="card list"><SwitchRow title="One page for all addresses" note="For sites made with React, Vue and the like" on={single} onChange={setSingle} /></div>}
      {key && <p className="problem">So far this address asked for a key. Everybody who opens it sees a website.</p>}
    </div>
  )
  const what = (
    <Group key="what" title={moving ? 'What should it open?' : spare ? 'Your website' : 'People see'} note={first ? 'Not needed now. You can connect it later.' : undefined}>
      {moving && (
        <div className="stack" role="radiogroup" aria-label="What should it open?">
          <div><p className="label">My apps</p><div className="card list">
            {leads.map((x) => <Choose key={x.id} lead={<AppBadge runner={x.s.runner} />} title={titleOf(x.s)} note={names(x).join(', ') || (x.ports.length > 1 ? `${x.ports.length} copies` : `Port ${x.port}`)} on={to === x.id} disabled={!!busy} onClick={() => pick(x.id)} />)}
            <Row lead={<Badge icon="plus" tint="teal" />} title="New app" note="Set it up in Services" end={<Next />} onClick={() => openNewApp(typed && name && name !== '*' ? name : undefined)} />
          </div></div>
          <div><p className="label">My websites</p><div className="card list">
            {websites.map((w) => <Choose key={w} lead={<SiteBadge />} title={last(w)} note={online(w).join(', ') || 'Offline'} on={to === `web:${w}`} disabled={!!busy} onClick={() => pick(`web:${w}`)} />)}
            <Choose lead={<Badge icon="plus" tint="teal" />} title="New website" note="From this phone or the device" on={to === FRESH} disabled={!!busy} onClick={() => pick(FRESH)} />
          </div></div>
        </div>
      )}
      {!moving && !web && <div className="card list"><Row lead={lead ? <AppBadge runner={lead.s.runner} /> : <Badge icon="program" tint="slate" />} title={lead ? titleOf(lead.s) : 'Something else'} note={lead ? (lead.ports.length > 1 ? `${lead.ports.length} copies` : `Port ${lead.port}`) : root?.to[0]} /></div>}
      {moving && web ? <div className="inset">{files}</div> : files}
      {!web && bad('files')}
      {!moving && site && !busy && <TextButton onClick={() => setMoving(true)}>Connect it to something else</TextButton>}
    </Group>
  )
  const full = name || !spare
  const naming = (
    <Group key="name" title={first ? 'Name' : 'Its address'} note={spare ? 'Not needed now. You can connect one later.' : undefined}>
      <Where real={real && name !== '*'} set={where} disabled={!!busy} />
      {name === '*' ? <div className="card list"><Row lead={<Badge icon="board" tint="teal" />} title={webHost()} note="The name of the device itself" end={<TextButton onClick={() => type(lead?.s.name ?? pages?.name ?? '')}>Change</TextButton>} /></div>
        : <div className={real || host.trim().includes('.') ? '' : 'with-ending'}><Field label={real ? 'Your domain' : 'Name'} kind="url" value={host} onChange={type} hint={real ? 'photos.example.com' : web ? 'my-site' : 'weather'} end={!real && !host.trim().includes('.') && <span className="ending">.local</span>} /></div>}
      {spare && (pages || folder) && !name && <TextButton onClick={() => type(offered)}>Use {fullHost(offered)}</TextButton>}
      {bad('name') || (idle ? <p className="hint">{nameOf(name)} is there already and opens nothing yet.</p>
        : holds ? <p className="strip caution"><Icon name="warning" size={22} /><span>{same ? `${nameOf(name)} opens this already. Choose another name.` : `${nameOf(name)} opens ${holds.name} now. Move it here, or type another name.`}</span></p>
          : home && free.is !== 'nothing' && free.is !== 'unknown' ? <Says free={free} name={name} wrong={null} /> : full && <p className="hint under">{hint}</p>)}
      {real && name !== '*' && <DomainCheck f={f} name={hostTrouble(name) ? '' : name} safe={!!safe} fit={!!fit} />}
      {!real && name !== '*' && mayBeAll && full && <TextButton onClick={() => type('*')}>Use the device's own name, {webHost()}</TextButton>}
      {f.https > 0 && name !== '*' && full && (!real || certificates.length > 0) && (
        <div className="card list">
          <SwitchRow lead={<Badge icon="lock" tint={safe ? 'green' : 'slate'} />} title="Encrypt it with https" note={home ? 'Also called TLS. Each device has to trust it once' : fit ? 'With a certificate of yours' : 'None of your certificates is for this domain'} on={!!safe} disabled={!home && !fit && !safe} onChange={(on) => setCertificate(on ? (home ? 'home' : fit!) : '')} />
        </div>
      )}
      {safe && certificates.length > 0 && <><p className="label inset">Certificate</p><Chips label="Certificate" value={safe} options={[...(home ? [{ value: 'home', name: 'Made by Flue' }] : []), ...certificates.map((c) => ({ value: c.name, name: c.hosts[0] ? `${c.name}, for ${c.hosts[0]}` : c.name }))]} onChange={setCertificate} /></>}
    </Group>
  )
  const target = web ? { lead: <SiteBadge />, title: chosen ? last(chosen) : (pages?.name ?? (last(at) || 'New website')), note: pages ? `${pages.files} ${pages.files === 1 ? 'file' : 'files'}` : at ? 'Website' : 'No files yet' }
    : lead ? { lead: <AppBadge runner={lead.s.runner} />, title: titleOf(lead.s), note: lead.ports.length > 1 ? `${lead.ports.length} copies` : `Port ${lead.port}` }
      : { lead: <span className="leads-sign none"><Icon name={root ? 'program' : 'link'} size={20} /></span>, title: root ? 'Something else' : 'Nothing yet', note: root?.to[0] ?? 'Connect it at any time' }
  const ready = !!(web ? pages || at : lead || root)
  return (
    <form className="contents" onSubmit={(e) => { e.preventDefault(); void save() }}>
      <Bar title={site ? 'Change address' : spare || web ? 'New website' : 'New address'}>{site && <IconButton icon="trash" label="Take it away" disabled={!!busy} onClick={() => askToDropSite(site, closeSite)} />}</Bar>
      <Scroll>
        <Linked loose={!ready || !name} ways={name ? [{ key: 'name', name: <><Scheme on={!!safe} />{url.replace(/^https?:\/\//, '')}</>, note: safe ? 'Encrypted' : 'Not encrypted', safe: !!safe, icon: safe ? 'lock' : 'network', pace: undefined }] : []} blank={{ text: spare ? 'No address yet' : 'Your address', note: spare ? 'Connect one at any time' : 'Type a name' }}><Target {...target} /></Linked>
        {first ? <>{naming}{what}</> : <>{what}{naming}</>}
        {!web && (lead || root) && (
          <section className="group">
            <div className="card list"><Row title="Limits, keys and speed" note={more ? undefined : 'Nothing of it is needed'} end={<span className={more ? 'unfold on' : 'unfold'}><Next /></span>} onClick={() => setMore(!more)} />
              {more && <><SwitchRow title="Ask for an API key" note="Only programs with a key get answers" on={key} onChange={setKey} /><SwitchRow title="Keep answers in memory" note="Only those the app marks as fit for it" on={cache} onChange={setCache} /></>}</div>
            {more && (
              <div className="stack inset">
                {(lead?.ports.length ?? 0) > 1 && <div><p className="label">Share visitors</p><Chips label="Share visitors" value={balance} options={(Object.keys(BALANCES) as Balance[]).map((b) => ({ value: b, name: BALANCES[b].name }))} onChange={setBalance} /><p className="hint">{BALANCES[balance].about}</p></div>}
                <Field label={`Requests a minute, for each visitor${key ? ' or key' : ''}`} kind="numeric" value={limit} hint="No limit" onChange={setLimit} />
                <Field label="Largest upload in MB" kind="numeric" value={size} hint="No limit" onChange={setSize} />
                <Field label="Page that says the app is fine" kind="url" value={health} hint="/health" onChange={setHealth} />
                {bad('more')}
              </div>
            )}
          </section>
        )}
      </Scroll>
      <footer className="thumb">{busy?.part != null ? <button type="button" className="soft wide" onClick={stopSending}>Stop</button> : <button className="strong wide" disabled={!!busy || looking}>{busy && <i className="spinner" />}{busy ? 'Saving…' : button}</button>}</footer>
    </form>
  )
}

/** Walks through the folders of the Pi until one has an index.html. */
function PiFolder({ start, use }: { start: string; use: (path: string) => void }) {
  const { wrong, setPath, folder } = useWalk(start)
  if (!folder) return wrong ? <p className="problem">{wrong}</p> : <Spinner text="Looking at the folders of the device…" />
  const { here, parts, folders, ready } = folder
  return (
    <div className="card list walk">
      <div className="walk-head"><b>{parts.at(-1) ?? 'The whole device'}</b><small>{here}</small></div>
      {wrong && <p className="problem inset">{wrong}</p>}
      {ready && parts.length > 0 && <button type="button" className="row ready" onClick={() => use(here)}><Badge icon="check" tint="green" /><span className="row-text"><b>Use this folder</b><small>It has an index.html</small></span></button>}
      {parts.length > 0 && <Row lead={<Badge icon="up" tint="slate" />} title="One folder up" onClick={() => setPath(`/${parts.slice(0, -1).join('/')}`)} />}
      {folders.map((e) => e.usable ? <Row key={e.name} lead={<Badge icon="folder" tint="amber" />} title={e.name} end={<Next />} onClick={() => setPath(`${here === '/' ? '' : here}/${e.name}`)} /> : <Row key={e.name} lead={<Badge icon="lock" tint="slate" />} title={e.name} note="You may not open it" />)}
      {!folders.length && !ready && <Row title="No folders in here" />}
    </div>
  )
}
