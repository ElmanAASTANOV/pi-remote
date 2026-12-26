import type { AppName } from '../store'

const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

const PATHS = {
  board: <><rect x="2.5" y="5" width="15" height="10" rx="2" /><rect x="6" y="8" width="4" height="4" rx=".6" /><path d="M5 5V3.8M8 5V3.8M11 5V3.8M14 5V3.8M13.5 9h1.5M13.5 11.5h1.5" /></>,
  network: <><circle cx="10" cy="10" r="7.2" /><path d="M2.8 10h14.4M10 2.8c4 4.2 4 10.2 0 14.4M10 2.8c-4 4.2-4 10.2 0 14.4" /></>,
  storage: <><rect x="3" y="3.5" width="14" height="13" rx="2.2" /><path d="M3 11.5h14M13.5 14h.5" /></>,
  wifi: <><path d="M3 8.2a10.2 10.2 0 0 1 14 0M5.6 11a6.4 6.4 0 0 1 8.8 0" /><path d="M8.2 13.7a2.7 2.7 0 0 1 3.6 0" /></>,
  cable: <path d="M7 3.5v4M13 3.5v4M5 7.5h10V11a5 5 0 0 1-10 0zM10 16v1.5" />,
  refresh: <path d="M16 6.5V3.2M16 6.5h-3.3M16 6.5A7 7 0 1 0 17 10" />,
  plus: <path d="M10 4v12M4 10h12" />,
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
  shield: <path d="M10 2.8 16 5v4.6c0 3.600-2.400 6.300-6 7.600-3.600-1.300-6-4-6-7.600V5zM7.300 9.900l2 2 3.500-3.700" />,
  mesh: <><circle cx="10" cy="4.800" r="2" /><circle cx="4.800" cy="14.200" r="2" /><circle cx="15.200" cy="14.200" r="2" /><path d="M9 6.600 5.800 12.400M11 6.600l3.200 5.800M6.800 14.200h6.400" /></>,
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
  upload: <path d="M10 12.5V3.8M6.5 7 10 3.5 13.5 7M3.5 12v2.5a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V12" />,
  edit: <path d="M4 16l.8-3.4L13 4.4a1.6 1.6 0 0 1 2.3 0l.3.3a1.6 1.6 0 0 1 0 2.3l-8.2 8.2zM11.6 5.8l2.6 2.6" />,
  close: <path d="m5 5 10 10M15 5 5 15" />,
  power: <path d="M10 3v7M6.2 5.4a6.6 6.6 0 1 0 7.6 0" />,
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

export const APPS: Record<AppName, { title: string }> = {
  files: { title: 'Files' },
  monitor: { title: 'System Monitor' },
  editor: { title: 'Text Editor' },
  settings: { title: 'Settings' },
  jobs: { title: 'Scheduled Jobs' },
  services: { title: 'Service Manager' },
  terminal: { title: 'Terminal' },
}

export function AppIcon({ app }: { app: AppName }) {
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
      {app === 'settings' && (
        <g stroke="#fff" strokeWidth="4" strokeLinecap="round">
          <path d="M15 21h34M15 32h34M15 43h34" opacity=".55" />
          <g fill="#fff" stroke="none"><circle cx="40" cy="21" r="5.5" /><circle cx="23" cy="32" r="5.5" /><circle cx="35" cy="43" r="5.5" /></g>
        </g>
      )}
      {app === 'jobs' && (
        <g fill="none" stroke="#2c3440" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="32" cy="32" r="18" /><path d="M32 21v11" /><path d="m32 32 8 5" stroke="#d9622b" />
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

export function ItemIcon({ folder, link }: { folder: boolean; link: boolean }) {
  return (
    <svg className="item-icon" viewBox="0 0 64 56" aria-hidden="true">
      {folder ? (
        <><path d="M6 12a5 5 0 0 1 5-5h13l6 6h23a5 5 0 0 1 5 5v5H6z" fill="#c47a2c" /><rect x="6" y="18" width="52" height="33" rx="5" fill="#eba750" /></>
      ) : (
        <><path d="M15 7a4 4 0 0 1 4-4h18l12 12v34a4 4 0 0 1-4 4H19a4 4 0 0 1-4-4z" fill="#fdfcf8" stroke="#00000026" /><path d="M37 3v9a3 3 0 0 0 3 3h9z" fill="#d9d5ca" /><path d="M22 25h20M22 32h20M22 39h13" stroke="#a9b3ba" strokeWidth="2.6" strokeLinecap="round" /></>
      )}
      {link && <><circle cx="16" cy="44" r="9" fill="#1f6f78" /><path d="M12.5 47.5 19 41M14 40.5h5.5V46" stroke="#fff" strokeWidth="2.2" fill="none" strokeLinecap="round" /></>}
    </svg>
  )
}
