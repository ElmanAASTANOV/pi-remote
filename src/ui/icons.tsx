import type { ReactNode } from 'react'
import type { Entry } from '../backend'
import { kindOf, kindOfName, type Drawing } from '../kinds'
import { isBuiltIn, pictureOf, useThere, type AppName } from '../apps'

const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

const PATHS = {
  board: <><rect x="2.5" y="5" width="15" height="10" rx="2" /><rect x="6" y="8" width="4" height="4" rx=".6" /><path d="M5 5V3.8M8 5V3.8M11 5V3.8M14 5V3.8M13.5 9h1.5M13.5 11.5h1.5" /></>,
  network: <><circle cx="10" cy="10" r="7.2" /><path d="M2.8 10h14.4M10 2.8c4 4.2 4 10.2 0 14.4M10 2.8c-4 4.2-4 10.2 0 14.4" /></>,
  tag: <><path d="M3.500 4.900v4.300a2 2 0 0 0 .6 1.400l6.100 6.100a1.900 1.900 0 0 0 2.700 0l4-4a1.900 1.900 0 0 0 0-2.700L10.800 3.900a2 2 0 0 0-1.400-.6H5.100a1.600 1.600 0 0 0-1.600 1.600z" /><path d="M7.200 7v.1" strokeWidth={2.4} /></>,
  storage: <><rect x="3" y="3.5" width="14" height="13" rx="2.2" /><path d="M3 11.5h14M13.5 14h.5" /></>,
  wifi: <><path d="M3 8.2a10.2 10.2 0 0 1 14 0M5.6 11a6.4 6.4 0 0 1 8.8 0" /><path d="M8.2 13.7a2.7 2.7 0 0 1 3.6 0" /></>,
  cable: <path d="M7 3.5v4M13 3.5v4M5 7.5h10V11a5 5 0 0 1-10 0zM10 16v1.5" />,
  refresh: <path d="M16 6.5V3.2M16 6.5h-3.3M16 6.5A7 7 0 1 0 17 10" />,
  plus: <path d="M10 4v12M4 10h12" />,
  fork: <path d="M3 10h4.5c3.5 0 3-5 6.5-5H17M7.5 10c3.5 0 3 5 6.5 5H17" />,
  chevron: <path d="M7.5 4.5 13 10l-5.5 5.5" />,
  search: <><circle cx="9" cy="9" r="5" /><path d="m13 13 3.5 3.5" /></>,
  warning: <path d="M10 3 2.5 16.5h15zM10 8.5v3.5M10 14.3v.1" />,
  back: <path d="M12.5 4.5 7 10l5.5 5.5" />,
  up: <path d="M10 16V4.5M5 9l5-5 5 5" />,
  folder: <path d="M2.5 6.5a2 2 0 0 1 2-2h3l2 2h6a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2z" />,
  file: <path d="M5 3.5h6L15.5 8v8.5H5zM11 3.5V8h4.5" />,
  link: <path d="M5 3.5h6L15.5 8v8.5H5zM8 13.5c0-3 1-4 4-4M10.5 7.8 12.2 9.5l-1.7 1.7" />,
  newFolder: <path d="M17.5 9V8.5a2 2 0 0 0-2-2h-6l-2-2h-3a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2H11M15.5 12v5M13 14.5h5" />,
  newFile: <path d="M15.5 10V8L11 3.5H5v13h6M11 3.5V8h4.5M15.5 12.5v5M13 15h5" />,
  home: <path d="M3.5 9.5 10 4l6.5 5.5M5.5 8.5V16h9V8.5" />,
  gear: <path d="M4 6h12M4 10h12M4 14h12M12.5 4.5v3M7 8.5v3M13.5 12.5v3" />,
  log: <path d="M4 5h12M4 8.5h12M4 12h8M4 15.5h5" />,
  trash: <path d="M4 5.5h12M8 5.5V3.8h4v1.7M5.5 5.5l.8 11h7.4l.8-11M8.5 8.5v5M11.5 8.5v5" />,
  putBack: <path d="M7 4 3.5 7.5 7 11M4 7.5h7.5a4.5 4.5 0 0 1 0 9H8" />,
  lock: <><rect x="5" y="9" width="10" height="7.5" rx="1.6" /><path d="M7 9V6.8a3 3 0 0 1 6 0V9" /></>,
  key: <><circle cx="6.6" cy="13.4" r="3.6" /><path d="m9.2 10.8 7-7M13.2 6.800l2.4 2.400M11.2 8.800l1.5 1.5" /></>,
  shield: <path d="M10 2.8 16 5v4.6c0 3.6-2.4 6.3-6 7.6-3.6-1.3-6-4-6-7.600V5zM7.3 9.900l2 2 3.5-3.7" />,
  mesh: <><circle cx="10" cy="4.8" r="2" /><circle cx="4.8" cy="14.2" r="2" /><circle cx="15.2" cy="14.2" r="2" /><path d="M9 6.6 5.8 12.400M11 6.600l3.2 5.800M6.8 14.200h6.4" /></>,
  person: <><circle cx="10" cy="7" r="3.2" /><path d="M4 16.5a6 6 0 0 1 12 0" /></>,
  people: <><circle cx="7.5" cy="7.5" r="2.8" /><path d="M2.5 16a5 5 0 0 1 10 0" /><path d="M12.5 5a2.7 2.7 0 0 1 0 5.2M14.5 12a4.6 4.6 0 0 1 3 4" /></>,
  copy: <><rect x="7" y="7" width="9.5" height="9.5" rx="2" /><path d="M13 7V5a1.8 1.8 0 0 0-1.8-1.8H5A1.8 1.8 0 0 0 3.2 5v6.2A1.8 1.8 0 0 0 5 13h2" /></>,
  mac: <><rect x="3.5" y="4" width="13" height="9" rx="1.6" /><path d="M1.8 16h16.4" /></>,
  router: <><rect x="2.5" y="10.5" width="15" height="6" rx="1.8" /><path d="M5.8 13.5v.1M8.6 13.5v.1M14 10.5V6.8M11.2 5.2a4 4 0 0 1 5.6 0" /></>,
  dots: <path d="M4.5 10v.1M10 10v.1M15.5 10v.1" strokeWidth={2.6} />,
  clock: <><circle cx="10" cy="10" r="7" /><path d="M10 6v4l2.8 1.8" /></>,
  picture: <><rect x="2.5" y="4" width="15" height="12" rx="2" /><path d="m3 14 4-4 3 3 2.5-2.5L17 14.5M13 7.5v.1" /></>,
  check: <path d="m4.5 10.5 3.5 3.5 7.5-8" />,
  gauge: <><path d="M3.2 14.5a7.5 7.5 0 1 1 13.6 0" /><path d="m10 11.5 3-4" /><circle cx="10" cy="11.8" r=".6" /></>,
  gpu: <><rect x="3" y="5" width="14" height="9.5" rx="1.8" /><circle cx="8" cy="9.75" r="2.4" /><path d="M13.2 8v3.5M6 14.5V17M9 14.5V17M12 14.5V17" /></>,
  cpu: <><rect x="5" y="5" width="10" height="10" rx="1.8" /><path d="M8 8h4v4H8zM7.5 5V2.8M12.5 5V2.8M7.5 17.2V15M12.5 17.2V15M5 7.5H2.8M5 12.5H2.8M17.2 7.5H15M17.2 12.5H15" /></>,
  memory: <path d="M2.8 6h14.4v8H2.8zM5.8 8.5v3M8.6 8.5v3M11.4 8.5v3M14.2 8.5v3M5 14v2M8.3 14v2M11.7 14v2M15 14v2" />,
  tree: <path d="M3.5 4.5h5M6 4.5v11h3M6 10h3M11.5 10h5M11.5 15.5h5" />,
  list: <path d="M3.5 5.5h13M3.5 10h13M3.5 14.5h13" />,
  pause: <path d="M7.5 5v10M12.5 5v10" />,
  play: <path d="M7 4.8v10.4l8-5.2z" />,
  heat: <><path d="M8 11.6V4.8a2 2 0 0 1 4 0v6.8a3.4 3.4 0 1 1-4 0z" /><path d="M10 8v6" /></>,
  halfMoon: <><circle cx="10" cy="10" r="7" /><path d="M10 3v14a7 7 0 0 0 0-14z" fill="currentColor" /></>,
  node: <><path d="M10 2.6 16.4 6.3v7.4L10 17.4 3.6 13.7V6.3z" /><path d="M7.6 12.3V7.7l4.8 4.6V7.7" /></>,
  program: <><path d="M10 2.8 16.5 6.4v7.2L10 17.2 3.5 13.6V6.4z" /><path d="M3.7 6.5 10 10l6.3-3.5M10 10v7" /></>,
  heart: <path d="M2.8 10h3l1.7-3.8 3 8 2-5.2.8 1h3.9" />,
  stop: <rect x="5.5" y="5.5" width="9" height="9" rx="1.4" />,
  backup: <><path d="M3.6 10a6.500 6.500 0 1 0 2.100-4.800" /><path d="M3.400 3.400v3.400h3.400M10 6.600V10l2.400 1.600" /></>,
  store: <><path d="M4.500 7h11l.8 8a1.500 1.500 0 0 1-1.500 1.700H5.200A1.500 1.500 0 0 1 3.700 15z" /><path d="M7.200 9V6.200a2.800 2.800 0 0 1 5.600 0V9" /></>,
  download: <path d="M10 3.5v8.7M6.500 9l3.5 3.5L13.5 9M3.5 12v2.5a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V12" />,
  upload: <path d="M10 12.5V3.8M6.5 7 10 3.5 13.5 7M3.5 12v2.5a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V12" />,
  edit: <path d="M4 16l.8-3.4L13 4.4a1.6 1.6 0 0 1 2.3 0l.3.3a1.6 1.6 0 0 1 0 2.3l-8.2 8.2zM11.6 5.8l2.6 2.6" />,
  close: <path d="m5 5 10 10M15 5 5 15" />,
  icons: <><rect x="3.5" y="3.5" width="5" height="5" rx="1.2" /><rect x="11.5" y="3.5" width="5" height="5" rx="1.2" /><rect x="3.5" y="11.5" width="5" height="5" rx="1.2" /><rect x="11.5" y="11.5" width="5" height="5" rx="1.2" /></>,
  columns: <><rect x="3" y="4" width="14" height="12" rx="2" /><path d="M7.7 4v12M12.3 4v12" /></>,
  gallery: <><rect x="3" y="3.5" width="14" height="8.5" rx="1.8" /><path d="M4 15.500v.1M8 15.500v.1M12 15.500v.1M16 15.500v.1" strokeWidth={2.6} /></>,
  group: <><path d="M3.5 4.500h.1M7.5 4.500h9M3.5 8.200h.1M7.5 8.200h9M3.5 11.800h.1M7.5 11.800h9M3.5 15.500h.1M7.5 15.500h9" /></>,
  desktop: <><rect x="2.5" y="4" width="15" height="10" rx="1.8" /><path d="M7.5 16.800h5" /></>,
  eject: <path d="M10 4.5 15.5 11h-11zM4.5 14.500h11" />,
  usb: <><path d="M10 16.500V3.500M8 5.500l2-2 2 2M10 13.5 5.8 11V8.800M10 11.500l4.2-2.200V7.2" /><circle cx="10" cy="16.2" r="1" /></>,
  panel: <><rect x="2.8" y="4" width="14.4" height="12" rx="2" /><path d="M12.3 4v12M14.3 7h.6M14.3 9.500h.6" /></>,
  eye: <><path d="M2.5 10S5.2 5.2 10 5.2 17.5 10 17.5 10 14.8 14.8 10 14.8 2.5 10 2.5 10z" /><circle cx="10" cy="10" r="2.2" /></>,
  cut: <><circle cx="5.5" cy="14.5" r="2" /><circle cx="14.5" cy="14.5" r="2" /><path d="M6.7 12.9 13.5 3.500M13.3 12.9 6.5 3.5" /></>,
  paste: <><rect x="4.5" y="4.5" width="11" height="12.5" rx="1.8" /><path d="M7.5 4.500a2.5 1.5 0 0 1 5 0v1.200h-5zM7.5 10h5M7.5 13h3.5" /></>,
  power: <path d="M10 3v7M6.2 5.4a6.6 6.6 0 1 0 7.6 0" />,
  vpn: <><path d="M16.4 7.6A7 7 0 1 0 9.200 16.900M3.300 8h9.700M3.300 12.500h5M9.600 3C7 5.200 6 8 6.500 12c.2 2 .9 3.700 2 4.900M10.400 3c1.200 1 2 2.200 2.500 3.600" /><rect x="11.300" y="12.200" width="6.500" height="5" rx="1.200" /><path d="M12.900 12.200v-1.300a1.650 1.650 0 0 1 3.300 0v1.300" /></>,
  bluetooth: <path d="m5.8 6.3 8.4 7.2L10 17.2V2.8l4.2 3.7-8.4 7.2" />,
  headphones: <><path d="M3.5 12.5V10a6.5 6.5 0 0 1 13 0v2.5" /><rect x="2.8" y="11.2" width="3.4" height="5.3" rx="1.5" /><rect x="13.8" y="11.2" width="3.4" height="5.3" rx="1.5" /></>,
  speaker: <><rect x="5" y="2.8" width="10" height="14.4" rx="2.4" /><circle cx="10" cy="12" r="2.8" /><path d="M10 6v.1" strokeWidth={2.2} /></>,
  keyboard: <><rect x="2" y="5.2" width="16" height="9.8" rx="2" /><path d="M5 8.4v.1M8.3 8.4v.1M11.7 8.4v.1M15 8.4v.1M7 11.9h6" /></>,
  mouse: <><rect x="5.6" y="2.8" width="8.8" height="14.4" rx="4.4" /><path d="M10 5.8v2.6" /></>,
  gamepad: <><path d="M6.6 5.8h6.8a4.2 4.2 0 0 1 4 3.2l.7 3.4a2.1 2.1 0 0 1-3.6 1.9l-1.6-1.8H7.1l-1.6 1.8a2.1 2.1 0 0 1-3.6-1.9L2.6 9a4.2 4.2 0 0 1 4-3.200z" /><path d="M7 7.800v2.600M5.7 9.100h2.600M13 8.200v.1M14.2 9.900v.1" /></>,
  phone: <><rect x="5.6" y="2.5" width="8.8" height="15" rx="2.2" /><path d="M9 15h2" /></>,
  tablet: <><rect x="2.8" y="4.5" width="14.4" height="11" rx="2" /><path d="m8 12.5 4-4" /></>,
  camera: <><path d="M2.8 7.800a1.8 1.8 0 0 1 1.8-1.800h2l1.2-1.800h4.400L13.4 6h2a1.8 1.8 0 0 1 1.8 1.800v6a1.8 1.8 0 0 1-1.8 1.800H4.600a1.8 1.8 0 0 1-1.8-1.800z" /><circle cx="10" cy="10.6" r="2.7" /></>,
  printer: <><path d="M6 7.500V3.300h8v4.200M6 14H4.500a1.7 1.7 0 0 1-1.7-1.700V9.200a1.7 1.7 0 0 1 1.7-1.700h11a1.7 1.7 0 0 1 1.7 1.700v3.100a1.7 1.7 0 0 1-1.7 1.700H14" /><path d="M6 11.500h8v5.200H6z" /></>,
  watch: <><rect x="5.3" y="5.3" width="9.4" height="9.4" rx="2.6" /><path d="M7.2 5.3 7.7 2.500h4.600l.5 2.800M7.2 14.700l.5 2.800h4.600l.5-2.800M10 8v2.200l1.3.8" /></>,
  enter: <path d="M12 3.5h2.5a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H12M3 10h8.5M8 6.5l3.5 3.5L8 13.5" />,
  open: <path d="M11.5 3.5h5v5M16.5 3.500 9.500 10.500M8.500 4.500H6a2.500 2.500 0 0 0-2.500 2.500v7A2.500 2.500 0 0 0 6 16.500h7a2.500 2.500 0 0 0 2.500-2.500v-2.500" />,
  leave: <path d="M8 3.5H5.5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2H8M8.5 10h8M13.5 6.5 17 10l-3.5 3.5" />,
} as const

