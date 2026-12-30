/** The services of the system, in words anybody can read. */
import { blocksOf, partsOf, sinceStart } from './blocks'
import { COMPUTER } from '../system'

export type UnitState = 'running' | 'done' | 'starting' | 'failed' | 'stopped'
export type Boot = 'on' | 'off' | 'fixed' | 'blocked'
export type UnitAction = 'start' | 'stop' | 'restart' | 'on' | 'off' | 'kill'

export interface Unit {
  /** With its ending, such as ssh.service. */
  id: string
  name: string
  title: string
  state: UnitState
  boot: Boot
  pid: number | null
  memory: number | null
  restarts: number
  /** Since when it runs, in milliseconds since 1970. */
  since: number | null
  /** Why it failed, in words. */
  why: string | null
  file: string | null
  user: string
  /** Something else starts it, such as a timer. */
  startedBy: string | null
  /** Somebody added it. It did not come with the system. */
  added: boolean
}

const STATES: Record<string, UnitState> = { active: 'running', reloading: 'running', activating: 'starting', deactivating: 'starting', failed: 'failed' }
const bootOf = (file: string): Boot => (file.startsWith('enabled') ? 'on' : file === 'disabled' ? 'off' : file.startsWith('masked') ? 'blocked' : 'fixed')

function reason(result: string, code: string): string {
  const words: Record<string, string> = {
    'exit-code': `It ended with error ${code}`,
    signal: 'Something ended it from outside',
    'core-dump': 'It crashed',
    timeout: 'It took too long',
    watchdog: 'It stopped answering',
    'start-limit-hit': 'It failed again and again, so the system gave up',
    'oom-kill': 'The device ran out of memory',
    resources: 'Something it needs was missing',
  }
  return words[result] ?? 'It failed'
}

export function readUnits(text: string, now: number): Unit[] {
  const parts = partsOf(text)
  const up = parseFloat(parts.up ?? '0')
  const units = new Map<string, Unit>()
  for (const b of blocksOf(parts.units)) {
    const id = b.Id ?? ''
    if (!id.endsWith('.service') || b.LoadState === 'not-found') continue
    const state = STATES[b.ActiveState ?? ''] ?? 'stopped'
    const on = state === 'running'
    units.set(id, {
      id,
      name: id.slice(0, -8),
      title: b.Description && b.Description !== id ? b.Description : id.slice(0, -8),
      state: on && b.SubState === 'exited' ? 'done' : state,
      boot: bootOf(b.UnitFileState ?? ''),
      pid: Number(b.MainPID) || null,
      memory: /^\d+$/.test(b.MemoryCurrent ?? '') && Number(b.MemoryCurrent) < 2 ** 50 ? Number(b.MemoryCurrent) : null,
      restarts: Number(b.NRestarts) || 0,
      since: on ? sinceStart(b.ActiveEnterTimestampMonotonic, up, now) : null,
      why: state === 'failed' ? reason(b.Result ?? '', b.ExecMainStatus ?? '') : null,
      file: b.FragmentPath || null,
      user: b.User || 'root',
      startedBy: b.TriggeredBy?.split(' ')[0] || null,
      added: (b.FragmentPath ?? '').startsWith('/etc/systemd/system/'),
    })
  }
  // Those that systemd has not loaded, since nothing asked for them.
  for (const line of (parts.files ?? '').split('\n')) {
    const [id = '', file = ''] = line.trim().split(/\s+/)
    if (!id.endsWith('.service') || id.endsWith('@.service') || file === 'alias' || units.has(id)) continue
    units.set(id, { id, name: id.slice(0, -8), title: id.slice(0, -8), state: 'stopped', boot: bootOf(file), pid: null, memory: null, restarts: 0, since: null, why: null, file: null, user: 'root', startedBy: null, added: false })
  }
  return [...units.values()].sort((a, b) => a.name.localeCompare(b.name))
}

// ---- what it is for, and what stops with it ----

