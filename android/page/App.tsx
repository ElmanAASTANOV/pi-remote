import { Activity, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useCovered } from '../../src/living'
import { useApp } from '../../src/store'
import { useWallpaper } from '../../src/wallpaper'
import { ALL, type AppId } from './apps'
import { BackupFolder, BackupPage } from './Backup'
import { BluetoothPage } from './Bluetooth'
import { Devices } from './Devices'
import { EditorPage } from './Editor'
import { FilePage, FilesHome, Folder, TrashPage } from './Files'
import { FirewallPage } from './Firewall'
import { FindLayer } from './Find'
import { HardwarePage } from './Hardware'
import { Home, signOf } from './Home'
import { HttpsPage } from './Https'
import { CronForm, JobForm, JobsPage } from './Jobs'
import { KeysPage } from './Keys'
import { clearLayers, resetLayers, useLayers } from './layers'
import { groundOf, useLook } from './theme'
import { LookPage, WallpaperPage } from './Look'
import { MonitorPageView } from './Monitor'
import { move, onMoving, OUT, placeNow, whileMoving } from './move'
import { forgetGone, Leaving, resetNav, useNav, type Page, type Spot, type Way } from './nav'
import { NetworkPage } from './Network'
import { NewServicePage, NewVersion, ServiceSettings } from './NewService'
import { OpenApps } from './OpenApps'
import { ActionSheet, IsFirst } from './parts'
import { QuickLayer } from './Quick'
import { RequestsPage } from './Requests'
import { ServicePage, ServicesHome } from './Services'
import { SettingsHome } from './Settings'
import { Notes, Sheets } from './Sheets'
import { SitePage } from './Site'
import { PersonPage, SshPage, UsersPage } from './Ssh'
import { DiskPage, StoragePage } from './Storage'
import { TerminalPage } from './Terminal'
import { TimePage, ZonesPage } from './Time'
import { LogsPage, UnitPage, UnitsPage } from './Units'
import { VpnPage } from './Vpn'
import { AllowSheet, UpdatesPage } from './Updates'
import { isDarkWall } from './Wall'
import { WebPage } from './Web'

function show(page: Page): ReactNode {
  switch (page.is) {
    case 'monitor': return <MonitorPageView />
    case 'service': return <ServicePage name={page.name} />
    case 'folder': return <Folder path={page.path} as={page.as} />
    case 'file': return <FilePage {...page} />
    case 'trash': return <TrashPage />
    case 'network': return <NetworkPage />
    case 'bluetooth': return <BluetoothPage />
    case 'vpn': return <VpnPage />
    case 'firewall': return <FirewallPage />
    case 'ssh': return <SshPage />
    case 'users': return <UsersPage />
    case 'person': return <PersonPage name={page.name} />
    case 'time': return <TimePage />
    case 'zones': return <ZonesPage />
    case 'hardware': return <HardwarePage />
    case 'https': return <HttpsPage />
    case 'web': return <WebPage />
    case 'requests': return <RequestsPage key={page.name} name={page.name} />
    case 'site': return <SitePage />
    case 'keys': return <KeysPage />
    case 'storage': return <StoragePage />
    case 'disk': return <DiskPage name={page.name} />
    case 'backup': return page.at === undefined ? <BackupPage /> : <BackupFolder at={page.at} path={page.path ?? '/'} />
    case 'units': return <UnitsPage />
    case 'unit': return <UnitPage id={page.name} />
    case 'logs': return <LogsPage unit={page.unit} />
    case 'jobs': return <JobsPage />
    case 'job': return <JobForm kind={page.kind} id={page.id} />
    case 'cron': return <CronForm />
    case 'look': return <LookPage />
    case 'wallpaper': return <WallpaperPage />
    case 'updates': return <UpdatesPage />
    case 'new-service': return <NewServicePage />
    case 'service-settings': return <ServiceSettings name={page.name} />
    case 'new-version': return <NewVersion name={page.name} />
    case 'editor': return <EditorPage path={page.path} as={page.as} />
  }
}
const FIRST: Record<Exclude<AppId, 'terminal'>, () => ReactNode> = {
  files: FilesHome, monitor: MonitorPageView, services: ServicesHome, settings: SettingsHome, web: WebPage, schedule: JobsPage, backup: BackupPage, trash: TrashPage,
}
const keyOf = (p: Page) => (p.is === 'file' ? `${p.folder}/${p.entry.name}` : Object.values(p).join(':'))
const keyAt = (app: AppId, at: number, page?: Page) => (page ? `${app}/${at}${page.is}${keyOf(page)}` : `${app}/`)
/** The key of the page that an app shows, as its section in the document has it. */
export const topKey = (app: AppId) => { const pages = useNav.getState().stacks[app] ?? []; return keyAt(app, pages.length - 1, pages.at(-1)) }
export const sectionOf = (key: string) => [...document.querySelectorAll<HTMLElement>('.stage > .page')].find((e) => e.dataset.key === key)

