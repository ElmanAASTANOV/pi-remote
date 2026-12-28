/** The questions of the desktop app, but a thumb slips more easily: what does harm waits ten seconds here, and then asks for the owner. */
import { askToDelete as deleteBackup } from '../../src/backup'
import { askToTurnOff } from '../../src/bluetooth'
import * as firewall from '../../src/firewall'
import { guard, THINK } from '../../src/guard'
import { askForAdmin } from '../../src/people'
import * as power from '../../src/power'
import { askToDelete as deleteService } from '../../src/services'
import { useApp } from '../../src/store'
import * as vpn from '../../src/vpn'
import * as wifi from '../../src/wifi'
import { showTab } from './nav'

export const harmless = (label: string) => ['Cancel', 'Go back', 'Keep', 'Not now', 'OK'].includes(label)

/** Runs what may ask something, and puts a pause before the answers that `does` names. */
const slow = <A extends unknown[]>(run: (...with_: A) => unknown, does = (label: string) => !harmless(label)) => (...with_: A) => {
  const before = useApp.getState().question
  void run(...with_)
  const { question: q } = useApp.getState()
  if (q && q !== before) useApp.setState({ question: { ...q, answers: q.answers.map((a) => (does(a.label) ? { ...a, wait: THINK } : a)) } })
}

export const askToRestart = slow(power.askToRestart)
export const askToShutDown = slow(power.askToShutDown)
export const askToTurnBluetoothOff = slow(askToTurnOff)
export const askToDeleteBackup = slow(deleteBackup)
export const askToDeleteService = slow(deleteService)
export const changeAdmin = slow(askForAdmin)
export const askToRemoveVpn = slow(vpn.askToRemove)
export const letIn = slow(firewall.careful)
export const flipPort = slow(firewall.flipPort)
export const setFresh = slow(firewall.setFresh)
/** Only the network in use says "Forget it": without it, the phone may no longer reach the device. */
export const askToForgetWifi = slow(wifi.askToForget, (label) => label === 'Forget it')
const stays = (label: string) => label === 'Join and stay in any case'
export const joinSaved = slow(wifi.joinSaved, stays)
export const chooseNetwork = slow(wifi.chooseNetwork, stays)

export const sureOfSpeed = (mhz: number) => guard({
  title: `Restart with ${mhz} MHz?`, button: 'Restart',
  points: ['All programs on the device stop, also those in the Terminal.', 'If it hangs at the new speed, somebody has to unplug it and plug it in again.'],
})

// Only Home shows that the device restarts, and when it is back.
useApp.subscribe((now, before) => { if (now.away && !before.away) showTab('home') })
