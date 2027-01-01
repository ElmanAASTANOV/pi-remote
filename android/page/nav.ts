/** Where you are: on the home screen or in an app. Each app keeps its own pages one over the other, and what lies on top closes first. */
import { createContext, useContext, useEffect, useRef } from 'react'
import { create } from 'zustand'
import type { Entry } from '../../src/backend'
import { newApp, useFlue } from '../../src/flue'
import { goToPage, useManager } from '../../src/manager'
import { useMonitor, type MonitorPage } from '../../src/monitor'
import type { Job } from '../../src/probe/read'
import { useServices } from '../../src/services'
import { useShop } from '../../src/shop'
import { useApp, type SettingsPage } from '../../src/store'
import { isBuiltIn } from '../../src/apps'
import type { AppId } from './apps'
import { openWindows } from './windows'

export type Page =
  | { is: 'monitor' }
  /** One part of the device in Monitor, and one process. */
  | { is: 'part'; part: 'cpu' | 'gpu' | 'memory' | 'storage' } | { is: 'process'; pid: number; start: number }
  | { is: 'service'; name: string }
  | { is: 'folder'; path: string; as: string | null }
  | { is: 'file'; folder: string; entry: Entry; as: string | null }
  /** Where a file or folder lies, and who may do what with it. */
  | { is: 'details'; folder: string; entry: Entry; as: string | null }
  | { is: 'trash' }
  | { is: 'network' } | { is: 'bluetooth' } | { is: 'vpn' } | { is: 'firewall' } | { is: 'ssh' } | { is: 'users' } | { is: 'time' } | { is: 'zones' } | { is: 'hardware' } | { is: 'https' } | { is: 'storage' }
  | { is: 'person'; name: string }
  | { is: 'disk'; name: string } | { is: 'set-up-disk' }
  /** The folders that others at home can open. With `folder`, that one is about to be shared. */
  | { is: 'shares'; folder?: string }
  /** The form for one of them. Without a name, a new one. */
  | { is: 'share'; name: string | null; folder: string }
  /** Without a time, all backups. With one, a folder in it. */
  | { is: 'backup'; at?: number; path?: string }
  /** The addresses Flue leads visitors by, the form for one of them, and keys for programs. */
  | { is: 'requests'; name: string }
  | { is: 'web' } | { is: 'site' } | { is: 'keys' }
  | { is: 'names' } | { is: 'units' } | { is: 'jobs' } | { is: 'cron'; /** Changes this one instead of adding one. */ line?: Job } | { is: 'look' } | { is: 'about' } | { is: 'wallpaper' } | { is: 'updates' } | { is: 'new-service' } | { is: 'store-app'; id: string }
  | { is: 'unit'; name: string }
  | { is: 'logs'; unit: string }
  | { is: 'job'; kind: 'job' | 'startup'; id: string | null }
  | { is: 'service-settings'; name: string }
  | { is: 'new-version'; name: string }
  | { is: 'editor'; path: string; as: string | null }

/** These are the first pages of apps of their own. */
const FIRST: Partial<Record<Page['is'], AppId>> = { monitor: 'monitor', trash: 'trash', backup: 'backup', web: 'web', jobs: 'schedule', names: 'names' }
/** Where all others belong when you come to them from outside of any app. */
const OWNER: Partial<Record<Page['is'], AppId>> = {
  service: 'services', 'new-service': 'services', 'service-settings': 'services', 'new-version': 'services', requests: 'services', 'store-app': 'store', part: 'monitor', process: 'monitor', units: 'services', unit: 'services', logs: 'services',
  disk: 'disks', 'set-up-disk': 'disks', shares: 'disks', share: 'disks',
  folder: 'files', file: 'files', details: 'files', editor: 'files', site: 'web', keys: 'web', https: 'web', job: 'schedule', cron: 'schedule',
}
const firstOf = (p: Page) => (p.is === 'backup' && p.at !== undefined ? undefined : p.is === 'logs' && !p.unit ? 'logs' : FIRST[p.is])

/** Where something is on the screen, for a page that grows out of it. */
export interface Spot { x: number; y: number; w: number; h: number }
/**
 * `in` and `out` go through the pages of one app, `open` and `home` lead from and to the home screen, `switch` goes from one
 * app to another, and `cut` shows at once what something else has moved already.
 */
export type Way = 'in' | 'out' | 'open' | 'home' | 'switch' | 'cut'

interface Nav {
  /** Null on the home screen. */
  app: AppId | null
  stacks: Partial<Record<AppId, Page[]>>
  /** Apps that are open, the last one first. They stay as you left them. */
  order: AppId[]
  /** The last step, for the movement. */
  step: { n: number; way: Way; from?: Spot | undefined }
  /** Which app led to this one, and how many pages it had before. Back returns there. */
  via: Partial<Record<AppId, { from: AppId; had: number }>>
  /** The page you just left for good. It stays until it is out of sight. */
  gone: { app: AppId; at: number; page: Page } | null
}
const START: Nav = { app: null, stacks: {}, order: [], step: { n: 0, way: 'cut' }, via: {}, gone: null }
export const useNav = create<Nav>(() => START)
const { getState: get, setState: set } = useNav

