/** The questions of the desktop app, but a thumb slips more easily: what does harm says what it costs, waits ten seconds, and then asks for the owner. */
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
import { askForAdmin, isActive, losses, useApp } from '../../src/store'
import * as vpn from '../../src/vpn'
import * as wifi from '../../src/wifi'
import { clearLayers } from './layers'
import { goHome } from './nav'
import { sure, type Cost, type Grave } from './sure'
import { useShells } from './Terminal'

export const harmless = (label: string) => ['Cancel', 'Go back', 'Keep', 'Not now', 'OK'].includes(label)
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const host = () => useApp.getState().info?.host ?? 'the device'

/** Runs what may ask something, and puts a pause before the answers that `does` names. */
const slow = <A extends unknown[]>(run: (...with_: A) => unknown, does = (label: string) => !harmless(label)) => (...with_: A) => {
  const before = useApp.getState().question
  void run(...with_)
  const { question: q } = useApp.getState()
  if (q && q !== before) useApp.setState({ question: { ...q, answers: q.answers.map((a) => (does(a.label) ? { ...a, wait: THINK } : a)) } })
}

/** Runs what may ask something, and asks it in the hard way. What only tells you something stays as it is. */
const hard = <A extends unknown[]>(run: (...with_: A) => unknown, more: (question: string, ...with_: A) => Partial<Grave> & Pick<Grave, 'icon' | 'keep'>, does = (label: string) => !harmless(label)) => (...with_: A) => {
  const before = useApp.getState().question
  void run(...with_)
  const { question: q } = useApp.getState()
  const yes = q !== before && q?.answers.find((a) => does(a.label))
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
    ...(running ? [{ icon: 'heart' as const, title: `${count(running, 'service')} ${running === 1 ? 'stops' : 'stop'}`, note: 'Nobody reaches them meanwhile' }] : [{ icon: 'program' as const, title: 'All programs on it stop' }]),
    ...(shells ? [{ icon: 'log' as const, title: `Your ${shells === 1 ? 'terminal ends' : `${shells} terminals end`}`, note: 'With all that runs in it' }] : []),
    ...(uploads.some(isActive) ? [{ icon: 'upload' as const, title: 'What is on its way stops', note: 'Nothing of it is kept' }] : []),
  ]
}
export const askToRestart = hard(power.askToRestart, () => ({ icon: 'refresh', keep: 'Not now', costs: whatStops(), helps: { title: 'It comes back by itself', note: `${host()} usually answers again in a minute or two` } }))
export const askToShutDown = hard(power.askToShutDown, () => {
  const lost = losses(useApp.getState())
  return { icon: 'power', keep: 'Leave it on', hold: true, costs: [{ icon: 'person', title: 'Only a hand starts it again', note: 'Somebody has to unplug it and plug it in anew' }, ...whatStops(), ...(lost.length ? [{ icon: 'warning' as const, title: `${lost[0]![0]!.toUpperCase()}${lost[0]!.slice(1)}` }] : [])] }
})

// ---- its connections

export async function askToTurnWifiOff() {
  const { network } = useApp.getState().info ?? {}
  const cable = network?.cards.some((c) => c.kind === 'cable' && c.up && c.ipv4.length > 0)
  const through = vpn.useVpn.getState().vpns?.all.find((v) => v.via)
  const name = wifi.useWifi.getState().wifi?.active?.name ?? network?.wifi?.name
  if (await sure({
    icon: 'wifi', title: 'Turn off Wi-Fi?', keep: 'Keep Wi-Fi on', button: 'Turn off', hold: true,
    costs: [
      cable ? { icon: 'cable', title: `${host()} leaves ${name ?? 'its network'}`, note: 'It has a cable, and you can only reach it over that then' }
        : { icon: 'phone', title: `You lose ${host()}`, note: `${through ? `This phone comes in through ${through.name}, and that needs this Wi-Fi` : 'This phone reaches it over this Wi-Fi'}, and no cable is in` },
      { icon: 'network', title: 'All that uses the network stops', note: 'Its services, addresses and shared folders' },
    ],
    helps: { title: 'It comes back by itself', note: 'The device turns Wi-Fi on again after 60 seconds if this phone can’t reach it' },
  })) await wifi.turnOff()
}

export const askToTurnBluetoothOff = hard(askToTurnOff, () => {
  const used = useBluetooth.getState().bluetooth?.devices.filter((d) => d.connected) ?? []
  return { icon: 'bluetooth', keep: 'Keep it on', costs: [{ icon: 'headphones', title: `${count(used.length, 'device')} ${used.length === 1 ? 'disconnects' : 'disconnect'}`, note: used.map((d) => d.name).join(', ') }, { icon: 'refresh', title: 'It stays off', note: 'Also after a restart of the device' }] }
})

