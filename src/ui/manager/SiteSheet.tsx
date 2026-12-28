import { useEffect, useRef, useState, type ReactNode } from 'react'
import { backend, toSshError } from '../../backend'
import { takers } from '../../drag'
import { adopt, loadExtras, lookOnPi, newApp, askToDropSite, chooseWebsite, closeSite, folderTrouble, changeFlue, leadsOf, leftBehind, nameOf, publish, saveFlue, useFlue, type AppLead, type SiteAsk } from '../../flue'
import { bytes } from '../../format'
import { BALANCES, balanceOf, fullHost, hostTrouble, isHomeName, leadTo, opensNothing, setSite, shortHost, urlOf, websiteName, WEBSITES, type Balance, type FlueRoute, type FlueSettings, type FlueSite, type Pages } from '../../probe/flue'
import { titleOf, type Service } from '../../probe/services'
import { stopSending, webHost } from '../../services'
import { ask, openApp, tell, useApp } from '../../store'
import { COMPUTER } from '../../system'
import { Icon } from '../icons'
import { Sending } from '../ServiceForm'
import { RunnerTile } from '../ServiceParts'
import { OverAll, Switch } from '../settings/parts'
import { Choice } from '../Monitor'
import { PiFolder } from './PiFolder'
import { Line, NameSign, SiteTile } from './WebParts'

/** Whether an address leads to this folder, or to the app with these ports. */
const opensThis = (site: FlueSite, { folder, ports }: { folder?: string; ports?: number[] }) =>
  site.files ? site.files === folder : !!ports?.some((p) => site.route?.find((r) => r.path === '/')?.to.some((t) => t.endsWith(`:${p}`)))
const plain = { autoComplete: 'off', autoCapitalize: 'off', autoCorrect: 'off', spellCheck: false } as const
const number = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text) : undefined)
/** What is chosen: an app, "web:" and the folder of a website, or this. */
const FRESH = '/new'
const last = (path: string) => path.slice(path.lastIndexOf('/') + 1)
type Wrong = { at: 'files' | 'name' | 'more'; text: string }