export function App() {
  const ready = useApp((s) => s.info !== null)
  const device = useApp((s) => s.device?.id)
  useEffect(() => () => { resetNav(); resetLayers() }, [device])
  return (
    <>
      {ready ? <Inside /> : <Devices />}
      <Notes />
      <ActionSheet />
      <Sheets />
      <AllowSheet />
    </>
  )
}

/** The cut of a page that lies over the thing it grows out of, small and with the same round corners. */
function grown({ x, y, w, h }: Spot): Keyframe {
  const s = w / innerWidth
  return { transform: `translate(${x}px, ${y}px) scale(${s})`, clipPath: `inset(0px 0px ${Math.max(0, innerHeight - h / s)}px 0px round ${(Math.min(w, h) * 0.29) / s}px)` }
}
const WHOLE: Keyframe = { transform: 'none', clipPath: 'inset(0px 0px 0px 0px round 40px)' }
const middle = (): Spot => ({ x: innerWidth * 0.28, y: innerHeight * 0.58, w: innerWidth * 0.44, h: innerWidth * 0.44 })

/** Leads the page that comes and the one that goes to where the styles have them already. */
function run(way: Way, app: AppId | null, left: AppId | null, now: HTMLElement | undefined, old: HTMLElement | undefined, from?: Spot): Promise<unknown>[] {
  const face = document.querySelector('.home-face')
  const wall = document.querySelector('.home-wall')
  const away = (to: boolean, ms: number) => {
    const [a, b] = [{ transform: 'none', opacity: 1 }, { transform: 'scale(.9)', opacity: 0 }]
    const [c, d] = [{ transform: 'none' }, { transform: 'scale(1.1)' }]
    return [move(face, to ? [a, b] : [b, a], ms), move(wall, to ? [c, d] : [d, c], ms)]
  }
  if (way === 'open' || way === 'switch') {
    const sign = way === 'open' && !from && app ? signOf(app) : null
    const spot = from ?? (sign && box(sign)) ?? middle()
    return [
      move(now, [grown(spot), WHOLE], 520), move(now, [{ opacity: 0 }, { opacity: 1, offset: 0.22 }, { opacity: 1 }], 520, 'linear'),
      ...(sign ? [move(sign, [{ transform: 'none', opacity: 1 }, { transform: 'scale(1.7)', opacity: 0 }], 200, 'ease-out')] : []),
      ...(way === 'open' ? away(true, 520) : []),
    ]
  }
  if (way === 'home') {
    const sign = left && signOf(left)
    const spot = sign ? box(sign) : middle()
    return [
      move(old, [WHOLE, grown(spot)], 430), move(old, [{ opacity: 1 }, { opacity: 1, offset: 0.55 }, { opacity: 0, offset: 0.82 }, { opacity: 0 }], 430, 'linear'),
      ...(sign ? [move(sign, [{ transform: 'scale(1.1)', opacity: 0 }, { transform: 'scale(1.1)', opacity: 0, offset: 0.5 }, { transform: 'scale(.94)', opacity: 1, offset: 0.82 }, { transform: 'none', opacity: 1 }], 560, 'ease-out')] : []),
      ...away(false, 460),
    ]
  }
  if (way === 'in') return [move(now, [{ transform: 'translateX(100%)', borderRadius: '40px' }, { transform: 'none', borderRadius: '0' }], 460), move(old, [{ transform: old ? placeNow(old) : 'none' }, { transform: 'translateX(-28%)' }], 460)]
  if (way === 'out') return [move(now, [{ transform: 'translateX(-28%)' }, { transform: 'none' }], 400), move(old, [{ transform: old ? placeNow(old) : 'none', borderRadius: '40px' }, { transform: 'translateX(104%)', borderRadius: '40px' }], 400)]
  return []
}
const box = (e: Element): Spot => { const { x, y, width: w, height: h } = e.getBoundingClientRect(); return { x, y, w, h } }

