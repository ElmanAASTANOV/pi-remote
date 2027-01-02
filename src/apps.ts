/** Which apps there are: those that belong to Pi Remote, and those that this device has from the Store. */
import { create } from 'zustand'
import { say } from './language'

export type BuiltIn = 'files' | 'monitor' | 'settings' | 'services' | 'terminal' | 'editor' | 'store' | 'disks'
/** One of ours, or the id of an app from the Store. */
export type AppName = BuiltIn | (string & {})

const BUILT_IN: Record<BuiltIn, { title: string; size: [number, number] }> = {
  files: { title: say('apps.files'), size: [1040, 620] },
  monitor: { title: say('apps.systemMonitor'), size: [1120, 680] },
  disks: { title: say('apps.disks'), size: [940, 700] },
  store: { title: say('apps.store'), size: [980, 700] },
  editor: { title: say('apps.textEditor'), size: [720, 500] },
  settings: { title: say('apps.settings'), size: [880, 680] },
  services: { title: say('apps.serviceManager'), size: [1060, 700] },
  terminal: { title: say('apps.terminal'), size: [760, 470] },
}
export const isBuiltIn = (app: AppName): app is BuiltIn => Object.hasOwn(BUILT_IN, app)

/** What the Store says about an app, or its app.json on the device. */
export interface StoreApp {
  id: string
  name: string
  about: string
  version: string
  /** All but `system` have a window. A `tool` brings a program that runs for each question, a `service` one that Stoker runs. `system` is a program that Pi Remote itself knows, such as Stoker. */
  type: string
  'pi-remote': string
  needs: string[]
  may: string[]
  window?: { size: [number, number] }
  /** Endings of files that it opens, such as db. */
  opens?: string[]
  /** Only with `copies` it may run several times at once. */
  service?: { port: number; memory_limit_mb: number; copies?: boolean }
  /** An SVG. */
  icon: string
  /** Belongs to exactly the files of its window. */
  sum?: string
  changes?: string[]
  /** What it is for, such as services. An older list has none. Not known to a device. */
  category?: string
  /** How the Store shows it: its colour, such as #4d5bd1, what it is good for, and what it looks like. Not known to a device. */
  color?: string
  points?: string[]
  /** What stands above in other languages, by their id. An older list has none. */
  texts?: Record<string, { about: string; points: string[]; changes: string[] }>
  pictures?: Partial<Record<'light' | 'dark', { name: string; size: number; sha256: string }>>
  files?: Record<string, { name: string; size: number; sha256: string }>
}
/** What a device has from the Store. */
export interface There {
  /** The processor, as `uname -m` names it. */
  machine: string
  apps: StoreApp[]
  /** The version of each program of the system. */
  programs: Record<string, string>
}
/** An app on its way to the device. */
export interface Coming {
  app: StoreApp
  state: 'waiting' | 'running' | 'failed'
  /** From 0 to 1, for all of its way. */
  part: number
  says: string
  /** 0 is the download, 1 the way to the device, 2 setting it up there. None of them before it starts. `at` is how far that step is. */
  step?: 0 | 1 | 2 | undefined
  at?: number | undefined
}

export const NOTHING_THERE: There = { machine: '', apps: [], programs: {} }
/** `known` once this device told. Until then it may be what it had the last time. */
export const useThere = create<There & { known: boolean; coming: Record<string, Coming> }>(() => ({ ...NOTHING_THERE, known: false, coming: {} }))

export const hasProgram = (app: Pick<StoreApp, 'type'>) => app.type === 'tool' || app.type === 'service'
/** Where the Store puts an app. Stoker knows its program by this folder. */
const STORE_FOLDER = '/usr/local/lib/pi-remote/apps/'
/** Whether a service is from the Store and can't run several times at once. Only its author knows, and the version on the device counts. */
export const runsOnce = (dir: string, apps: StoreApp[]) => dir.startsWith(STORE_FOLDER) && !apps.find((a) => dir === STORE_FOLDER + a.id)?.service?.copies
export const hasWindow = (app: Pick<StoreApp, 'type'>) => app.type === 'window' || hasProgram(app)
export const opensFile = (app: Pick<StoreApp, 'opens'>, name: string) => !!app.opens?.some((end) => name.toLowerCase().endsWith(`.${end}`) && name.length > end.length + 1)
export const windowsOf = (there: Pick<There, 'apps'>) => there.apps.filter((a) => hasWindow(a) && a.sum)
export const appOf = (app: AppName) => useThere.getState().apps.find((a) => a.id === app)
const known = (app: AppName) => appOf(app) ?? useThere.getState().coming[app]?.app
export const titleOfApp = (app: AppName) => (isBuiltIn(app) ? BUILT_IN[app].title : (known(app)?.name ?? app))
export const sizeOfApp = (app: AppName): [number, number] => (isBuiltIn(app) ? BUILT_IN[app].size : (known(app)?.window?.size ?? [800, 600]))
const BLANK = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="15" fill="#8a959d"/></svg>'
export const pictureOf = (svg = BLANK) => `data:image/svg+xml,${encodeURIComponent(svg)}`

/** All that have a sign: ours, those of this device, and those on their way to it. */
export function useApps(): AppName[] {
  const there = useThere()
  const own = windowsOf(there).map((a) => a.id)
  const coming = Object.values(there.coming).filter((c) => hasWindow(c.app) && !own.includes(c.app.id)).map((c) => c.app.id)
  return [...(Object.keys(BUILT_IN) as BuiltIn[]), ...own, ...coming]
}
export const isThere = (app: AppName) => isBuiltIn(app) || !!appOf(app)

/** True if `a` is the later version. */
export function isNewer(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number))
  const at = x!.findIndex((n, i) => n !== (y![i] ?? 0))
  return at >= 0 && x![at]! > (y![at] ?? 0)
}