interface Known { is: string; /** What no longer works without it. */ loss?: string; /** Without it, this Mac may lose the device. */ wayIn?: true }
const KNOWN: [RegExp, Known][] = [
  [/^sshd?$/, { is: `Lets this ${COMPUTER} in`, loss: 'Pi Remote and every other SSH program can no longer reach the device.', wayIn: true }],
  [/^NetworkManager$/, { is: 'Runs Wi-Fi and cable', loss: 'The device loses its network.', wayIn: true }],
  [/^(wpa_supplicant|wpa_supplicant@.*)$/, { is: 'Signs in to Wi-Fi', loss: 'The device loses Wi-Fi.', wayIn: true }],
  [/^(dhcpcd|systemd-networkd|networking)$/, { is: 'Gives the device its address', loss: 'The device may lose its network.', wayIn: true }],
  [/^(dbus|dbus-broker)$/, { is: 'Lets programs talk to each other', loss: 'Most of the system stops working until the device restarts.', wayIn: true }],
  [/^tailscaled$/, { is: 'Runs Tailscale', loss: 'You can no longer reach the device over Tailscale.', wayIn: true }],
  [/^systemd-logind$/, { is: 'Handles who is signed in', loss: 'Signing in gets slow or fails.' }],
  [/^systemd-journald$/, { is: 'Collects the logs', loss: 'The device writes no logs.' }],
  [/^systemd-udevd$/, { is: 'Notices plugged-in devices', loss: 'The device does not notice new USB devices.' }],
  [/^systemd-timesyncd$/, { is: 'Sets the clock', loss: 'The clock may go wrong.' }],
  [/^systemd-resolved$/, { is: 'Looks up names of websites', loss: 'The device may no longer find websites.' }],
  [/^stoker$/, { is: 'Runs your apps', loss: 'All your apps in Service Manager stop.' }],
  [/^cron$/, { is: 'Runs scheduled jobs', loss: 'Jobs in cron no longer run.' }],
  [/^avahi-daemon$/, { is: 'Makes the name ending in .local work', loss: `This ${COMPUTER} may no longer find the device by its .local name.` }],
  [/^bluetooth$/, { is: 'Runs Bluetooth', loss: 'Bluetooth devices disconnect.' }],
  [/^docker$/, { is: 'Runs containers', loss: 'All containers stop.' }],
  [/^(nginx|apache2|caddy|lighttpd)$/, { is: 'Serves websites', loss: 'Websites on this device stop.' }],
  [/^(smbd|nmbd|nfs-server)$/, { is: 'Shares files in your network', loss: 'Others can no longer open the shared files.' }],
  [/^(mariadb|mysql|postgresql.*|redis-server|mosquitto)$/, { is: 'Keeps data for other programs', loss: 'Programs that use it fail.' }],
  [/^pihole-FTL$/, { is: 'Blocks ads in your network', loss: 'Devices that use it may lose the internet.' }],
  [/^cups/, { is: 'Runs printers', loss: 'Nobody can print over this device.' }],
  [/^(getty|serial-getty)@/, { is: 'Sign-in on a screen or serial cable' }],
  [/^pi-remote-names$/, { is: 'Gives out the names you added at home', loss: 'Nobody at home finds these names any more.' }],
  [/^pi-remote-firewall$/, { is: 'Puts the firewall back at each start', loss: 'All ports are open after the next start.' }],
  [/^(apt-daily|apt-daily-upgrade|unattended-upgrades)$/, { is: 'Gets updates for the system' }],
]
export const knownFor = (name: string): Known | null => KNOWN.find(([is]) => is.test(name))?.[1] ?? null

/** What to read before a change. Null when it does no harm. */
export function dangerOf(unit: Unit, what: UnitAction): { title: string; points: string[]; button: string } | null {
  const known = knownFor(unit.name)
  const loss = known?.loss ? [known.loss] : ['Whatever needs it no longer works.']
  const back = known?.wayIn ? [`If this ${COMPUTER} can no longer reach the device, the device takes the change back after 30 seconds.`] : []
  if (what === 'stop') return { title: `Stop ${unit.name}?`, button: 'Stop it', points: [...loss, ...(unit.boot === 'on' ? ['It starts again with the next restart of the device.'] : []), ...back] }
  if (what === 'kill') return { title: `Force ${unit.name} to quit?`, button: 'Force quit', points: ['It gets no time to save its work, so files may break.', ...loss, ...back] }
  if (what === 'off') {
    return {
      title: `Keep ${unit.name} off after a restart?`,
      button: 'Turn it off',
      points: [
        'It runs on for now, but no longer starts with the device.',
        `After the next restart: ${loss[0]!}`,
        ...(known?.wayIn ? ['Nothing takes this back by itself. After a restart, you may need a screen and a keyboard on the device.'] : []),
      ],
    }
  }
  if (what === 'restart' && known?.wayIn) return { title: `Restart ${unit.name}?`, button: 'Restart it', points: ['The connection may break for a few seconds.', ...back] }
  return null
}