export type IconName = keyof typeof PATHS

/** Signs grow with the text beside them. */
export const square = (size: number) => ({ width: `calc(${size} * var(--px))`, height: `calc(${size} * var(--px))` })

export const Icon = ({ name, size = 18 }: { name: IconName; size?: number }) => (
  <svg style={square(size)} viewBox="0 0 20 20" aria-hidden="true" {...line}>{PATHS[name]}</svg>
)

/** The app's own sign in one colour: a chip with a desktop on it, as in its icon. */
export const Logo = ({ size = 19 }: { size?: number }) => (
  <svg className="logo" style={square(size)} viewBox="0 0 20 20" aria-hidden="true" fill="currentColor">
    <path d="M6.2 .8v3M10 .8v3M13.8 .8v3M6.2 16.2v3M10 16.2v3M13.8 16.2v3M.8 6.2h3M.8 10h3M.8 13.8h3M16.2 6.2h3M16.2 10h3M16.2 13.8h3" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
    <path fillRule="evenodd" d="M6 3h8a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zm.4 1.7a1.7 1.7 0 0 0-1.7 1.7v5.2c1.9-1.5 3.6-1.1 5.3-.3 1.9.9 3.5.8 5.3-.7V6.4a1.7 1.7 0 0 0-1.7-1.7z" />
    <circle cx="12.3" cy="7.9" r="1.5" />
  </svg>
)

