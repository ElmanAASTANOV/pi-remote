/** The apps on the home screen, each with its sign. What the desktop puts into one window can be several apps here. */
import type { ReactNode } from 'react'
import { say } from '../../src/language'
import { hasWindow, isThere, titleOfApp, useThere, windowsOf } from '../../src/apps'
import { StoreIcon } from '../../src/ui/icons'

const OURS = {
  files: say('apps.files'),
  monitor: say('monitor.monitor'),
  services: say('tasks.services'),
  terminal: say('apps.terminal'),
  disks: say('apps.disks'),
  store: say('apps.store'),
  settings: say('apps.settings'),
  web: say('services.web'),
  names: say('names.names'),
  schedule: say('find.schedule'),
  logs: say('pins.logs'),
  backup: say('backup.backup'),
  trash: say('desktop.trash'),
} as const
type Ours = keyof typeof OURS
/** One of ours, or the id of an app from the Store. */
export type AppId = Ours | (string & {})
export const ALL = Object.keys(OURS) as Ours[]
export const isOurs = (id: string): id is Ours => Object.hasOwn(OURS, id)
/** What looks like a group is none. */
export const isApp = (id: string): id is AppId => isOurs(id) || (/^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$/.test(id) && !/^g\d+$/.test(id))
export const nameOf = (id: AppId): string => (isOurs(id) ? OURS[id] : titleOfApp(id))
export const isReady = (id: AppId) => isOurs(id) || isThere(id)

/** Apps from the Store that have a sign here: those of the device, and those on their way to it. */
export function fromStore(there = useThere.getState()): string[] {
  const own = windowsOf(there).map((a) => a.id)
  return [...own, ...Object.values(there.coming).filter((c) => hasWindow(c.app) && !own.includes(c.app.id)).map((c) => c.app.id)]
}

/** What a new group is called, by the kind of what is in it. */
export const kindOf = (app: AppId) => (app === 'files' || app === 'disks' || app === 'backup' || app === 'trash' ? say('apps.files') : app === 'web' || app === 'names' ? say('bluetooth.network') : say('monitor.system'))

const SIGNS: Record<Ours, [top: string, low: string, drawing: ReactNode]> = {
  files: ['#e9a04a', '#c97a2a', <g strokeLinejoin="round"><path d="M13 22a4 4 0 0 1 4-4h9l5 5h16a4 4 0 0 1 4 4v3H13z" fill="#fbe3b8" /><rect x="13" y="26" width="38" height="22" rx="4" fill="#fff6e3" /></g>],
  monitor: ['#2c4552', '#182730', <g fill="none" strokeLinecap="round" strokeLinejoin="round"><path d="M12 23h40M12 33h40M12 43h40" stroke="#ffffff1f" strokeWidth="1.6" /><path d="M12 38h8l5-15 8 24 6-17 4 8h9" stroke="#5fd0d6" strokeWidth="4" /></g>],
  settings: ['#708893', '#4b606b', <g stroke="#fff" strokeWidth="4" strokeLinecap="round"><path d="M15 21h34M15 32h34M15 43h34" opacity=".55" /><g fill="#fff" stroke="none"><circle cx="40" cy="21" r="5.5" /><circle cx="23" cy="32" r="5.5" /><circle cx="35" cy="43" r="5.5" /></g></g>],
  services: ['#9a4032', '#66241c', <g strokeLinejoin="round"><path d="M34 11c2 8-5 11-9 17-4 5.5-5 9-5 12a12.5 12.5 0 0 0 25 0c0-5-2.5-8.5-4.5-12-1 3-2.5 4.5-4.5 5.5 1.5-8 1-16-2-22.5z" fill="#f2a65a" /><path d="M32.5 34c1 4-5 6-5 11a5.2 5.2 0 0 0 10.4 0c0-4-3.4-6-5.4-11z" fill="#fff1d6" /></g>],
  terminal: ['#22323e', '#0d161d', <g fill="none" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round"><path d="m17 22 10 9-10 9" stroke="#f2a65a" /><path d="M32 42h14" stroke="#e8eef2" /></g>],
  disks: ['#6f97e6', '#3d64b8', <g><rect x="13" y="14" width="38" height="17" rx="5" fill="#fff" fillOpacity=".95" /><rect x="13" y="34" width="38" height="17" rx="5" fill="#fff" fillOpacity=".62" /><path d="M20 22.500h16M20 42.500h9" stroke="#3d64b8" strokeWidth="4" strokeLinecap="round" /><circle cx="44" cy="22.5" r="2.7" fill="#2fae84" /><circle cx="44" cy="42.5" r="2.7" fill="#2fae84" /></g>],
  store: ['#45a58e', '#22705e', <g fill="none" stroke="#fff" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round"><path d="M16 25h32l-2.600 21a4 4 0 0 1-4 3.500H22.600a4 4 0 0 1-4-3.500z" fill="#fff" fillOpacity=".22" /><path d="M24 30v-7a8 8 0 0 1 16 0v7" /><path d="M32 33v9M28 38.500l4 4 4-4" stroke="#ffe08a" /></g>],
  names: ['#c65b93', '#8a2f60', <g><path d="M15 19v12a5 5 0 0 0 1.5 3.5l15 15a4.600 4.600 0 0 0 6.500 0l10.500-10.500a4.600 4.600 0 0 0 0-6.500l-15-15A5 5 0 0 0 30 16H18a3 3 0 0 0-3 3z" fill="#fff" fillOpacity=".92" /><circle cx="23.5" cy="24.5" r="3.4" fill="#a33e72" /></g>],
  logs: ['#3a94a8', '#1c5f70', <g stroke="#fff" strokeWidth="4" strokeLinecap="round"><path d="M15 20h34" /><path d="M15 29h26" opacity=".6" /><path d="M15 38h31" opacity=".6" /><path d="M15 47h15" stroke="#ffc27a" /></g>],
  web: ['#2fae84', '#177256', <g fill="none" stroke="#fff" strokeWidth="3.4"><circle cx="32" cy="32" r="17" fill="#ffffff26" /><path d="M15 32h34M32 15c9 9 9 25 0 34M32 15c-9 9-9 25 0 34" /></g>],
  schedule: ['#8d78d8', '#5b46a6', <g><circle cx="32" cy="32" r="18" fill="#fff" /><path d="M32 21v11l8 5" fill="none" stroke="#5b46a6" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /></g>],
  backup: ['#5aaef2', '#2c6cb0', <g fill="none" stroke="#fff" strokeWidth="4.2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 32a15 15 0 1 0 5-11.2" /><path d="M20 13v9h9" /><path d="M32 24v9l6 4" /></g>],
  trash: ['#f4f6f7', '#cfd8dd', <g><path d="M18 22h28l-2.4 25a4 4 0 0 1-4 3.6H24.4a4 4 0 0 1-4-3.6z" fill="#8d9aa3" /><path d="M27 28l1 16M37 28l-1 16" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" /><path d="M15 19h34M27 18v-3.5h10V18" fill="none" stroke="#6d7b85" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" /></g>],
}

/** Scales with the box it is in. The colours are plain CSS, so a copy of it needs nothing from the first one. */
export function AppSign({ app }: { app: AppId }) {
  if (!isOurs(app)) return <StoreIcon id={app} />
  const [top, low, drawing] = SIGNS[app]
  return <span className="app-sign" style={{ background: `linear-gradient(${top}, ${low})` }} aria-hidden="true"><svg viewBox="3 3 58 58">{drawing}</svg></span>
}
