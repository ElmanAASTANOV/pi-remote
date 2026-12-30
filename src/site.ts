/** What the settings of an address know and do, in the window of the desktop app and on the page of the phone alike. */
import { useEffect, useState } from 'react'
import { backend, toSshError } from './backend'
import { adopt, changeFlue, closeSite, folderTrouble, leadsOf, leftBehind, loadExtras, lookOnPi, nameOf, offerDoors, publish, saveFlue, useFlue, type AppLead, type SiteAsk } from './flue'
import { balanceOf, countsFor, fullHost, hostTrouble, isDomain, isHomeName, leadTo, opensNothing, setSite, shortHost, urlOf, websiteName, WEBSITES, type Balance, type FlueRoute, type FlueSettings, type FlueSite, type Pages } from './probe/flue'
import { titleOf, type Service } from './probe/services'
import { webHost } from './services'
import { ask, tell } from './store'

/** Whether an address leads to this folder, or to the app with these ports. */
const opensThis = (site: FlueSite, { folder, ports }: { folder?: string; ports?: number[] }) =>
  site.files ? site.files === folder : !!ports?.some((p) => site.route?.find((r) => r.path === '/')?.to.some((t) => t.endsWith(`:${p}`)))
const number = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text) : undefined)
/** What is chosen: an app, "web:" and the folder of a website, or this. */
export const FRESH = '/new'
export const last = (path: string) => path.slice(path.lastIndexOf('/') + 1)
export interface Wrong { at: 'files' | 'name' | 'more'; text: string }

/** `showNames` opens the page with the names at home, where there is one. */
export function useSite(f: FlueSettings, asked: SiteAsk, apps: Service[], showNames?: () => void) {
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
  /** The name is a domain on the internet, and not one that only works at home. */
  const [real, setReal] = useState(!!site && site.host !== '*' && !isHomeName(site.host))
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
  useEffect(() => { void take(asked.paths ?? []) }, [asked]) // eslint-disable-line react-hooks/exhaustive-deps -- only for what was asked

  const lead = leads.find((x) => x.id === to)
  const chosen = to.startsWith('web:') ? to.slice(4) : null
  const web = chosen !== null || to === FRESH
  const at = chosen ?? (onPi ? folder : '')
  const listed = useFlue((s) => s.websites)
  const links = useFlue((s) => s.links)
  const websites = [...new Set([...(f.site ?? []).flatMap((s) => s.files ?? []), ...listed, ...(chosen ? [chosen] : [])])].sort()
  const name = real ? host.trim().toLowerCase() : fullHost(host)
  const home = name !== '*' && !real
  /** A certificate of one's own for a domain. Flue makes only those for names at home. */
  const fit = certificates.find((c) => countsFor(c, name))?.name ?? ''
  const safe = name === '*' ? '' : certificate === 'home' && !home ? fit : certificate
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
    const is = isDomain(text)
    if (is !== null && text !== '*') setReal(is)
  }
  /** From a name at home to a domain and back. What somebody typed stays where it can. */
  function where(to: boolean) {
    if (to === real) return
    setWrong(null)
    setTyped(true)
    setReal(to)
    if (host === '*') setHost('')
    else if (!to) setHost(host.split('.')[0]!)
    else if (isHomeName(host)) setHost(shortHost(host))
    // One that was meant for home does not fit any more, and the other way round.
    if (certificate) setCertificate('home')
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
    if (web && !pages && !at) return void no('files', onPi ? 'Choose the folder with your website on the device first.' : 'Choose the folder with your website first.')
    if (spare && !name) {
      setWrong(null)
      setBusy({ part: null })
      try {
        const made = await bring()
        if (made === null) return
        void loadExtras()
        tell({ text: `The website ${last(made)} is on the device. Connect an address to it, so people can open it.` })
        closeSite()
      } catch (e) {
        no('files', toSshError(e).message)
      } finally {
        setBusy(null)
      }
      return
    }
    if (no('name', real && name && !name.includes('.') ? 'Type the whole domain, such as photos.example.com.' : hostTrouble(name))) return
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
      const was = useFlue.getState().settings
      if (no('name', await saveFlue((x) => setSite(x, before?.host ?? null, build(goal))))) return
      void offerDoors(was)
    } catch (e) {
      return void no('files', toSshError(e).message)
    } finally {
      setBusy(null)
    }
    const back = left && before ? { action: { label: 'Undo', run: () => void changeFlue((x) => setSite(x, name, before)) } } : showNames && !site && home ? { action: { label: 'Show in Local names', run: showNames } } : {}
    tell({ ...back, text: !opens ? (site ? `${url} is changed.` : `${url} is ready. Connect it to a website or app next.`) : web && pages && chosen && site?.files === chosen ? `The new version of ${url} is online.` : `${url} ${web ? 'shows your website' : `opens ${lead ? titleOf(lead.s) : 'the app'}`} now.` })
    closeSite()
  }

  const hint = name === '*' ? 'For everybody who types the name or the number of the device, and for all names without an address of their own.'
    : home ? 'Works on every phone and computer at home, without any setup there.' : 'Works from everywhere once this domain is yours and leads to your home.'
  const online = (folder: string) => (f.site ?? []).filter((s) => s.files === folder).map((s) => nameOf(s.host))
  const names = ({ ports }: AppLead) => (f.site ?? []).filter((s) => !s.files && opensThis(s, { ports })).map((s) => nameOf(s.host))
  const offered = pages ? shortHost(pages.name) : last(folder).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  const free = (name: string) => { let path = `${WEBSITES}/${name}`; for (let n = 2; websites.includes(path); n++) path = `${WEBSITES}/${name}-${n}`; return path }
  /** Files from this computer, or a folder that is on the Pi. */
  const fromPi = (on: boolean) => { setWrong(null); setPages(null); setFolder(''); setOnPi(on) }
  /** Back and forth between the folder a website has and another one. */
  const otherFolder = () => { setWrong(null); setOnPi(false); setTo(chosen ? FRESH : `web:${site!.files}`) }
  /** A field of the limits, which takes the complaint away while somebody types. */
  const typing = (set: (text: string) => void) => (text: string) => { setWrong(null); set(text) }
  const button = holds && !same ? 'Move it here' : site && !pages ? 'Save' : spare && !name ? 'Add website' : web && pages ? 'Put it online' : web || lead ? 'Connect' : 'Create address'
  return {
    site, root, leads, lead, to, pick, web, chosen, at, websites, links, online, names, first, spare, moving, setMoving,
    host, name, type, typed, home, real, where, fit, safe, url, mayBeAll, holds, idle, same, hint, offered, free,
    certificates, setCertificate, pages, take, looking, onPi, fromPi, folder, setFolder, usePi, copy, otherFolder, single, setSingle,
    more, setMore, balance, setBalance, key, setKey, cache, setCache, limit, setLimit: typing(setLimit), size, setSize: typing(setSize), health, setHealth: typing(setHealth),
    wrong, busy, save, button,
  }
}
