/** The questions of the desktop app, but a thumb slips more easily: what does harm says what it costs, waits ten seconds, and then asks for the owner. */
import { say } from '../../src/language'
import { askToEmpty as emptyTrash } from '../../src/actions'
import { askToDelete as deleteBackup } from '../../src/backup'
import { askToTurnOff, useBluetooth } from '../../src/bluetooth'
import * as firewall from '../../src/firewall'
import { guard, THINK } from '../../src/guard'
import { askToEnd as endProcess } from '../../src/monitor'
import { askForAdmin as changeRights } from '../../src/people'
import * as power from '../../src/power'
import { doorsIn } from '../../src/probe/firewall'
import { FLUE } from '../../src/probe/flue'
import type { Process } from '../../src/probe/monitor'
import { titleOf, type Service } from '../../src/probe/services'
import { isForeign, type Vpn } from '../../src/probe/vpn'
import { askToDelete as deleteService, change, useServices } from '../../src/services'
import { askForAdmin, isActive, isHarmless, losses, useApp, type Answer } from '../../src/store'
import * as tunnel from '../../src/tunnel'
import * as vpn from '../../src/vpn'
import * as wifi from '../../src/wifi'
import { clearLayers } from './layers'
import { goHome } from './nav'
import { sure, type Cost, type Grave } from './sure'
import { useShells } from './Terminal'

const host = () => useApp.getState().info?.host ?? say('careful.theDevice')

/** Runs what may ask something, and puts a pause before the answers that `does` names. */
const slow = <A extends unknown[]>(run: (...with_: A) => unknown, does = (a: Answer) => !isHarmless(a)) => (...with_: A) => {
  const before = useApp.getState().question
  void run(...with_)
  const { question: q } = useApp.getState()
  if (q && q !== before) useApp.setState({ question: { ...q, answers: q.answers.map((a) => (does(a) ? { ...a, wait: THINK } : a)) } })
}

/** Runs what may ask something, and asks it in the hard way. What only tells you something stays as it is. */
const hard = <A extends unknown[]>(run: (...with_: A) => unknown, more: (question: string, ...with_: A) => Partial<Grave> & Pick<Grave, 'icon' | 'keep'>, does = (a: Answer) => !isHarmless(a)) => (...with_: A) => {
  const before = useApp.getState().question
  void run(...with_)
  const { question: q } = useApp.getState()
  const yes = q !== before && q?.answers.find(does)
  if (!q || !yes) return
  useApp.setState({ question: null })
  const { icon, ...rest } = more(q.text, ...with_)
  void sure({ icon, title: q.title, button: yes.label, costs: [{ icon: 'warning', title: q.text }], ...rest }).then((is) => { if (is) yes.run?.() })
}

// ---- the whole device

function whatStops(): Cost[] {
  const { uploads } = useApp.getState()
  const running = useServices.getState().list?.services.filter((s) => s.phase === 'running').length ?? 0
  const shells = useShells.getState().all.length
  return [
    ...(running ? [{ icon: 'heart' as const, title: say('careful.servicesStop', { n: running }), note: say('careful.nobodyReachesThemMeanwhile') }] : [{ icon: 'program' as const, title: say('careful.allProgramsStop') }]),
    ...(shells ? [{ icon: 'log' as const, title: say('careful.terminalsEnd', { n: shells }), note: say('careful.withAllRuns') }] : []),
    ...(uploads.some(isActive) ? [{ icon: 'upload' as const, title: say('careful.whatWayStops'), note: say('careful.nothingKept') }] : []),
  ]
}
export const askToRestart = hard(power.askToRestart, () => ({ icon: 'refresh', keep: say('flue.notNow'), costs: whatStops(), helps: { title: say('careful.comesBackByItself'), note: say('careful.usuallyAnswersAgainMinute', { host: host() }) } }))
export const askToShutDown = hard(power.askToShutDown, () => {
  const { files, copies } = losses(useApp.getState())
  const lost = files ? say('careful.loseChanges', { files }) : copies ? say('careful.whatBeingCopiedStops') : null
  return { icon: 'power', keep: say('careful.leaveItOn'), hold: true, costs: [{ icon: 'person', title: say('careful.onlyHandStartsAgain'), note: say('careful.somebodyHasUnplugPlug') }, ...whatStops(), ...(lost ? [{ icon: 'warning' as const, title: lost }] : [])] }
})

