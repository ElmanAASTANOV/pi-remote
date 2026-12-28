import { beforeEach, expect, test, vi } from 'vitest'
import { useApp } from '../../src/store'
import { useWifi } from '../../src/wifi'
import { askToForgetWifi, askToRemoveVpn, askToRestart, askToShutDown, askToTurnBluetoothOff, joinSaved } from './careful'

vi.hoisted(() => { for (const name of ['localStorage', 'sessionStorage']) Object.assign(globalThis, { [name]: { getItem: () => null, setItem: () => {} } }) })
vi.mock('../../src/backend', async (real) => ({ ...(await real<object>()) }))
const waits = () => Object.fromEntries((useApp.getState().question?.answers ?? []).map((a) => [a.label, a.wait ?? 0]))
beforeEach(() => useApp.setState({ question: null }))

test('what cuts the device off waits, and going back never does', () => {
  askToRestart()
  expect(waits()).toEqual({ Cancel: 0, Restart: 10 })
  askToShutDown()
  expect(waits()).toEqual({ Cancel: 0, 'Shut down': 10 })
})

test('only the Wi-Fi in use takes a pause', () => {
  const net = (name: string) => ({ id: name, name }) as never
  useWifi.setState({ wifi: { active: { name: 'Home' } } as never })
  askToForgetWifi(net('Home'))
  expect(waits()).toEqual({ Cancel: 0, 'Forget it': 10 })
  askToForgetWifi(net('Old'))
  expect(waits()).toEqual({ Cancel: 0, Forget: 0 })
  joinSaved(net('Old'))
  expect(waits()).toEqual({ Cancel: 0, Join: 0, 'Join and stay in any case': 10 })
})

test('removing a VPN waits, and the one the phone comes in through stays', () => {
  const vpn = { id: 'nm:1', name: 'Berlin', kind: 'wireguard', state: 'on', via: false }
  askToRemoveVpn(vpn as never)
  expect(waits()).toEqual({ Cancel: 0, Remove: 10 })
  askToRemoveVpn({ ...vpn, via: true } as never)
  expect(waits()).toEqual({ OK: 0 })
})

test('a question that was open before stays as it is', () => {
  const question = { title: 'Other', text: '', answers: [{ label: 'Delete' }] }
  useApp.setState({ question })
  askToTurnBluetoothOff() // asks nothing, since nothing is connected
  expect(useApp.getState().question).toBe(question)
})
