/** Where you are in the app: one of five places at the bottom, each with its own stack of pages, and what lies on top. */
import { useEffect, useRef } from 'react'
import { create } from 'zustand'
import type { Entry } from '../../src/backend'
import { newApp, useFlue } from '../../src/flue'
import { goToPage, useManager } from '../../src/manager'
import { useServices } from '../../src/services'
import { useApp, type SettingsPage } from '../../src/store'
import { openWindows } from './windows'

export type Tab = 'home' | 'files' | 'services' | 'terminal' | 'more'
export type Page =
  | { is: 'monitor' }
  | { is: 'service'; name: string }
  | { is: 'folder'; path: string; as: string | null }
  | { is: 'file'; folder: string; entry: Entry; as: string | null }
  | { is: 'trash' }
  | { is: 'network' } | { is: 'bluetooth' } | { is: 'vpn' } | { is: 'firewall' } | { is: 'ssh' } | { is: 'users' } | { is: 'time' } | { is: 'zones' } | { is: 'hardware' } | { is: 'https' } | { is: 'storage' }
  | { is: 'person'; name: string }
  | { is: 'disk'; name: string }
  /** Without a time, all backups. With one, a folder in it. */
  | { is: 'backup'; at?: number; path?: string }
  /** The addresses Flue leads visitors by, the form for one of them, and keys for programs. */
  | { is: 'requests'; name: string }
  | { is: 'web' } | { is: 'site' } | { is: 'keys' }
  | { is: 'units' } | { is: 'jobs' } | { is: 'cron' } | { is: 'look' } | { is: 'new-service' }
  | { is: 'unit'; name: string }
  | { is: 'logs'; unit: string }
  | { is: 'job'; kind: 'job' | 'startup'; id: string | null }
  | { is: 'service-settings'; name: string }
  | { is: 'new-version'; name: string }
  | { is: 'editor'; path: string; as: string | null }

interface Nav {
  tab: Tab
  stacks: Record<Tab, Page[]>
  /** Tabs that were open once. They stay as they were left. */
  seen: Tab[]
  /** Which way the last step went, for the movement. */
  way: 'in' | 'out' | 'side'
}
const START: Nav = { tab: 'home', stacks: { home: [], files: [], services: [], terminal: [], more: [] }, seen: ['home'], way: 'side' }
export const useNav = create<Nav>(() => START)
const { getState: get, setState: set } = useNav

export const resetNav = () => set(START)

export function open(page: Page, tab = get().tab) {
  set((s) => ({ tab, way: tab === s.tab ? 'in' : 'side', seen: s.seen.includes(tab) ? s.seen : [...s.seen, tab], stacks: { ...s.stacks, [tab]: [...s.stacks[tab], page] } }))
}

/** A second tap on the place you are in goes back to its first page, as in other apps. */
export function showTab(tab: Tab) {
  // Something is open or not saved, and knows itself how to end.
  if (tab === get().tab && layers.length) return back()
  set((s) => s.tab === tab
    ? { way: 'out', stacks: { ...s.stacks, [tab]: [] } }
    : { tab, way: 'side', seen: s.seen.includes(tab) ? s.seen : [...s.seen, tab] })
}

/** Keeps this many pages of the tab you are in. */
export const cutTo = (count: number) => set((s) => ({ way: 'out', stacks: { ...s.stacks, [s.tab]: s.stacks[s.tab].slice(0, count) } }))

/** Takes the page you see away, whatever asks before the back gesture. */
export const leavePage = () => cutTo(get().stacks[get().tab].length - 1)

/** Takes all pages of one kind away, wherever they lie. */
export function drop(is: Page['is']) {
  const { stacks } = get()
  if (!Object.values(stacks).some((pages) => pages.some((p) => p.is === is))) return
  set({ way: 'out', stacks: Object.fromEntries(Object.entries(stacks).map(([tab, pages]) => [tab, pages.filter((p) => p.is !== is)])) as Nav['stacks'] })
}

/** The form for a new app, as it was left if it is open already. */
function showForm() {
  const { stacks, tab, seen } = get()
  const at = stacks.services.findIndex((p) => p.is === 'new-service')
  if (at < 0) return open({ is: 'new-service' }, 'services')
  if (tab !== 'services' || at < stacks.services.length - 1) set({ tab: 'services', way: 'side', seen: [...new Set([...seen, 'services' as const])], stacks: { ...stacks, services: stacks.services.slice(0, at + 1) } })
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

/** While `on`, the back gesture calls `close` before it does anything else. */
export function useBack(on: boolean, close: () => void) {
  const now = useRef(close)
  now.current = close
  useEffect(() => {
    if (!on) return
    const layer = { close: () => now.current() }
    layers.push(layer)
    changed()
    return () => {
      layers.splice(layers.indexOf(layer), 1)
      changed()
    }
  }, [on])
}

/** False on the first page, where Android takes the app away. */
export const canGoBack = () => layers.length > 0 || get().stacks[get().tab].length > 0 || get().tab !== 'home'

export function back() {
  const top = layers.at(-1)
  const { tab, stacks } = get()
  if (top) top.close()
  else if (stacks[tab].length) cutTo(stacks[tab].length - 1)
  else if (tab !== 'home') showTab('home')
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
  if (get().stacks[get().tab].at(-1)?.is !== is) open({ is })
})

const SETTINGS: Partial<Record<SettingsPage, Page>> = { network: { is: 'network' }, bluetooth: { is: 'bluetooth' }, vpn: { is: 'vpn' }, firewall: { is: 'firewall' }, ssh: { is: 'ssh' }, hardware: { is: 'hardware' }, storage: { is: 'storage' }, backup: { is: 'backup' }, users: { is: 'users' }, time: { is: 'time' }, look: { is: 'look' } }
openWindows((app, path, as) => {
  const { place } = useServices.getState()
  if (app === 'services') place.at === 'service' ? open({ is: 'service', name: place.name }, 'services') : showTab('services')
  if (app === 'settings') open(SETTINGS[useApp.getState().settingsPage] ?? { is: 'monitor' }, 'more')
  if (app === 'editor' && path) open({ is: 'editor', path, as })
  if (app === 'monitor') open({ is: 'monitor' })
  if (app === 'terminal') showTab('terminal')
  if (app === 'files' && path) open({ is: 'folder', path, as }, 'files')
})