/** Four bars, as many lit as the signal is worth. */
export const Bars = ({ lit, title }: { lit: number; title: string }) => (
  <svg className="bars" style={square(16)} viewBox="0 0 16 16" role="img" aria-label={title}><title>{title}</title>
    {[0, 1, 2, 3].map((i) => <rect key={i} x={1 + i * 3.7} y={11 - i * 3} width="2.6" height={4 + i * 3} rx="1.1" fill="currentColor" opacity={i < lit ? 1 : 0.24} />)}
  </svg>
)

/** The Wi-Fi sign with as many bows lit as the signal is worth. */
export const WifiIcon = ({ signal, size = 16 }: { signal: number; size?: number }) => (
  <svg style={square(size)} viewBox="0 0 20 20" aria-hidden="true" {...line}>
    <path d="M3 8.2a10.2 10.2 0 0 1 14 0" opacity={signal >= 65 ? 1 : 0.28} />
    <path d="M5.6 11a6.4 6.4 0 0 1 8.8 0" opacity={signal >= 35 ? 1 : 0.28} />
    <path d="M8.2 13.7a2.7 2.7 0 0 1 3.6 0" opacity={signal > 0 ? 1 : 0.28} />
  </svg>
)

/** The way of an app to the device as a ring, from 0 to 1. */
export const Ring = ({ part }: { part: number }) => (
  <svg className="st-ring" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="14" /><circle className="way" cx="32" cy="32" r="14" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - part} /></svg>
)

