import { beforeEach, expect, test, vi } from 'vitest'
import { useApp } from '../../src/store'
import { useWifi } from '../../src/wifi'
import { askToForgetWifi, askToRemoveVpn, askToRestart, askToShutDown, askToTurnBluetoothOff, askToTurnWifiOff, flipPort, joinSaved } from './careful'
import { useFirewall } from '../../src/firewall'
import { useSure } from './sure'

vi.hoisted(() => { for (const name of ['localStorage', 'sessionStorage']) Object.assign(globalThis, { [name]: { getItem: () => null, setItem: () => {} } }) })
vi.mock('../../src/backend', async (real) => ({ ...(await real<object>()) }))
const waits = () => Object.fromEntries((useApp.getState().question?.answers ?? []).map((a) => [a.label, a.wait ?? 0]))
/** The hard question that is open: its buttons, and if it wants a long press. */
const hard = () => { const { asked: a } = useSure.getState(); return a && [a.keep, a.button, !!a.hold] }
beforeEach(() => { useApp.setState({ question: null }); useSure.setState({ asked: null }) })

test('what cuts the device off is hard to do', () => {
  askToRestart()
  expect(hard()).toEqual(['Not now', 'Restart', false])
  askToShutDown()
  expect(hard()).toEqual(['Leave it on', 'Shut down', true])
  void askToTurnWifiOff()
  expect(hard()).toEqual(['Keep Wi-Fi on', 'Turn off', true])
  expect(useSure.getState().asked!.helps!.note).toContain('60 seconds')
  expect(useApp.getState().question).toBeNull()
})

test('it runs only after a yes, and only once', async () => {
  const run = vi.fn()
  useFirewall.setState({ firewall: { apps: [{ title: 'Shop', doors: [{ port: 80, open: [], fixed: [], out: [] }] }], own: [] } as never })
  flipPort(80, 'internet', true)
  expect(useSure.getState().asked!.title).toBe('Let the internet in at port 80?')
  const { asked } = useSure.getState()
  useSure.setState({ asked: { ...asked!, answer: (yes) => { run(yes); asked!.answer(yes) } } })
  useSure.getState().asked!.answer(false)
  await Promise.resolve()
  expect(run).toHaveBeenCalledExactlyOnceWith(false)
  expect(useSure.getState().asked).toBeNull()
  expect(useFirewall.getState().firewall!.apps[0]!.doors[0]!.open).toEqual([])
})

test('only the Wi-Fi in use takes a pause', () => {
  const net = (name: string) => ({ id: name, name }) as never
  useWifi.setState({ wifi: { active: { name: 'Home' } } as never })
  askToForgetWifi(net('Home'))
  expect(hard()).toEqual(['Keep it', 'Forget it', true])
  useSure.setState({ asked: null })
  askToForgetWifi(net('Old'))
  expect(hard()).toBeNull()
  expect(waits()).toEqual({ Cancel: 0, Forget: 0 })
  joinSaved(net('Old'))
  expect(waits()).toEqual({ Cancel: 0, Join: 0, 'Join and stay in any case': 10 })
})

test('removing a VPN waits, and the one the phone comes in through stays', () => {
  const vpn = { id: 'nm:1', name: 'Berlin', kind: 'wireguard', state: 'on', via: false }
  askToRemoveVpn(vpn as never)
  expect(hard()).toEqual(['Keep it', 'Remove', false])
  useSure.setState({ asked: null })
  askToRemoveVpn({ ...vpn, via: true } as never)
  expect(hard()).toBeNull()
  expect(waits()).toEqual({ OK: 0 })
})

test('a question that was open before stays as it is', () => {
  const question = { title: 'Other', text: '', answers: [{ label: 'Delete' }] }
  useApp.setState({ question })
  askToTurnBluetoothOff() // asks nothing, since nothing is connected
  expect(useApp.getState().question).toBe(question)
  expect(hard()).toBeNull()
})
