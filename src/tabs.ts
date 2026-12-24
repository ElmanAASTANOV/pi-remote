/** The tabs of the Terminal windows. Each is a shell of its own. */
import { create } from 'zustand'
import { closeWindow, focusWindow, frontWindow, openApp, useApp } from './store'

export interface Tab {
  id: number
  /** The user the shell belongs to. Null for the one who signed in. */
  as: string | null
  /** What the shell calls itself, often the user, the device and the folder. */
  title: string
}
interface Tabs { all: Tab[]; shown: number }

export const useTabs = create<Record<number, Tabs>>(() => ({}))
const { getState: get, setState: set } = useTabs

let next = 1
const put = (win: number, tabs: Tabs) => set({ [win]: tabs })

export function addTab(win: number, as: string | null) {
  const tab = { id: next++, as, title: '' }
  put(win, { all: [...(get()[win]?.all ?? []), tab], shown: tab.id })
}

/** In the Terminal window in front, or in a new window if there is none. */
export function newTab() {
  const { windows, as } = useApp.getState()
  const front = frontWindow(windows)
  const win = front?.app === 'terminal' ? front : windows.findLast((w) => w.app === 'terminal')
  if (!win) return openApp('terminal', true)
  focusWindow(win.id)
  addTab(win.id, as)
}

/** Without a tab, closes the one you see. The last tab takes the window with it. */
export function closeTab(win: number, tab = get()[win]?.shown) {
  const tabs = get()[win]
  if (!tabs || tabs.all.length < 2) return closeWindow(win)
  const at = tabs.all.findIndex((t) => t.id === tab)
  const all = tabs.all.filter((t) => t.id !== tab)
  put(win, { all, shown: tabs.shown === tab ? all[Math.min(at, all.length - 1)]!.id : tabs.shown })
}

export const showTab = (win: number, tab: number) => put(win, { ...get()[win]!, shown: tab })
export const nameTab = (win: number, tab: number, title: string) => {
  const tabs = get()[win]
  if (tabs) put(win, { ...tabs, all: tabs.all.map((t) => (t.id === tab ? { ...t, title } : t)) })
}

/** The tab before or after the one you see, and around at the ends. */
export function stepTab(win: number, by: number) {
  const tabs = get()[win]
  if (!tabs) return
  const at = tabs.all.findIndex((t) => t.id === tabs.shown)
  showTab(win, tabs.all[(at + by + tabs.all.length) % tabs.all.length]!.id)
}

// The window is gone, so its shells are too.
useApp.subscribe(({ windows }, before) => {
  if (windows === before.windows) return
  const open = new Set(windows.map((w) => w.id))
  const left = Object.keys(get()).map(Number).filter((id) => !open.has(id))
  if (left.length) set((s) => Object.fromEntries(Object.entries(s).filter(([id]) => open.has(Number(id)))), true)
})