export const resetNav = () => set((s) => ({ ...START, step: { n: s.step.n + 1, way: 'cut' } }))
const stackOf = (app: AppId) => get().stacks[app] ?? []
const step = (way: Way, from?: Spot) => ({ n: get().step.n + 1, way, from })
const same = (a: Page, b: Page) => JSON.stringify(a) === JSON.stringify(b)

/** One app that leads to another gets you back. Whoever comes from the home screen goes back there. */
const cameFrom = (app: AppId, had: number): Nav['via'] => {
  const { app: from, via } = get()
  const { [app]: _, ...others } = via
  return from && from !== app ? { ...others, [app]: { from, had } } : others
}

/** Moves something at once, and does the rest a moment later. The page sets it, see launch.ts. */
let ahead: (way: Way, app: AppId | null, from: Spot | undefined, go: () => void) => void = (_way, _app, _from, go) => go()
export const startWith = (run: typeof ahead) => { ahead = run }

/** Shows an app as it was left. `from` is the place it grows out of, without one that is its sign on the home screen. */
export function openApp(app: AppId, from?: Spot, way?: Way) {
  if (get().app === app) return
  if (way === 'cut') return showApp(app, from, way)
  ahead(way ?? (get().app ? 'switch' : 'open'), app, from, () => showApp(app, from, way))
}
function showApp(app: AppId, from?: Spot, way?: Way) {
  const { app: now, order } = get()
  if (now === app) return
  set({ app, order: [app, ...order.filter((a) => a !== app)], gone: null, via: cameFrom(app, -1), step: step(way ?? (now ? 'switch' : 'open'), from) })
}

/** Shows a page: in the app you are in, or else in the one it belongs to. */
export function open(page: Page, to?: AppId, from?: Spot) {
  const { app: now, stacks } = get()
  const first = to ? undefined : firstOf(page)
  if (first) {
    const pages = stackOf(first)
    if (first !== now && pages.length) set({ stacks: { ...stacks, [first]: [] } })
    return openApp(first, from)
  }
  const app = to ?? now ?? OWNER[page.is] ?? 'settings'
  ahead(app === now ? 'in' : now ? 'switch' : 'open', app, from, () => showPage(app, page, from))
}
function showPage(app: AppId, page: Page, from?: Spot) {
  const { app: now, order, stacks } = get()
  const pages = stackOf(app)
  const at = app === now ? -1 : pages.findIndex((p) => same(p, page))
  set({
    app, gone: null, via: app === now ? get().via : cameFrom(app, at >= 0 ? at : pages.length), order: [app, ...order.filter((a) => a !== app)], step: step(app === now ? 'in' : now ? 'switch' : 'open', from),
    stacks: { ...stacks, [app]: at >= 0 ? pages.slice(0, at + 1) : [...pages, page] },
  })
}

export function goHome(way: Way = 'home') {
  const { app } = get()
  const go = () => { if (get().app) set({ app: null, gone: null, via: {}, step: step(way) }) }
  if (!app || way === 'cut') go()
  else ahead(way, app, undefined, go)
}

/** Ends an app, as a swipe in the view of all open ones does. */
export function endApp(app: AppId) {
  const { [app]: _, ...stacks } = get().stacks
  set((s) => ({ stacks, order: s.order.filter((a) => a !== app), ...(s.app === app && { app: null, step: step('cut') }) }))
}

/** Keeps this many pages of the app you are in. */
export function cutTo(count: number) {
  const { app, stacks } = get()
  if (!app) return
  const pages = stackOf(app)
  const { via } = get()
  const back = count === via[app]?.had && pages.length === count + 1 ? via[app].from : null
  if (count >= pages.length) return
  set({
    step: step('out'), gone: { app, at: pages.length - 1, page: pages.at(-1)! }, stacks: { ...stacks, [app]: pages.slice(0, Math.max(0, count)) },
    ...(back && { app: back, order: [back, ...get().order.filter((a) => a !== back)], via: without(via, app) }),
  })
}
const without = (via: Nav['via'], app: AppId) => { const { [app]: _, ...others } = via; return others }
export const forgetGone = () => { if (get().gone) set({ gone: null }) }

/** Takes the page you see away, whatever asks before the back gesture. */
export const leavePage = () => { const { app } = get(); if (app) cutTo(stackOf(app).length - 1) }

/** Takes all pages of one kind away, wherever they lie. */
export function drop(is: Page['is']) {
  const { app } = get()
  const top = app && stackOf(app).at(-1)
  if (top && top.is === is) leavePage()
  if (!Object.values(get().stacks).some((pages) => pages?.some((p) => p.is === is))) return
  set((s) => ({ stacks: Object.fromEntries(Object.entries(s.stacks).map(([a, pages]) => [a, (pages ?? []).filter((p) => p.is !== is)])) }))
}

