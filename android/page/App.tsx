import { Activity, useEffect, type ReactNode } from 'react'
import { useApp } from '../../src/store'
import { Icon, type IconName } from '../../src/ui/icons'
import { Devices } from './Devices'
import { FilePage, FilesHome, Folder, TrashPage } from './Files'
import { Home } from './Home'
import { MonitorPageView } from './Monitor'
import { BackupFolder, BackupPage } from './Backup'
import { BluetoothPage } from './Bluetooth'
import { EditorPage } from './Editor'
import { FirewallPage } from './Firewall'
import { HardwarePage } from './Hardware'
import { HttpsPage } from './Https'
import { KeysPage } from './Keys'
import { CronForm, JobForm, JobsPage } from './Jobs'
import { LookPage } from './Look'
import { More } from './More'
import { NetworkPage } from './Network'
import { NewServicePage, NewVersion, ServiceSettings } from './NewService'
import { PersonPage, SshPage, UsersPage } from './Ssh'
import { DiskPage, StoragePage } from './Storage'
import { LogsPage, UnitPage, UnitsPage } from './Units'
import { TimePage, ZonesPage } from './Time'
import { resetNav, showTab, useNav, type Page, type Tab } from './nav'
import { ActionSheet, buzz } from './parts'
import { ground } from './phone'
import { ServicePage, ServicesHome } from './Services'
import { SitePage } from './Site'
import { Notes, Sheets } from './Sheets'
import { TerminalPage } from './Terminal'
import { RequestsPage } from './Requests'
import { VpnPage } from './Vpn'
import { WebPage } from './Web'

const TABS: [Tab, string, IconName | null][] = [['home', 'Home', 'home'], ['files', 'Files', 'folder'], ['services', 'Services', 'heart'], ['terminal', 'Terminal', null], ['more', 'More', 'icons']]
/** The shared icons have no sign for it, since a desktop shows its own picture in the Dock. */
const Prompt = () => <svg width="24" height="24" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="2.5" y="4" width="15" height="12" rx="2.4" /><path d="m6 8 2.4 2.200L6 12.400M10.500 12.500H13.500" /></svg>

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
    case 'new-service': return <NewServicePage />
    case 'service-settings': return <ServiceSettings name={page.name} />
    case 'new-version': return <NewVersion name={page.name} />
    case 'editor': return <EditorPage path={page.path} as={page.as} />
  }
}
const FIRST: Record<Exclude<Tab, 'terminal'>, () => ReactNode> = { home: Home, files: FilesHome, services: ServicesHome, more: More }
const keyOf = (p: Page) => (p.is === 'file' ? `${p.folder}/${p.entry.name}` : Object.values(p).join(':'))

export function App() {
  const ready = useApp((s) => s.info !== null)
  const device = useApp((s) => s.device?.id)
  useEffect(() => resetNav, [device])
  return (
    <>
      {ready ? <Inside /> : <Devices />}
      <Notes />
      <ActionSheet />
      <Sheets />
    </>
  )
}

/** Pages below the one you see stay as you left them, but ask the device for nothing. */
function Inside() {
  const { tab, stacks, seen, way } = useNav()
  useEffect(() => ground(tab === 'terminal'), [tab])
  useEffect(() => () => ground(false), [])
  return (
    <div className="inside">
      <main data-way={way}>
        {TABS.map(([id]) => {
          if (!seen.includes(id)) return null
          if (id === 'terminal') return <section key={id} className="page" hidden={tab !== id}><TerminalPage active={tab === id} /></section>
          const First = FIRST[id]
          const pages = [<First key="first" />, ...stacks[id].map((p, i) => <div className="contents" key={`${i}${p.is}${keyOf(p)}`}>{show(p)}</div>)]
          return pages.map((p, i) => (
            <Activity key={`${id}${p.key}`} mode={tab === id && i === pages.length - 1 ? 'visible' : 'hidden'}><section className="page">{p}</section></Activity>
          ))
        })}
      </main>
      <nav className="tabs" aria-label="Places">
        {TABS.map(([id, name, icon]) => <button key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => { buzz(6); showTab(id) }}><span>{icon ? <Icon name={icon} size={24} /> : <Prompt />}</span>{name}</button>)}
      </nav>
    </div>
  )
}