export async function askToTurnFirewallOff() {
  const f = firewall.useFirewall.getState().firewall
  if (!f) return
  const doors = doorsIn(f)
  const closed = doors.filter((d) => !d.open.length)
  if (await sure({
    icon: 'shield', title: 'Turn off the firewall?', keep: 'Keep it on', button: 'Turn off',
    costs: [
      { icon: 'network', title: doors.length ? `All ${doors.length} ports are open` : 'Every port is open', note: 'To everybody who gets as far as the device' },
      ...(closed.length ? [{ icon: 'lock' as const, title: `Also the ${closed.length === 1 ? 'one' : closed.length} you closed`, note: closed.map((d) => d.port).slice(0, 6).join(', ') }] : []),
    ],
    helps: { title: 'Your choices stay', note: 'They count again as soon as you turn it on' },
  }) && await askForAdmin()) await firewall.stop()
}

/** Connecting is harmless. The device itself says no to losing the way that this phone comes in. */
export async function switchVpn(v: Vpn, on: boolean) {
  if (on) return vpn.connect(v)
  if (v.via || isForeign(v)) return void vpn.disconnect(v)
  if (await sure({
    icon: 'vpn', title: `Disconnect ${v.name}?`, keep: 'Keep it connected', button: 'Disconnect',
    costs: [
      v.kind === 'tailscale' || v.kind === 'zerotier' ? { icon: 'phone', title: 'No way in from outside', note: `You reach ${host()} only at home then` } : { icon: 'network', title: v.all ? 'The internet sees your own address' : 'Its network is out of reach', note: v.all ? 'All that the device sends goes out without the VPN' : 'Until you connect it again' },
      ...(v.addresses[0] ? [{ icon: 'tag' as const, title: 'One address stops', note: v.addresses[0] }] : []),
    ],
    helps: { title: 'It comes back by itself', note: 'If this phone can’t reach the device within a minute' },
  })) await vpn.disconnect(v)
}
export const askToRemoveVpn = hard(vpn.askToRemove, () => ({ icon: 'trash', keep: 'Keep it' }))

/** Only the network in use says "Forget it": without it, the phone may no longer reach the device. */
export const askToForgetWifi = hard(wifi.askToForget, () => ({ icon: 'wifi', keep: 'Keep it', hold: true }), (label) => label === 'Forget it')
const stays = (label: string) => label === 'Join and stay in any case'
export const joinSaved = slow(wifi.joinSaved, stays)
export const chooseNetwork = slow(wifi.chooseNetwork, stays)

const doors = () => ({ icon: 'network', keep: 'Keep it closed' }) as const
export const letIn = hard(firewall.careful, doors)
export const flipPort = hard(firewall.flipPort, doors)
export const setFresh = hard(firewall.setFresh, doors)

// ---- programs, people and files

export async function askToStopService(s: Service) {
  // Flue has a question of its own, with the same pause.
  if (s.phase !== 'running' || s.name === FLUE) return void change(s, 'stop')
  if (await sure({
    icon: 'stop', title: `Stop ${titleOf(s)}?`, keep: 'Let it run', button: 'Stop it',
    costs: [
      s.ports.length ? { icon: 'network', title: 'Nobody reaches it any more', note: `At port ${s.ports.join(', ')}` } : { icon: 'program', title: 'It does nothing any more' },
      { icon: 'power', title: 'It stays off', note: s.autostart ? 'Until you start it, or the device starts anew' : 'Until you start it' },
    ],
  })) await change(s, 'stop')
}

/** What root runs has a question of its own, with the same pause. */
export function askToEndProcess(p: Process, withAll = false) {
  const root = useApp.getState().info?.user !== 'root' && p.user === 'root'
  if (!root && p.kind !== 'link') return hard(endProcess, () => ({
    icon: 'stop', keep: 'Let it run', button: 'End it',
    costs: [{ icon: 'program', title: 'It stops', note: 'It may save its work first. If it does not quit, you can force it' }, ...(p.service ? [{ icon: 'refresh' as const, title: 'It may come back', note: `It is part of ${p.service.name}, and the system can start it again` }] : [])],
  }), (label) => label === 'Quit')(p, withAll)
  const before = useApp.getState().question
  endProcess(p, withAll)
  const { question: q } = useApp.getState()
  const quit = q !== before && q?.answers.find((a) => a.label === 'Quit')
  if (!quit) return
  useApp.setState({ question: null })
  quit.run?.()
}
export const askToEmpty = hard(emptyTrash, () => ({ icon: 'trash', keep: 'Keep them', costs: [{ icon: 'file', title: 'You can’t undo this', note: 'No app brings them back' }] }))
export const askToDeleteBackup = hard(deleteBackup, () => ({ icon: 'backup', keep: 'Keep it' }))
export const askToDeleteService = slow(deleteService)
export const changeAdmin = hard(changeRights, () => ({ icon: 'people', keep: 'Not now' }))

export const sureOfSpeed = (mhz: number) => guard({
  title: `Restart with ${mhz} MHz?`, button: 'Restart',
  points: ['All programs on the device stop, also those in the Terminal.', 'If it hangs at the new speed, somebody has to unplug it and plug it in again.'],
})

// Only the home screen shows that the device restarts, and when it is back.
useApp.subscribe((now, before) => { if (now.away && !before.away) { goHome(); clearLayers() } })