/** An app from the Store brings its own sign. As a picture, nothing in it can run. It is pale until the app is there. */
export function StoreIcon({ id, icon, plain }: { id: string; icon?: string; plain?: boolean }) {
  const coming = useThere((s) => s.coming[id])
  const own = useThere((s) => s.apps.find((a) => a.id === id)?.icon)
  const there = useThere((s) => !!own || id in s.programs)
  return (
    <span className={`app-icon from-store${coming && !there && !plain ? ' pale' : ''}`} aria-hidden="true">
      <img src={pictureOf(icon ?? own ?? coming?.app.icon)} alt="" draggable={false} />
      {coming && !plain && (coming.state === 'failed' ? <b className="st-fail">!</b> : <Ring part={coming.part} />)}
    </span>
  )
}

export function AppIcon({ app }: { app: AppName }) {
  if (!isBuiltIn(app)) return <StoreIcon id={app} />
  return (
    <svg className={`app-icon ${app}`} viewBox="0 0 64 64" aria-hidden="true">
      <rect className="plate" x="3" y="3" width="58" height="58" rx="14" />
      {app === 'files' && (
        <g strokeLinejoin="round"><path d="M13 22a4 4 0 0 1 4-4h9l5 5h16a4 4 0 0 1 4 4v3H13z" fill="#fbe3b8" /><rect x="13" y="26" width="38" height="22" rx="4" fill="#fff6e3" /></g>
      )}
      {app === 'editor' && (
        <g strokeLinecap="round"><path d="M18 21h28M18 30h28M18 39h15" stroke="#93a1ab" strokeWidth="3.4" /><path d="m36 47 2-7 12-12 5 5-12 12z" fill="#d9622b" /></g>
      )}
      {app === 'monitor' && (
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 23h40M12 33h40M12 43h40" stroke="#ffffff1f" strokeWidth="1.6" />
          <path d="M12 38h8l5-15 8 24 6-17 4 8h9" stroke="#5fd0d6" strokeWidth="4" />
        </g>
      )}
      {app === 'store' && (
        <g fill="none" stroke="#fff" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M16 25h32l-2.600 21a4 4 0 0 1-4 3.500H22.600a4 4 0 0 1-4-3.500z" fill="#fff" fillOpacity=".22" /><path d="M24 30v-7a8 8 0 0 1 16 0v7" /><path d="M32 33v9M28 38.500l4 4 4-4" stroke="#ffe08a" />
        </g>
      )}
      {app === 'disks' && (
        <g>
          <rect x="13" y="14" width="38" height="17" rx="5" fill="#fff" fillOpacity=".95" /><rect x="13" y="34" width="38" height="17" rx="5" fill="#fff" fillOpacity=".62" />
          <path d="M20 22.500h16M20 42.500h9" stroke="#3d64b8" strokeWidth="4" strokeLinecap="round" /><circle cx="44" cy="22.5" r="2.7" fill="#2fae84" /><circle cx="44" cy="42.5" r="2.7" fill="#2fae84" />
        </g>
      )}
      {app === 'settings' && (
        <g stroke="#fff" strokeWidth="4" strokeLinecap="round">
          <path d="M15 21h34M15 32h34M15 43h34" opacity=".55" />
          <g fill="#fff" stroke="none"><circle cx="40" cy="21" r="5.5" /><circle cx="23" cy="32" r="5.5" /><circle cx="35" cy="43" r="5.5" /></g>
        </g>
      )}
      {app === 'services' && (
        <g strokeLinejoin="round">
          <path d="M34 11c2 8-5 11-9 17-4 5.5-5 9-5 12a12.5 12.5 0 0 0 25 0c0-5-2.5-8.5-4.5-12-1 3-2.5 4.5-4.5 5.5 1.5-8 1-16-2-22.5z" fill="#f2a65a" />
          <path d="M32.5 34c1 4-5 6-5 11a5.2 5.2 0 0 0 10.4 0c0-4-3.4-6-5.4-11z" fill="#fff1d6" />
        </g>
      )}
      {app === 'terminal' && (
        <g fill="none" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="m17 22 10 9-10 9" stroke="#f2a65a" /><path d="M32 42h14" stroke="#e8eef2" />
        </g>
      )}
    </svg>
  )
}