export type MonitorTab = 'overview' | 'processes' | 'network'
export const useMonitorTab = create<{ tab: MonitorTab }>(() => ({ tab: 'overview' }))
/** A page of Monitor, from anywhere in the app. */
export function openMonitor(page: MonitorPage, from?: Spot) {
  if (page === 'cpu' || page === 'gpu' || page === 'memory' || page === 'storage') return open({ is: 'part', part: page }, get().app === 'monitor' ? undefined : 'monitor', from)
  useMonitorTab.setState({ tab: page })
  if (get().app === 'monitor') cutTo(0)
  else open({ is: 'monitor' }, undefined, from)
}

/** The form for a new app, as it was left if it is open already. */
function showForm() {
  const pages = stackOf('services')
  const at = pages.findIndex((p) => p.is === 'new-service')
  if (at < 0) return open({ is: 'new-service' }, 'services')
  if (get().app === 'services') return cutTo(at + 1)
  set((s) => ({ stacks: { ...s.stacks, services: pages.slice(0, at + 1) } }))
  openApp('services')
}
export function openNewApp(host?: string) {
  newApp(host)
  showForm()
}

// ---- the back gesture

/** Sheets, a marked list, an open search: whatever closes first. The last one is on top. */
const layers: { close: () => void }[] = []
const watchers = new Set<() => void>()
const changed = () => watchers.forEach((w) => w())

/** True inside of a page that is on its way out, which has nothing to say any more. */
export const Leaving = createContext(false)

/** While `on`, the back gesture calls `close` before it does anything else. */
export function useBack(on: boolean, close: () => void) {
  const now = useRef(close)
  now.current = close
  const leaving = useContext(Leaving)
  const counts = on && !leaving
  useEffect(() => {
    if (!counts) return
    const layer = { close: () => now.current() }
    layers.push(layer)
    changed()
    return () => {
      layers.splice(layers.indexOf(layer), 1)
      changed()
    }
  }, [counts])
}

/** False on the home screen, where Android takes the app away. */
export const canGoBack = () => layers.length > 0 || get().app !== null

export function back() {
  const top = layers.at(-1)
  const { app } = get()
  if (top) top.close()
  else if (app && stackOf(app).length) ahead('out', app, undefined, leavePage)
  else if (app && get().via[app]) {
    const { from } = get().via[app]!
    ahead('out', app, undefined, () => set((s) => ({ app: from, gone: null, via: without(s.via, app), order: [from, ...s.order.filter((a) => a !== from)], step: step('out') })))
  } else goHome()
}

/** Android asks us only while there is somewhere to go back to. */
export async function watchBackGesture() {
  if (import.meta.env.VITE_DEMO) {
    addEventListener('keydown', (e) => e.key === 'Escape' && canGoBack() && back())
    return
  }
  const { onBackButtonPress } = await import('@tauri-apps/api/app')
  let listening: ReturnType<typeof onBackButtonPress> | null = null
  const check = () => {
    if (canGoBack() && !listening) listening = onBackButtonPress(back)
    else if (!canGoBack() && listening) {
      void listening.then((l) => l.unregister())
      listening = null
    }
  }
  watchers.add(check)
  useNav.subscribe(check)
  check()
}

// The shared files know a sheet and pages of a window. Here each is a page of its own.
useFlue.subscribe((now, before) => {
  if (now.sheet === before.sheet) return
  drop('site')
  if (now.sheet) open({ is: 'site' })
})
useManager.subscribe(({ page }) => {
  if (page !== 'web' && page !== 'certs') return
  const is = page === 'web' ? 'web' : 'https'
  goToPage('apps')
  const { app } = get()
  if ((app && stackOf(app).at(-1)?.is) !== is) open({ is })
})

/** Gives a file to an app from the Store. Its page sets it, see AppPage.tsx. */
let handTo: (app: AppId, path: string) => void = () => {}
export const handWith = (run: typeof handTo) => { handTo = run }

const SETTINGS: Partial<Record<SettingsPage, Page>> = { network: { is: 'network' }, bluetooth: { is: 'bluetooth' }, vpn: { is: 'vpn' }, firewall: { is: 'firewall' }, ssh: { is: 'ssh' }, hardware: { is: 'hardware' }, storage: { is: 'storage' }, backup: { is: 'backup' }, users: { is: 'users' }, time: { is: 'time' }, look: { is: 'look' } }
openWindows((app, path, as) => {
  const { place } = useServices.getState()
  const { page } = useShop.getState()
  if (app === 'store' && page) {
    useShop.setState({ page: null })
    return open({ is: 'store-app', id: page }, 'store')
  }
  if (app === 'services') place.at === 'service' ? open({ is: place.show ? 'service-settings' : 'service', name: place.name }, 'services') : openApp('services')
  if (app === 'settings') open(SETTINGS[useApp.getState().settingsPage] ?? { is: 'look' }, 'settings')
  if (app === 'editor' && path) open({ is: 'editor', path, as })
  if (app === 'monitor') openMonitor(useMonitor.getState().page)
  if (app === 'terminal' || app === 'store' || app === 'disks' || !isBuiltIn(app)) {
    if (path && !isBuiltIn(app)) handTo(app, path)
    openApp(app)
  }
  if (app === 'files' && path) open({ is: 'folder', path, as }, 'files')
})