/** What a page brings with it rises a little, one part after the other. */
function rise(page: HTMLElement | undefined, delay: number) {
  const parts = page?.querySelector('.scroll')?.children
  return [...(parts ?? [])].slice(0, 8).map((c, i) => move(c, [{ transform: `translateY(${20 + i * 8}px)`, opacity: 0.35 }, { transform: 'none', opacity: 1 }], 440 + i * 30, OUT, delay))
}

/** Pages below the one you see stay as you left them, but ask the device for nothing. */
function Inside() {
  const { app, stacks, order, step, gone } = useNav()
  const wall = useWallpaper((s) => s.id)
  const dark = useLook((s) => s.dark)
  const over = useLayers((s) => s.quick || s.find || s.recents)
  const now = app ? keyAt(app, (stacks[app]?.length ?? 0) - 1, stacks[app]?.at(-1)) : 'home'
  const [last, setLast] = useState({ n: step.n, key: now, app })
  const [old, setOld] = useState<{ key: string; app: AppId | null } | null>(null)
  // The page you left stays in sight until the movement is over.
  if (last.n !== step.n) {
    setLast({ n: step.n, key: now, app })
    setOld(last.key === now || step.way === 'cut' ? null : { key: last.key, app: last.app })
  }
  const met = useRef(new Set<string>())
  const ran = useRef(step.n)
  useLayoutEffect(() => {
    if (ran.current === step.n) return
    ran.current = step.n
    if (step.way !== 'cut') clearLayers()
    const page = sectionOf(now)
    const fresh = app !== null && !met.current.has(now)
    met.current.add(now)
    const all = run(step.way, app, old?.app ?? null, page, old ? sectionOf(old.key) : undefined, step.from)
    if (fresh && step.way !== 'cut') all.push(...rise(page, step.way === 'in' ? 60 : 90))
    void whileMoving(all).then(() => {
      if (ran.current !== step.n) return
      setOld(null)
      forgetGone()
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each step
  }, [step.n])
  // Behind an app, the home screen rests. While something moves, only that shall cost anything.
  useEffect(() => {
    useCovered.setState({ covered: app !== null || over })
    return onMoving((still) => useCovered.setState({ still }))
  }, [app, over])
  useEffect(() => groundOf(app === 'terminal' ? true : app || over ? null : isDarkWall(wall, dark)), [app, over, wall, dark])
  useEffect(() => () => groundOf(null), [])

  const back = step.way === 'out' || step.way === 'home'
  const place = (key: string) => (key === now ? (back ? 2 : 3) : key === old?.key ? (back ? 3 : 2) : undefined)
  const seen = (key: string) => key === now || key === old?.key
  return (
    <div className="inside">
      <Home active={app === null} shown={app === null || old?.key === 'home'} />
      <main className="stage" data-way={step.way}>
        {ALL.map((id) => {
          if (!order.includes(id)) return null
          const key = keyAt(id, -1)
          if (id === 'terminal') return <section key={key} data-key={key} className="page" style={{ zIndex: place(key) }} hidden={!seen(key)}><TerminalPage active={app === id} /></section>
          const First = FIRST[id]
          const pages = [
            { key, node: <IsFirst value={true}><First /></IsFirst>, left: false },
            ...(stacks[id] ?? []).map((p, i) => ({ key: keyAt(id, i, p), node: show(p), left: false })),
            ...(gone?.app === id ? [{ key: keyAt(id, gone.at, gone.page), node: show(gone.page), left: true }] : []),
          ]
          return pages.map((p) => (
            <Activity key={p.key} mode={seen(p.key) ? 'visible' : 'hidden'}>
              <section className="page" data-key={p.key} style={{ zIndex: place(p.key) }} inert={p.key !== now}><Leaving value={p.left}>{p.node}</Leaving></section>
            </Activity>
          ))
        })}
      </main>
      <FindLayer />
      <QuickLayer />
      <OpenApps />
    </div>
  )
}