/** All apps in one place: a search field and what it finds. */
export const AppsIcon = () => (
  <svg className="app-icon all-apps" viewBox="0 0 64 64" aria-hidden="true">
    <rect className="plate" x="3" y="3" width="58" height="58" rx="14" />
    <rect x="12" y="13" width="40" height="11" rx="5.500" fill="#a3a8ae" /><g fill="none" stroke="#fff" strokeWidth="1.700" strokeLinecap="round"><circle cx="18.500" cy="18" r="2.600" /><path d="m20.500 20 1.800 1.800" /></g>
    {['#f59a3e', '#ec4f8b', '#33ba84', '#b48af0', '#5aaef2', '#a3a8ae'].map((c, i) => <rect key={c} x={13 + (i % 3) * 14} y={i < 3 ? 28 : 41} width="10" height="10" rx="2.800" fill={c} />)}
  </svg>
)

/** A bin as in the Mac's own Dock, with paper in it when it holds something. */
export function TrashIcon({ full }: { full: boolean }) {
  return (
    <svg className="app-icon" viewBox="0 0 64 64" aria-hidden="true">
      {full && (
        <g stroke="#0000002e" strokeLinejoin="round">
          <path d="m17 17 3-9 9-3 7 6-3 8z" fill="#fff" /><path d="m30 17 4-11 10 1 4 11z" fill="#f1efe9" /><path d="m24 18 6-9 9 3 1 7z" fill="#fffdf6" />
        </g>
      )}
      <path d="M12 16h40l-4.6 41a4.5 4.5 0 0 1-4.5 4H21.1a4.5 4.5 0 0 1-4.5-4z" fill="#dfe6eaeb" stroke="#00000024" />
      <path d="M22 24l2.2 29M32 24v29M42 24l-2.2 29" fill="none" stroke="#8d9aa3" strokeWidth="2.6" strokeLinecap="round" />
      <rect x="9.5" y="13" width="45" height="6.5" rx="3.25" fill="#f7f9fa" stroke="#0000002e" />
    </svg>
  )
}