// ---- its connections

export async function askToTurnWifiOff() {
  const { network } = useApp.getState().info ?? {}
  const cable = network?.cards.some((c) => c.kind === 'cable' && c.up && c.ipv4.length > 0)
  const through = vpn.useVpn.getState().vpns?.all.find((v) => v.via)
  const name = wifi.useWifi.getState().wifi?.active?.name ?? network?.wifi?.name
  if (await sure({
    icon: 'wifi', title: say('careful.turnOffWiFi'), keep: say('careful.keepWiFi'), button: say('bluetooth.turnOff'), hold: true,
    costs: [
      cable ? { icon: 'cable', title: name ? say('careful.leaves', { host: host(), network: name }) : say('careful.leavesIts', { host: host() }), note: say('careful.hasCableCanOnly') }
        : { icon: 'phone', title: say('careful.youLose', { host: host() }), note: through ? say('careful.throughWiFi', { name: through.name }) : say('careful.overWiFi') },
      { icon: 'network', title: say('careful.allUsesNetworkStops'), note: say('careful.servicesAddressesSharedFolders') },
    ],
    helps: { title: say('careful.comesBackByItself'), note: say('careful.deviceTurnsWiFi') },
  })) await wifi.turnOff()
}

export const askToTurnBluetoothOff = hard(askToTurnOff, () => {
  const used = useBluetooth.getState().bluetooth?.devices.filter((d) => d.connected) ?? []
  return { icon: 'bluetooth', keep: say('careful.keepItOn'), costs: [{ icon: 'headphones', title: say('careful.disconnects', { n: used.length }), note: used.map((d) => d.name).join(', ') }, { icon: 'refresh', title: say('careful.staysOff'), note: say('careful.alsoAfterRestartDevice') }] }
})

export async function askToTurnFirewallOff() {
  const f = firewall.useFirewall.getState().firewall
  if (!f) return
  const doors = doorsIn(f)
  const closed = doors.filter((d) => !d.open.length)
  if (await sure({
    icon: 'shield', title: say('firewall.turnOffFirewall'), keep: say('careful.keepItOn'), button: say('bluetooth.turnOff'),
    costs: [
      { icon: 'network', title: doors.length ? say('careful.allPortsAreOpen', { n: doors.length }) : say('careful.everyPortOpen'), note: say('careful.everybodyWhoGetsAs') },
      ...(closed.length ? [{ icon: 'lock' as const, title: say('careful.alsoClosed', { n: closed.length }), note: closed.map((d) => d.port).slice(0, 6).join(', ') }] : []),
    ],
    helps: { title: say('careful.choicesStay'), note: say('careful.theyCountAgainAs') },
  }) && await askForAdmin()) await firewall.stop()
}

/** Connecting is harmless. The device itself says no to losing the way that this phone comes in. */
export async function switchVpn(v: Vpn, on: boolean) {
  if (on) return vpn.connect(v)
  if (v.via || isForeign(v)) return void vpn.disconnect(v)
  if (await sure({
    icon: 'vpn', title: say('careful.disconnect', { name: v.name }), keep: say('careful.keepConnected'), button: say('careful.disconnect2'),
    costs: [
      v.kind === 'tailscale' || v.kind === 'zerotier' ? { icon: 'phone', title: say('careful.noWayFromOutside'), note: say('careful.reachOnlyHomeThen', { host: host() }) } : { icon: 'network', title: v.all ? say('careful.internetSeesOwnAddress') : say('careful.networkOutReach'), note: v.all ? say('careful.allDeviceSendsGoes') : say('careful.untilConnectAgain') },
      ...(v.addresses[0] ? [{ icon: 'tag' as const, title: say('careful.oneAddressStops'), note: v.addresses[0] }] : []),
    ],
    helps: { title: say('careful.comesBackByItself'), note: say('careful.ifPhoneCantReach') },
  })) await vpn.disconnect(v)
}
export const askToRemoveName = slow(tunnel.askToRemoveName)
export const askToRemoveTunnel = slow(tunnel.askToRemoveTunnel)
export const askToRemoveVpn = hard(vpn.askToRemove, () => ({ icon: 'trash', keep: say('services.keepIt') }))

