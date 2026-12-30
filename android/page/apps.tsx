/** The apps on the home screen, each with its sign. What the desktop puts into one window can be several apps here. */
import type { ReactNode } from 'react'

export const APPS = {
  files: 'Files',
  monitor: 'Monitor',
  services: 'Services',
  terminal: 'Terminal',
  tasks: 'Tasks',
  settings: 'Settings',
  web: 'Web',
  schedule: 'Schedule',
  backup: 'Backup',
  trash: 'Trash',
} as const
export type AppId = keyof typeof APPS
export const ALL = Object.keys(APPS) as AppId[]
export const isApp = (id: string): id is AppId => id in APPS

/** What a new group is called, by the kind of what is in it. */
export const kindOf = (app: AppId) => (app === 'files' || app === 'backup' || app === 'trash' ? 'Files' : app === 'web' ? 'Network' : 'System')

const SIGNS: Record<AppId, [top: string, low: string, drawing: ReactNode]> = {
  files: ['#e9a04a', '#c97a2a', <g strokeLinejoin="round"><path d="M13 22a4 4 0 0 1 4-4h9l5 5h16a4 4 0 0 1 4 4v3H13z" fill="#fbe3b8" /><rect x="13" y="26" width="38" height="22" rx="4" fill="#fff6e3" /></g>],
  monitor: ['#2c4552', '#182730', <g fill="none" strokeLinecap="round" strokeLinejoin="round"><path d="M12 23h40M12 33h40M12 43h40" stroke="#ffffff1f" strokeWidth="1.6" /><path d="M12 38h8l5-15 8 24 6-17 4 8h9" stroke="#5fd0d6" strokeWidth="4" /></g>],
  settings: ['#708893', '#4b606b', <g stroke="#fff" strokeWidth="4" strokeLinecap="round"><path d="M15 21h34M15 32h34M15 43h34" opacity=".55" /><g fill="#fff" stroke="none"><circle cx="40" cy="21" r="5.5" /><circle cx="23" cy="32" r="5.5" /><circle cx="35" cy="43" r="5.5" /></g></g>],
  services: ['#9a4032', '#66241c', <g strokeLinejoin="round"><path d="M34 11c2 8-5 11-9 17-4 5.5-5 9-5 12a12.5 12.5 0 0 0 25 0c0-5-2.5-8.5-4.5-12-1 3-2.5 4.5-4.5 5.5 1.5-8 1-16-2-22.5z" fill="#f2a65a" /><path d="M32.5 34c1 4-5 6-5 11a5.2 5.2 0 0 0 10.4 0c0-4-3.4-6-5.4-11z" fill="#fff1d6" /></g>],
  terminal: ['#22323e', '#0d161d', <g fill="none" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round"><path d="m17 22 10 9-10 9" stroke="#f2a65a" /><path d="M32 42h14" stroke="#e8eef2" /></g>],
  tasks: ['#6a7be0', '#4353b8', <g><g fill="#fff"><rect x="12" y="14" width="11.5" height="30" rx="3.6" opacity=".5" /><rect x="26.2" y="14" width="11.5" height="21" rx="3.6" opacity=".75" /><rect x="40.5" y="14" width="11.5" height="13" rx="3.6" /></g><circle cx="43" cy="43" r="10.5" fill="#37b679" stroke="#fff" strokeWidth="2.6" /><path d="m38.2 43.3 3.4 3.4 6.2-7" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" /></g>],
  web: ['#2fae84', '#177256', <g fill="none" stroke="#fff" strokeWidth="3.4"><circle cx="32" cy="32" r="17" fill="#ffffff26" /><path d="M15 32h34M32 15c9 9 9 25 0 34M32 15c-9 9-9 25 0 34" /></g>],
  schedule: ['#8d78d8', '#5b46a6', <g><circle cx="32" cy="32" r="18" fill="#fff" /><path d="M32 21v11l8 5" fill="none" stroke="#5b46a6" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /></g>],
  backup: ['#5aaef2', '#2c6cb0', <g fill="none" stroke="#fff" strokeWidth="4.2" strokeLinecap="round" strokeLinejoin="round"><path d="M17 32a15 15 0 1 0 5-11.2" /><path d="M20 13v9h9" /><path d="M32 24v9l6 4" /></g>],
  trash: ['#f4f6f7', '#cfd8dd', <g><path d="M18 22h28l-2.4 25a4 4 0 0 1-4 3.6H24.4a4 4 0 0 1-4-3.6z" fill="#8d9aa3" /><path d="M27 28l1 16M37 28l-1 16" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" /><path d="M15 19h34M27 18v-3.5h10V18" fill="none" stroke="#6d7b85" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" /></g>],
}

/** Scales with the box it is in. The colours are plain CSS, so a copy of it needs nothing from the first one. */
export function AppSign({ app }: { app: AppId }) {
  const [top, low, drawing] = SIGNS[app]
  return <span className="app-sign" style={{ background: `linear-gradient(${top}, ${low})` }} aria-hidden="true"><svg viewBox="3 3 58 58">{drawing}</svg></span>
}