/** The colour of the letters and the drawing on a file. */
const INK: Record<Exclude<Drawing, 'folder'>, string> = {
  picture: '#2f8fd0', film: '#8a56c9', sound: '#d6457e', archive: '#a8752f', code: '#2f9a6b', web: '#dd6b2c', text: '#7b8791', settings: '#5f7383', pdf: '#d3412f', program: '#39434b', image: '#5a6bc4', data: '#2a96a0', key: '#b58a1c', plain: '#8c979f',
}
const SKETCH: Record<Exclude<Drawing, 'folder'>, ReactNode> = {
  picture: <><rect x="21" y="19" width="22" height="16" rx="2" fill="currentColor" opacity=".2" stroke="none" /><circle cx="27" cy="24" r="2" fill="currentColor" stroke="none" /><path d="m21.5 34 7-6.5 4.5 4 3.5-3 6 5.5" /></>,
  film: <><rect x="21" y="19" width="22" height="16" rx="3" fill="currentColor" stroke="none" /><path d="M29.5 23v8l7-4z" fill="#fff" stroke="none" /></>,
  sound: <><path d="M28 33V20.500l11-2.500v12.5" /><circle cx="25.5" cy="33" r="2.7" fill="currentColor" stroke="none" /><circle cx="36.5" cy="30.5" r="2.7" fill="currentColor" stroke="none" /></>,
  archive: <path d="M32 4v3M32 10v3M32 16v3M32 22v2M29.5 25h5v7a2.5 2.5 0 0 1-5 0z" />,
  code: <path d="m27 21-5.5 6 5.5 6M37 21l5.5 6-5.5 6M34 19l-4 16" />,
  web: <><circle cx="32" cy="27" r="9" /><path d="M23 27h18M32 18c5 5 5 13 0 18M32 18c-5 5-5 13 0 18" /></>,
  text: <path d="M22 20h13M22 26h20M22 32h16" />,
  settings: <path d="M22 21h20M22 27h20M22 33h20M35 19v4M27 25v4M38 31v4" />,
  pdf: <path d="M25 34c5-3 8-10 7-15-3 0 1 11 10 11-5-1.5-13 0-17 4z" />,
  program: <><rect x="21" y="18" width="22" height="17" rx="3" fill="currentColor" stroke="none" /><path d="m25 23 3.5 3-3.5 3M31.5 30h5" stroke="#8fe0b0" strokeWidth="2" /></>,
  image: <><circle cx="32" cy="27" r="9" /><circle cx="32" cy="27" r="2.5" /></>,
  data: <><ellipse cx="32" cy="20.5" rx="9" ry="3" /><path d="M23 20.500v13c0 1.7 4 3 9 3s9-1.3 9-3v-13M23 27c0 1.7 4 3 9 3s9-1.3 9-3" /></>,
  key: <><circle cx="27" cy="30" r="4.5" /><path d="m30.5 27 9-9M36.5 21l3.5 3.5" /></>,
  plain: null,
}
/** Folders that most systems have get a sign, as on a Mac. */
const SIGNS: Record<string, ReactNode> = {
  desktop: <><rect x="23" y="28" width="18" height="11" rx="1.8" /><path d="M29 43h6" /></>,
  documents: <path d="M26 26.500h8.500l3.5 3.500v13H26zM29.5 34h5M29.5 38.500h5" />,
  downloads: <path d="M32 26v11M27 32.500l5 5 5-5M25 42.500h14" />,
  music: <><path d="M29 41V28.500l9-2V39" /><circle cx="26.7" cy="41" r="2.3" /><circle cx="35.7" cy="39" r="2.3" /></>,
  pictures: <><rect x="22.5" y="27" width="19" height="15" rx="2" /><path d="m23 40 6-6 4 4 3-2.5 5 4.5" /></>,
  videos: <><rect x="22" y="28.5" width="14" height="12" rx="2" /><path d="m36 33 6-3v9l-6-3" /></>,
  '~': <path d="M23 35.5 32 27l9 8.500M26 34v8.500h12V34" />,
}
const SAME_SIGN: Record<string, string> = { photos: 'pictures', images: 'pictures', movies: 'videos', films: 'videos' }