/** Two questions: what people see, and under which name. The top shows the answer as it grows. */
export function SiteSheet({ f, asked, apps }: { f: FlueSettings; asked: SiteAsk; apps: Service[] }) {
  const [site] = useState(() => (asked.host === null ? null : (f.site?.find((s) => s.host === asked.host) ?? null)))
  const certificates = useFlue((s) => s.certificates).filter((c) => !c.home)
  const root: FlueRoute | undefined = site?.route?.find((r) => r.path === '/')
  const leads = leadsOf(apps)
  const had = leads.find((x) => root?.to.some((t) => x.ports.some((p) => t.endsWith(`:${p}`))))
  const start = asked.app ? leads.find((x) => x.s.name === asked.app) : undefined
  const [to, setTo] = useState(() => { const there = site?.files ?? asked.folder; return there ? `web:${there}` : asked.website ? FRESH : site ? (had?.id ?? '') : (start?.id ?? '') })
  /** A name to begin with, unless it opens the same thing already. */
  const offer = (h: string, opens: { folder?: string; ports?: number[] }) => {
    const there = f.site?.find((s) => s.host === fullHost(h))
    return there && opensThis(there, opens) ? '' : h
  }
  const [host, setHost] = useState(() => (site ? shortHost(site.host) : asked.folder ? offer(shortHost(last(asked.folder)), { folder: asked.folder }) : offer(start?.s.name ?? '', { ports: start?.ports })))
  const [typed, setTyped] = useState(!!site)
  const [certificate, setCertificate] = useState(site?.certificate ?? (site || !f.https ? '' : 'home'))
  const [pages, setPages] = useState<Pages | null>(null)
  const [looking, setLooking] = useState(false)
  const [onPi, setOnPi] = useState(false)
  /** A folder of the Pi that shall become a website. Flue may not read all of them, and then takes a copy. */
  const [folder, setFolder] = useState('')
  const [copy, setCopy] = useState(false)
  const [single, setSingle] = useState(!!(site ?? f.site?.find((s) => s.files && s.files === asked.folder))?.single_page)
  const [cache, setCache] = useState(!!root?.cache)
  const [key, setKey] = useState(!!root?.api_key)
  const [limit, setLimit] = useState(root?.requests_per_minute ? String(root.requests_per_minute) : '')
  const [size, setSize] = useState(root?.max_body_mb ? String(root.max_body_mb) : '')
  const [health, setHealth] = useState(root?.health ?? '')
  const [balance, setBalance] = useState<Balance>(root?.balance ?? (start ? balanceOf(f, start.ports) : 'turns'))
  const [more, setMore] = useState(!!(root?.cache || root?.api_key || root?.requests_per_minute || root?.max_body_mb || root?.health))
  // An address that works moves to something else only on purpose.
  const [moving, setMoving] = useState(site ? opensNothing(site) : !asked.app && !asked.folder && !asked.website)
  /** A new address needs nothing to open yet, and a new website no address. The page connects them later. */
  const first = !site && moving
  const spare = !site && !!asked.website && !asked.folder
  const [wrong, setWrong] = useState<Wrong | null>(null)
  const [busy, setBusy] = useState<{ part: number | null } | null>(null)
  const field = useRef<HTMLInputElement>(null)

  /** Files for a new website, or a new version of the one that is chosen. */
  async function take(paths: string[], newer = !moving && !!site?.files) {
    if (!paths.length || busy) return
    if (!newer) setTo(FRESH)
    setOnPi(false)
    setWrong(null)
    setLooking(true)
    try {
      const seen = await backend.lookAtSite!(paths)
      const found = paths === asked.paths && asked.name ? { ...seen, name: asked.name } : seen
      setPages(found)
      setSingle(found.single)
      if (!typed && !newer && !spare) setHost(found.name)
    } catch (e) {
      setPages(null)
      setWrong({ at: 'files', text: toSshError(e).message })
    }
    setLooking(false)
  }
  const taking = useRef(take)
  taking.current = take
  useEffect(() => {
    takers.set('website', (paths) => void taking.current(paths))
    void taking.current(asked.paths ?? [])
    return () => void takers.delete('website')
  }, [asked])
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && !busy && closeSite()
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [busy])

  const lead = leads.find((x) => x.id === to)
  const chosen = to.startsWith('web:') ? to.slice(4) : null
  const web = chosen !== null || to === FRESH
  const at = chosen ?? (onPi ? folder : '')
  const listed = useFlue((s) => s.websites)
  const links = useFlue((s) => s.links)
  const websites = [...new Set([...(f.site ?? []).flatMap((s) => s.files ?? []), ...listed, ...(chosen ? [chosen] : [])])].sort()
  const name = fullHost(host)
  // Without a name yet, it is one at home, as the ending behind the field says.
  const home = !name || isHomeName(name)
  const safe = name === '*' || (certificate === 'home' && !home) ? '' : certificate
  const url = urlOf(f, { host: name || 'name.local', certificate: safe }, webHost())
  const whole = f.site?.find((s) => s.host === '*')
  // The device's own name is free, or this address has it already.
  const mayBeAll = f.http > 0 && (!whole || whole.host === site?.host)

  /** A new address may take a name over from what has it now. */
  const holder = site || !name ? undefined : f.site?.find((s) => s.host === name)
  const idle = !!holder && opensNothing(holder)
  const holds = holder && !idle && (leftBehind(f, holder, apps) ?? { name: 'something else', text: `What ${nameOf(name)} opens now loses this address.` })
  const same = !!holder && opensThis(holder, web ? { folder: at || undefined } : { ports: lead?.ports })

  /** A folder of the Pi. One that is a website already is just chosen. */
  async function usePi(path: string) {
    setWrong(null)
    const known = websites.find((w) => w === path || links[w] === path)
    if (known && moving) return pick(known === chosen ? to : `web:${known}`)
    setLooking(true)
    try {
      const is = await lookOnPi(path)
      if (is !== 'fine' && is !== 'closed') return setWrong({ at: 'files', text: `Flue finds no index.html in ${path}.` })
      setFolder(path)
      setCopy(is === 'closed')
    } catch (e) {
      setWrong({ at: 'files', text: toSshError(e).message })
    } finally {
      setLooking(false)
    }
  }
  /** Brings the website to its place on the Pi. Null if somebody stopped it. */
  async function bring(): Promise<string | null> {
    if (!pages) return adopt(folder, copy)
    const old = chosen ? websiteName(chosen) : null
    return publish(pages, old ?? websiteName(`${WEBSITES}/${pages.name}`) ?? 'website', !old, (part) => setBusy({ part }))
  }

  function pick(id: string) {
    setWrong(null)
    // Once more on the same takes the choice back, where none is needed.
    if (id === to && moving && (!site || opensNothing(site))) id = ''
    setTo(id)
    setOnPi(false)
    const app = leads.find((x) => x.id === id)
    const there = id.startsWith('web:') ? id.slice(4) : null
    // Files that were chosen belong to one website only.
    const files = id === to ? pages : chosen !== null || there !== null ? null : pages
    setPages(files)
    if (there !== null) setSingle(!!f.site?.find((s) => s.files === there)?.single_page)
    if (app) setBalance(balanceOf(f, app.ports))
    if (!typed) setHost(there !== null ? offer(shortHost(last(there)), { folder: there }) : id === FRESH ? (files?.name ?? '') : offer(app?.s.name ?? '', { ports: app?.ports }))
  }
  function type(text: string) {
    setTyped(true)
    setWrong(null)
    setHost(text)
  }
  /** The settings as they would be with this folder. */
  function build(folder: string): FlueSite {
    const { certificate: _, ...rest } = site ?? { host: '' }
    const others = holder?.route?.filter((r) => r.path !== '/')
    const base: FlueSite = { ...rest, ...(others?.length && { route: others }), host: name, ...(safe && { certificate: safe }) }
    if (web) return leadTo(base, { folder, single })
    if (!lead && !root) return base
    const next = lead ? leadTo(base, { app: lead.s.name, ports: lead.ports, balance }) : base
    const { cache: _c, api_key: _k, requests_per_minute: _r, max_body_mb: _m, health: _h, ...route } = next.route!.find((r) => r.path === '/')!
    const mine: FlueRoute = {
      ...route, ...(health.trim() && { health: health.trim() }), ...(cache && { cache }), ...(key && { api_key: true }),
      ...(number(limit) && { requests_per_minute: number(limit)! }), ...(number(size) && { max_body_mb: number(size)! }),
    }
    return { ...next, route: [mine, ...next.route!.filter((r) => r.path !== '/')] }
  }
  /** What loses this address, if it moves. */
  const leaves = () => {
    if (!holder || !holds) return site && !opensNothing(site) && (site.files ? at !== site.files : to !== had?.id) ? leftBehind(f, site, apps) : null
    const open = holder.route?.some((r) => r.path === '/' && r.api_key) && (web || !key)
    return { ...holds, text: `${holds.text}${open ? ' So far this address asked for a key. Now everybody who opens it gets in.' : ''}` }
  }
  async function save(sure = false) {
    if (busy || looking) return
    const no = (at: Wrong['at'], text: string | null) => { if (text) setWrong({ at, text }); return !!text }
    const opens = web || !!lead || !!root
    if (web && !pages && !at) return void no('files', onPi ? 'Choose the folder with your website on the Pi first.' : 'Choose the folder with your website first.')
    if (spare && !name) {
      setWrong(null)
      setBusy({ part: null })
      try {
        const made = await bring()
        if (made === null) return
        void loadExtras()
        tell({ text: `The website ${last(made)} is on the Pi. Connect an address to it, so people can open it.` })
        closeSite()
      } catch (e) {
        no('files', toSshError(e).message)
      } finally {
        setBusy(null)
      }
      return
    }
    if (no('name', hostTrouble(name))) return
    if (holder && !opens) return void no('name', `${nameOf(name)} is there already. Choose another name.`)
    if (!web && [limit, size].some((t) => t.trim() && !number(t))) { setMore(true); return void no('more', 'The limits are whole numbers.') }
    if (!web && health.trim() && !health.startsWith('/')) { setMore(true); return void no('more', 'The page that says the app is fine starts with /, such as /health.') }
    // Before anything is sent, the name has to be free.
    if (same) return void no('name', `${nameOf(name)} opens this already. Choose another name.`)
    const before = site ?? holder ?? null
    const free = setSite(f, before?.host ?? null, build('/'))
    if (typeof free === 'string') return void no('name', free)
    const left = leaves()
    if (left && !sure) {
      return ask({
        title: `Let ${nameOf(before!.host)} open ${web ? (chosen ? last(chosen) : (pages?.name ?? last(at))) : titleOf(lead!.s)} instead of ${left.name}?`, text: left.text,
        answers: [{ label: 'Cancel' }, { label: 'Move it', run: () => void save(true) }],
      })
    }
    let goal = at
    setWrong(null)
    setBusy({ part: null })
    try {
      if (web && (pages || chosen === null)) {
        const made = await bring()
        if (made === null) return
        goal = made
        // If the settings fail now, the files need not go again.
        setTo(`web:${made}`)
        setPages(null)
        setOnPi(false)
        setBusy({ part: null })
      } else if (web && goal !== site?.files && no('files', await folderTrouble(goal))) return
      if (no('name', await saveFlue((x) => setSite(x, before?.host ?? null, build(goal))))) return
    } catch (e) {
      return void no('files', toSshError(e).message)
    } finally {
      setBusy(null)
    }
    const back = left && before ? { action: { label: 'Undo', run: () => void changeFlue((x) => setSite(x, name, before)) } } : {}
    tell({ ...back, text: !opens ? (site ? `${url} is changed.` : `${url} is ready. Pull its arrow to a website or app.`) : web && pages && chosen && site?.files === chosen ? `The new version of ${url} is online.` : `${url} ${web ? 'shows your website' : `opens ${lead ? titleOf(lead.s) : 'the app'}`} now.` })
    closeSite()
  }

  const bad = (at: Wrong['at']) => wrong?.at === at && <p className="fl-says bad" role="alert">{wrong.text}</p>
  const hint = name === '*' ? 'For everybody who types the name or the number of the Pi, and for all names without an address of their own.'
    : home ? 'Works on every phone and computer at home, without any setup there.' : 'Works if you own this name and it leads to your Pi.'
  const online = (folder: string) => (f.site ?? []).filter((s) => s.files === folder).map((s) => nameOf(s.host))
  const names = ({ ports }: AppLead) => (f.site ?? []).filter((s) => !s.files && opensThis(s, { ports })).map((s) => nameOf(s.host))
  const choice = (id: string, tile: ReactNode, title: string, note: string, look = '') => (
    <button key={id} type="button" className={look} role="radio" aria-checked={to === id} disabled={!!busy} title={note} onClick={() => pick(id)}>{tile}<span><b>{title}</b><small>{note}</small></span></button>
  )
  const offered = pages ? shortHost(pages.name) : last(folder).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  const free = (name: string) => { let path = `${WEBSITES}/${name}`; for (let n = 2; websites.includes(path); n++) path = `${WEBSITES}/${name}-${n}`; return path }
  const where = onPi
    ? !folder ? 'The files stay in the folder you choose.'
      : copy ? <>Flue may not read this folder, so it gets a copy in <b>{free(last(folder).replace(/[^a-zA-Z0-9]/g, '-'))}</b>, without hidden files. Later changes in the first folder do not show.</>
        : 'The files stay there. What you change in that folder shows at once.'
    : <>Your files go to the Pi, into <b>{pages ? free(pages.name) : `${WEBSITES}/`}</b>{!pages && ' and a folder with their name'}.</>
  const what = (
    <>
          <h3>{moving ? 'What should it open?' : spare ? 'Your website' : 'People see'}{first && <small>Not needed now. You can connect it later</small>}</h3>
          {moving ? (
            <div className="fl-groups" role="radiogroup" aria-label="What should it open?">
              <h4>My apps</h4>
              <div className="fl-pick">
                {leads.map((x) => choice(x.id, <RunnerTile runner={x.s.runner} size={30} />, titleOf(x.s), names(x).join(', ') || (x.ports.length > 1 ? `${x.ports.length} copies` : `port ${x.port}`)))}
                <button type="button" className="new" disabled={!!busy} onClick={() => newApp(typed && name && name !== '*' ? name : undefined)}><i><Icon name="plus" size={16} /></i><span><b>New app</b><small>Set it up in My apps</small></span><Icon name="chevron" size={14} /></button>
              </div>
              <h4>My websites</h4>
              <div className="fl-pick">
                {websites.map((w) => choice(`web:${w}`, <SiteTile size={30} />, last(w), online(w).join(', ') || 'offline'))}
                {choice(FRESH, <i><Icon name="plus" size={16} /></i>, 'New website', `From this ${COMPUTER} or the Pi`, 'new')}
              </div>
            </div>
          ) : !web && (
            <div className="fl-chosen">{lead ? <RunnerTile runner={lead.s.runner} size={34} /> : <SiteTile size={34} />}<p><b>{lead ? titleOf(lead.s) : 'Something else'}</b><small>{lead ? (lead.ports.length > 1 ? `${lead.ports.length} copies` : `port ${lead.port}`) : root?.to[0]}</small></p></div>
          )}
          {web && (
            <div className="fl-files">
              {chosen === null && !busy && <Choice label="Where are the files?" value={onPi ? 'pi' : 'here'} options={[{ value: 'here', name: `Upload from this ${COMPUTER}` }, { value: 'pi', name: 'Folder on the Pi' }]} onChange={(v) => { setWrong(null); setPages(null); setFolder(''); setOnPi(v === 'pi') }} />}
              {busy?.part != null ? <div className="fl-chosen"><SiteTile size={34} /><div><Sending text="Sending your website" part={busy.part} /></div><button type="button" className="pill" onClick={stopSending}>Stop</button></div>
                : pages ? <div className="fl-chosen"><SiteTile size={34} /><p><b>{pages.name}{pages.inside && `/${pages.inside}`}</b><small>{pages.files} {pages.files === 1 ? 'file' : 'files'}, {bytes(pages.size)}{chosen && websiteName(chosen) && `. Takes the place of the files in ${last(chosen)}`}</small></p><button type="button" className="pill" onClick={() => chooseWebsite((paths) => void take(paths, chosen !== null))}>Choose another</button></div>
                  : onPi ? (folder ? <div className="fl-chosen"><SiteTile size={34} /><p><b>{last(folder)}</b><small>{folder}</small></p><button type="button" className="pill" onClick={() => setFolder('')}>Choose another</button></div> : <PiFolder start={useApp.getState().home ?? ''} use={(path) => void usePi(path)} />)
                    : chosen ? <div className="fl-chosen"><SiteTile size={34} /><p><b>{last(chosen)}</b><small>{links[chosen] ?? chosen}</small></p><button type="button" className="pill" onClick={() => { closeSite(); openApp('files', true, links[chosen] ?? chosen) }}>Show files</button>{!links[chosen] && <button type="button" className="pill" disabled={looking} onClick={() => chooseWebsite((paths) => void take(paths, true))}><Icon name="upload" size={13} /> New version</button>}</div>
                      : <button type="button" className="fl-drop" disabled={looking} onClick={() => chooseWebsite((paths) => void take(paths))}><Icon name="upload" size={22} /><b>{looking ? 'Looking through the files…' : 'Drop your website here'}</b><small>A folder with an index.html. Or <u>choose it</u>.</small></button>}
              {bad('files')}
              {!busy && chosen === null && <p className="fl-says fl-where" role="status">{where}</p>}
              {!busy && !pages && !moving && site?.files && <button type="button" className="fl-fold" onClick={() => { setWrong(null); setOnPi(false); setTo(chosen ? FRESH : `web:${site.files}`) }}>{chosen ? 'Use another folder' : 'Keep the folder it has'}</button>}
              {(pages || at) && (name || !spare) && <div className="sm-row"><span>One page for all addresses<small>For sites made with React, Vue and the like</small></span><Switch on={single} label="One page for all addresses" onChange={setSingle} /></div>}
              {key && <p className="fl-says bad">So far this address asked for a key. Everybody who opens it sees a website.</p>}
            </div>
          )}
          {!web && bad('files')}
          {!moving && site && <button type="button" className="fl-fold" onClick={() => setMoving(true)}>Move this address to something else…</button>}
    </>
  )
  const naming = (
    <>
          <h3>{first ? 'Name' : 'Its address'}{spare && <small>Not needed now. You can connect one later</small>}</h3>
          {name === '*' ? (
            <div className="fl-type"><Icon name="network" size={16} /><b>{webHost()}</b><button type="button" className="pill" onClick={() => { type(lead?.s.name ?? pages?.name ?? ''); setTimeout(() => field.current?.focus()) }}>Use a name instead</button></div>
          ) : (
            <label className={wrong?.at === 'name' ? 'fl-type bad' : 'fl-type'}><Icon name={safe ? 'lock' : 'network'} size={16} /><input ref={field} autoFocus={!web} aria-label="Name" value={host} placeholder={web ? 'my-site' : 'weather'} aria-invalid={wrong?.at === 'name'} onChange={(e) => type(e.target.value)} {...plain} />{!host.trim().includes('.') && <span>.local</span>}</label>
          )}
          {spare && (pages || folder) && !name && <button type="button" className="fl-fold" onClick={() => type(offered)}><Icon name="plus" size={13} /> Use {fullHost(offered)}</button>}
          {bad('name') || (idle ? <p className="fl-says held" role="status"><b>{nameOf(name)}</b> is there already and opens nothing yet.</p> : holds ? <p className="fl-says held" role="status">{same ? <><b>{nameOf(name)}</b> opens this already. Choose another name.</> : <><b>{nameOf(name)}</b> opens <b>{holds.name}</b> now. Move it here, or type another name.</>}</p> : (name || !spare) && <p className="fl-says">{hint}</p>)}
          {name !== '*' && mayBeAll && (name || !spare) && <button type="button" className="fl-fold" onClick={() => type('*')}>Use the Pi's own name, {webHost()}</button>}
          {f.https > 0 && name !== '*' && (name || !spare) && (
            <>
              <div className="sm-row"><span>Encrypt it with https<small>{home ? 'Flue makes the certificate. Each device has to trust it once' : certificates.length ? 'With a certificate of yours' : 'Add your certificate on the page Certificates first'}</small></span>
                <Switch on={!!safe} label="Encrypt it with https" disabled={!home && !certificates.length} onChange={(on) => setCertificate(on ? (home ? 'home' : certificates[0]!.name) : '')} /></div>
              {safe && certificates.length > 0 && <label className="sm-row"><span>Certificate</span><select className="sm-field" value={safe} onChange={(e) => setCertificate(e.target.value)}>{home && <option value="home">Made by Flue</option>}{certificates.map((c) => <option key={c.name} value={c.name}>{c.name}, for {c.hosts[0]}</option>)}</select></label>}
            </>
          )}
    </>
  )
  return (
    <OverAll>
      <form className="sheet fl-sheet" role="dialog" aria-modal="true" aria-label={site ? 'Change address' : 'New address'} data-take="website" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); void save() }}>
        <header className={safe ? 'safe' : ''}>
          <p className={name ? '' : 'none'}><NameSign safe={!!safe && !!name} /><span><b>{name ? url.replace(/^https?:\/\//, '') : spare ? 'No address yet' : 'Your address'}</b><small>{!name ? (spare ? 'connect one at any time' : 'type a name') : safe ? 'encrypted' : 'not encrypted'}</small></span></p>
          <Line much={(web ? pages || at : lead) && host.trim() ? 2 : 0} />
          <p className={web || lead || root ? '' : 'none'}>{web ? <SiteTile size={34} /> : lead ? <RunnerTile runner={lead.s.runner} size={34} /> : <SiteTile size={34} />}<span><b>{chosen ? last(chosen) : web ? (pages?.name ?? (last(at) || 'New website')) : lead ? titleOf(lead.s) : root ? 'Something else' : 'Nothing yet'}</b><small>{web ? (pages ? `${pages.files} ${pages.files === 1 ? 'file' : 'files'}` : at ? 'website' : 'no files yet') : lead ? (lead.ports.length > 1 ? `${lead.ports.length} copies` : `port ${lead.port}`) : (root?.to[0] ?? 'connect it at any time')}</small></span></p>
        </header>
        <div className="fl-body">
          {first ? <>{naming}{what}</> : <>{what}{naming}</>}
          {!web && (lead || root) && <button type="button" className="fl-fold" aria-expanded={more} onClick={() => setMore(!more)}><Icon name="chevron" size={13} /> Limits, keys and speed</button>}
          {!web && (lead || root) && more && (
            <div className="fl-extra">
              {(lead?.ports.length ?? 0) > 1 && <div className="sm-row"><span>Share visitors<small>{BALANCES[balance].about}</small></span><select className="sm-field" value={balance} onChange={(e) => setBalance(e.target.value as Balance)}>{Object.entries(BALANCES).map(([id, b]) => <option key={id} value={id}>{b.name}</option>)}</select></div>}
              <div className="sm-row"><span>Ask for an API key<small>Only programs with a key get answers</small></span><Switch on={key} label="Ask for an API key" onChange={setKey} /></div>
              <div className="sm-row"><span>Keep answers in memory<small>Only those the app marks as fit for it</small></span><Switch on={cache} label="Keep answers in memory" onChange={setCache} /></div>
              <label className="sm-row"><span>Requests a minute<small>For each visitor{key && ' or key'}</small></span><input className="sm-field" inputMode="numeric" value={limit} placeholder="no limit" onChange={(e) => { setWrong(null); setLimit(e.target.value) }} /></label>
              <label className="sm-row"><span>Largest upload<small>In MB</small></span><input className="sm-field" inputMode="numeric" value={size} placeholder="no limit" onChange={(e) => { setWrong(null); setSize(e.target.value) }} /></label>
              <label className="sm-row"><span>Page that says it is fine<small>Without one, Flue only looks if the app takes a call</small></span><input className="sm-field" value={health} placeholder="/health" onChange={(e) => { setWrong(null); setHealth(e.target.value) }} {...plain} /></label>
              {bad('more')}
            </div>
          )}
        </div>
        <footer>
          {site && <button type="button" className="fl-away" disabled={!!busy} onClick={() => askToDropSite(site, closeSite)}>Take it away</button>}
          <button type="button" className="pill" disabled={!!busy} onClick={closeSite}>Cancel</button>
          <button className="sm-go fl-go" disabled={!!busy || looking}>{busy ? (busy.part !== null ? 'Sending…' : 'Saving…') : holds && !same ? 'Move it here' : site && !pages ? 'Save' : spare && !name ? 'Add website' : web && pages ? 'Put it online' : web || lead ? 'Connect' : 'Create address'}</button>
        </footer>
      </form>
    </OverAll>
  )
}