/** Only the network in use says "Forget it": without it, the phone may no longer reach the device. */
export const askToForgetWifi = hard(wifi.askToForget, () => ({ icon: 'wifi', keep: say('services.keepIt'), hold: true }), (a) => a.is === 'forget')
const stays = (a: Answer) => a.is === 'stay'
export const joinSaved = slow(wifi.joinSaved, stays)
export const chooseNetwork = slow(wifi.chooseNetwork, stays)

const doors = () => ({ icon: 'network', keep: say('careful.keepClosed') }) as const
export const letIn = hard(firewall.careful, doors)
export const flipPort = hard(firewall.flipPort, doors)
export const setFresh = hard(firewall.setFresh, doors)

// ---- programs, people and files

export async function askToStopService(s: Service) {
  // Flue has a question of its own, with the same pause.
  if (s.phase !== 'running' || s.name === FLUE) return void change(s, 'stop')
  if (await sure({
    icon: 'stop', title: say('careful.stop', { titleOf: titleOf(s) }), keep: say('careful.letRun'), button: say('flue.stopIt'),
    costs: [
      s.ports.length ? { icon: 'network', title: say('careful.nobodyReachesAnyMore'), note: say('careful.atPort', { value: s.ports.join(', ') }) } : { icon: 'program', title: say('careful.doesNothingAnyMore') },
      { icon: 'power', title: say('careful.staysOff'), note: s.autostart ? say('careful.untilStartOrDevice') : say('careful.untilStart') },
    ],
  })) await change(s, 'stop')
}

/** What root runs has a question of its own, with the same pause. */
export function askToEndProcess(p: Process, withAll = false) {
  const root = useApp.getState().info?.user !== 'root' && p.user === 'root'
  if (!root && p.kind !== 'link') return hard(endProcess, () => ({
    icon: 'stop', keep: say('careful.letRun'), button: say('monitor.endIt'),
    costs: [{ icon: 'program', title: say('careful.itStops'), note: say('careful.maySaveWorkFirst') }, ...(p.service ? [{ icon: 'refresh' as const, title: say('careful.mayComeBack'), note: say('careful.partSystemCanStart', { name: p.service.name }) }] : [])],
  }), (a) => a.is === 'quit')(p, withAll)
  const before = useApp.getState().question
  endProcess(p, withAll)
  const { question: q } = useApp.getState()
  const quit = q !== before && q?.answers.find((a) => a.is === 'quit')
  if (!quit) return
  useApp.setState({ question: null })
  quit.run?.()
}
export const askToEmpty = hard(emptyTrash, () => ({ icon: 'trash', keep: say('careful.keepThem'), costs: [{ icon: 'file', title: say('careful.cantUndo'), note: say('careful.noAppBringsThem') }] }))
export const askToDeleteBackup = hard(deleteBackup, () => ({ icon: 'backup', keep: say('services.keepIt') }))
export const askToDeleteService = slow(deleteService)
export const changeAdmin = hard(changeRights, () => ({ icon: 'people', keep: say('flue.notNow') }))

export const sureOfSpeed = (mhz: number) => guard({
  title: say('careful.restartWithMhz', { mhz }), button: say('power.restart2'),
  points: [say('careful.allProgramsDeviceStop'), say('careful.ifHangsNewSpeed')],
})

// Only the home screen shows that the device restarts, and when it is back.
useApp.subscribe((now, before) => { if (now.away && !before.away) { goHome(); clearLayers() } })
