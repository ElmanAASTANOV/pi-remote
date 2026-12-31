/** The services of the system, in words anybody can read. */
import { say } from '../language'
import { blocksOf, partsOf, sinceStart } from './blocks'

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
    'exit-code': say('units.endedWithError', { code }),
    signal: say('units.somethingEndedFromOutside'),
    'core-dump': say('units.itCrashed'),
    timeout: say('units.tookTooLong'),
    watchdog: say('units.stoppedAnswering'),
    'start-limit-hit': say('units.failedAgainAgainSo'),
    'oom-kill': say('units.deviceRanOutMemory'),
    resources: say('units.somethingNeedsWasMissing'),
  }
  return words[result] ?? say('units.itFailed')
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
  [/^sshd?$/, { is: say('units.letsIn'), loss: say('units.piRemoteEveryOther'), wayIn: true }],
  [/^NetworkManager$/, { is: say('units.runsWiFiCable'), loss: say('units.deviceLosesNetwork'), wayIn: true }],
  [/^(wpa_supplicant|wpa_supplicant@.*)$/, { is: say('units.isSignsWiFi'), loss: say('units.deviceLosesWiFi'), wayIn: true }],
  [/^(dhcpcd|systemd-networkd|networking)$/, { is: say('units.isGivesDeviceItsAddress'), loss: say('units.deviceMayLoseNetwork'), wayIn: true }],
  [/^(dbus|dbus-broker)$/, { is: say('units.isLetsProgramsTalkOther'), loss: say('units.mostSystemStopsWorking'), wayIn: true }],
  [/^tailscaled$/, { is: say('units.isRunsTailscale'), loss: say('units.canNoLongerReach'), wayIn: true }],
  [/^systemd-logind$/, { is: say('units.isHandlesWhoSigned'), loss: say('units.signingGetsSlowOr') }],
  [/^systemd-journald$/, { is: say('units.isCollectsLogs'), loss: say('units.deviceWritesNoLogs') }],
  [/^systemd-udevd$/, { is: say('units.isNoticesPluggedDevices'), loss: say('units.deviceDoesNotNotice') }],
  [/^systemd-timesyncd$/, { is: say('units.isSetsClock'), loss: say('units.clockMayGoWrong') }],
  [/^systemd-resolved$/, { is: say('units.isLooksUpNamesWebsites'), loss: say('units.deviceMayNoLonger') }],
  [/^stoker$/, { is: say('units.isRunsYourApps'), loss: say('units.allAppsServiceManager') }],
  [/^cron$/, { is: say('units.isRunsScheduledJobs'), loss: say('units.jobsCronNoLonger') }],
  [/^avahi-daemon$/, { is: say('units.isMakesNameEndingLocalWork'), loss: say('units.mayNoLongerFind') }],
  [/^bluetooth$/, { is: say('units.isRunsBluetooth'), loss: say('units.bluetoothDevicesDisconnect') }],
  [/^docker$/, { is: say('units.isRunsContainers'), loss: say('units.allContainersStop') }],
  [/^(nginx|apache2|caddy|lighttpd)$/, { is: say('units.isServesWebsites'), loss: say('units.websitesDeviceStop') }],
  [/^(smbd|nmbd|nfs-server)$/, { is: say('units.isSharesFilesYourNetwork'), loss: say('units.othersCanNoLonger') }],
  [/^(mariadb|mysql|postgresql.*|redis-server|mosquitto)$/, { is: say('units.isKeepsDataOtherPrograms'), loss: say('units.programsUseFail') }],
  [/^pihole-FTL$/, { is: say('units.isBlocksAdsYourNetwork'), loss: say('units.devicesUseMayLose') }],
  [/^cups/, { is: say('units.isRunsPrinters'), loss: say('units.nobodyCanPrintOver') }],
  [/^(getty|serial-getty)@/, { is: say('units.isSignScreenSerialCable') }],
  [/^pi-remote-names$/, { is: say('units.isGivesOutNamesYouAddedHome'), loss: say('units.nobodyHomeFindsThese') }],
  [/^pi-remote-firewall$/, { is: say('units.isPutsFirewallBackStart'), loss: say('units.allPortsAreOpen') }],
  [/^(apt-daily|apt-daily-upgrade|unattended-upgrades)$/, { is: say('units.isGetsUpdatesSystem') }],
]
export const knownFor = (name: string): Known | null => KNOWN.find(([is]) => is.test(name))?.[1] ?? null

/** What to read before a change. Null when it does no harm. */
export function dangerOf(unit: Unit, what: UnitAction): { title: string; points: string[]; button: string } | null {
  const known = knownFor(unit.name)
  const loss = known?.loss ? [known.loss] : [say('units.whateverNeedsNoLonger')]
  const back = known?.wayIn ? [say('units.ifCanNoLonger')] : []
  if (what === 'stop') return { title: say('units.stop', { name: unit.name }), button: say('units.stopIt'), points: [...loss, ...(unit.boot === 'on' ? [say('units.startsAgainWithNext')] : []), ...back] }
  if (what === 'kill') return { title: say('units.forceQuit', { name: unit.name }), button: say('units.forceQuit2'), points: [say('units.getsNoTimeSave'), ...loss, ...back] }
  if (what === 'off') {
    return {
      title: say('units.keepOffAfterRestart', { name: unit.name }),
      button: say('units.turnOff'),
      points: [
        say('units.runsNowButNo'),
        say('units.afterNextRestart', { loss: loss[0]! }),
        ...(known?.wayIn ? [say('units.nothingTakesBackBy')] : []),
      ],
    }
  }
  if (what === 'restart' && known?.wayIn) return { title: say('units.restart', { name: unit.name }), button: say('units.restartIt'), points: [say('units.connectionMayBreakFew'), ...back] }
  return null
}
