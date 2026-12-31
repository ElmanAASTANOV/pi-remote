import { Activity, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { useCovered } from '../../src/living'
import { useApp } from '../../src/store'
import { useWallpaper } from '../../src/wallpaper'
import { AppPage, frameSaved, useFrames } from './AppPage'
import { ALL, isOurs, type AppId } from './apps'
import { AboutPage } from './About'
import { BackupFolder, BackupPage } from './Backup'
import { BluetoothPage } from './Bluetooth'
import { Devices } from './Devices'
import { EditorPage } from './Editor'
import { DetailsPage, FilePage } from './FileDetails'
import { FilesHome, Folder } from './Files'
import { FirewallPage } from './Firewall'
import { FindLayer } from './Find'
import { HardwarePage } from './Hardware'
import { Home } from './Home'
import { HttpsPage } from './Https'
import { CronForm, JobForm, JobsPage } from './Jobs'
import { KeysPage } from './Keys'
import { begin, follow, settle } from './launch'
import { clearLayers, resetLayers, useLayers } from './layers'
import { groundOf, useLook } from './theme'
import { LogsHome, LogsPage } from './Logs'
import { LookPage, WallpaperPage } from './Look'
import { MonitorHome, PartPage } from './Monitor'
import { onMoving, whileMoving } from './move'
import { forgetGone, Leaving, resetNav, startWith, useNav, type Page } from './nav'
import { NamesPage } from './Names'
import { NetworkPage } from './Network'
import { NewServicePage, NewVersion, ServiceSettings } from './NewService'
import { OpenApps } from './OpenApps'
import { ActionSheet, IsFirst } from './parts'
import { ProcessPage } from './Processes'
import { QuickLayer } from './Quick'
import { RequestsPage } from './Requests'
import { ServicePage, ServicesHome } from './Services'
import { SettingsHome } from './Settings'
import { Notes, Sheets } from './Sheets'
import { SitePage } from './Site'
import { PersonPage, SshPage, UsersPage } from './Ssh'
import { DiskPage, DisksHome, SetUpPage, SharePage, SharesPage } from './Disks'
import { StoragePage } from './Storage'
import { PickLayer } from './Pick'
import { StoreAppPage, StoreHome } from './Store'
import { TerminalPage } from './Terminal'
import { TimePage, ZonesPage } from './Time'
import { TrashPage } from './Trash'
import { UnitPage, UnitsPage } from './Units'
import { VpnPage } from './Vpn'
import { AllowSheet, UpdatesPage } from './Updates'
import { isDarkWall } from './Wall'
import { WebPage } from './Web'

function show(page: Page): ReactNode {
  switch (page.is) {
    case 'monitor': return <MonitorHome />
    case 'part': return <PartPage part={page.part} />
    case 'process': return <ProcessPage pid={page.pid} start={page.start} />
    case 'service': return <ServicePage name={page.name} />
    case 'folder': return <Folder path={page.path} as={page.as} />
    case 'file': return <FilePage {...page} />
    case 'details': return <DetailsPage {...page} />
    case 'about': return <AboutPage />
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
    case 'set-up-disk': return <SetUpPage />
    case 'shares': return <SharesPage folder={page.folder} />
    case 'share': return <SharePage name={page.name} folder={page.folder} />
    case 'backup': return page.at === undefined ? <BackupPage /> : <BackupFolder at={page.at} path={page.path ?? '/'} />
    case 'names': return <NamesPage />
    case 'units': return <UnitsPage />
    case 'unit': return <UnitPage id={page.name} />
    case 'logs': return <LogsPage unit={page.unit} />
    case 'jobs': return <JobsPage />
    case 'job': return <JobForm kind={page.kind} id={page.id} />
    case 'cron': return <CronForm line={page.line} />
    case 'look': return <LookPage />
    case 'wallpaper': return <WallpaperPage />
    case 'updates': return <UpdatesPage />
    case 'store-app': return <StoreAppPage id={page.id} />
    case 'new-service': return <NewServicePage />
    case 'service-settings': return <ServiceSettings name={page.name} />
    case 'new-version': return <NewVersion name={page.name} />
    case 'editor': return <EditorPage path={page.path} as={page.as} />
  }
}
const FIRST: Record<string, () => ReactNode> = {
  files: FilesHome, monitor: MonitorHome, services: ServicesHome, settings: SettingsHome, web: WebPage, schedule: JobsPage, backup: BackupPage, trash: TrashPage, store: StoreHome, disks: DisksHome, names: NamesPage, logs: LogsHome,
}
const keyOf = (p: Page) => (p.is === 'file' ? `${p.folder}/${p.entry.name}` : Object.values(p).join(':'))
const keyAt = (app: AppId, at: number, page?: Page) => (page ? `${app}/${at}${page.is}${keyOf(page)}` : `${app}/`)
/** The key of the page that an app shows, as its section in the document has it. */
export const topKey = (app: AppId) => { const pages = useNav.getState().stacks[app] ?? []; return keyAt(app, pages.length - 1, pages.at(-1)) }
export const sectionOf = (key: string) => [...document.querySelectorAll<HTMLElement>('.stage > .page')].find((e) => e.dataset.key === key)

startWith(begin)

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

/** Pages below the one you see stay as you left them, but ask the device for nothing. */
function Inside() {
  const { app, stacks, order, step, gone } = useNav()
  const frames = useFrames((s) => s.all)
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
  const ran = useRef(step.n)
  useLayoutEffect(() => {
    if (ran.current === step.n) return
    ran.current = step.n
    if (step.way !== 'cut') clearLayers()
    const page = sectionOf(now)
    if (step.way === 'cut') return settle()
    void whileMoving(follow(step.way, app, old?.app ?? null, page, old ? sectionOf(old.key) : undefined)).then(() => {
      if (ran.current !== step.n) return
      // The page has to be out of sight before it lets go of where it went.
      flushSync(() => { setOld(null); forgetGone() })
      settle()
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
  const place = (key: string) => (key === now ? (back ? 2 : 5) : key === old?.key ? (back ? 6 : 2) : undefined)
  const seen = (key: string) => key === now || key === old?.key
  return (
    <div className="inside">
      <Home active={app === null} />
      <main className="stage" data-way={step.way}>
        {frames.map(({ id, as, leaves }) => {
          const key = leaves ? '' : keyAt(id, -1)
          return <section key={`${id}/${as ?? ''}`} data-key={key} className="page" style={{ zIndex: place(key) }} hidden={!seen(key)} inert={key !== now}><AppPage id={id} as={as} active={key === now} leaves={leaves} onSaved={() => frameSaved(id, as)} /></section>
        })}
        {[...ALL, ...order.filter((id) => !isOurs(id))].map((id) => {
          if (!order.includes(id)) return null
          const key = keyAt(id, -1)
          if (id === 'terminal') return <section key={key} data-key={key} className="page" style={{ zIndex: place(key) }} hidden={!seen(key)}><TerminalPage active={app === id} /></section>
          const First = FIRST[id]
          const pages = [
            ...(First ? [{ key, node: <IsFirst value={true}><First /></IsFirst>, left: false }] : []),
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
      <div className="launch" aria-hidden="true" />
      <span className="launch-sign" aria-hidden="true" />
      <FindLayer />
      <QuickLayer />
      <OpenApps />
      <PickLayer />
    </div>
  )
}