/** A folder shows papers when something is in it. A file shows what it is. */
export function ItemIcon({ name = '', drawing, filled = false, link = false }: { name?: string; drawing: Drawing; filled?: boolean; link?: boolean }) {
  const id = name.toLowerCase()
  const kind = drawing === 'folder' ? null : kindOfName(name)
  return (
    <svg className="item-icon" viewBox="0 0 64 56" aria-hidden="true">
      {drawing === 'folder' ? (
        <>
          <path d="M6 12a5 5 0 0 1 5-5h13l6 6h23a5 5 0 0 1 5 5v28H6z" fill="#c47a2c" />
          {filled && <g className="papers" stroke="#0000001f" strokeWidth=".8"><rect x="12" y="6" width="37" height="30" rx="2.5" fill="#e9eef1" transform="rotate(-3.5 30 30)" /><rect x="14" y="9.5" width="37" height="28" rx="2.5" fill="#fff" transform="rotate(2.5 32 30)" /><path d="M20 14.700l19 .8" stroke="#a9b7c0" strokeWidth="1.6" strokeLinecap="round" /></g>}
          <g className="front">
            <rect x="6" y="18" width="52" height="33" rx="5" fill="#eba750" /><path d="M11 18.600h42" stroke="#ffd596" strokeWidth="1.2" strokeLinecap="round" />
            {(SIGNS[SAME_SIGN[id] ?? id]) && <g fill="none" stroke="#b06a20" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" opacity=".85">{SIGNS[SAME_SIGN[id] ?? id]}</g>}
          </g>
        </>
      ) : (
        <>
          <path d="M14 7a4 4 0 0 1 4-4h20l12 12v34a4 4 0 0 1-4 4H18a4 4 0 0 1-4-4z" fill="#fdfcf8" stroke="#00000026" />
          <path d="M38 3v9a3 3 0 0 0 3 3h9z" fill="#d9d5ca" />
          <g color={INK[drawing]} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">{SKETCH[drawing]}</g>
          {kind?.tag && <text x="32" y="48" textAnchor="middle" fontSize="9.5" fontWeight="750" letterSpacing=".3" fill={INK[drawing]}>{kind.tag}</text>}
        </>
      )}
      {link && <><circle cx="15" cy="45" r="9" fill="#1f6f78" stroke="#fff" /><path d="M11.5 48.5 18 42M13 41.500h5.500V47" stroke="#fff" strokeWidth="2.2" fill="none" strokeLinecap="round" /></>}
    </svg>
  )
}

export const EntryIcon = ({ entry: e }: { entry: Entry }) => <ItemIcon name={e.name} drawing={kindOf(e).drawing} filled={e.filled} link={e.kind === 'link'} />
