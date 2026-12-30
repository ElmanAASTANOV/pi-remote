import { beforeEach, expect, test, vi } from 'vitest'
import type { SshError, Target } from './backend'

/** Stands in for a device where only root may search, and sudo wants a password. */
const pi = vi.hoisted(() => {
  const memory = new Map<string, string>()
  for (const store of ['localStorage', 'sessionStorage']) vi.stubGlobal(store, { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => memory.set(k, v), removeItem: (k: string) => memory.delete(k) })
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {} }))
  return { password: false, found: false, asked: [] as string[] }
})
vi.mock('./backend', async (original) => ({
  ...(await original<typeof import('./backend')>()),
  backend: {
    async wifi(on: Target, scan: boolean) {
      pi.asked.push(`${on.as ?? 'pi'}${scan ? ' searches' : ''}`)
      if (on.as && !pi.password) throw { kind: 'needsPassword', message: 'The device asks for your password first' } satisfies SshError
      if (scan && on.as) pi.found = true
      return ['tool:nmcli', 'radio:enabled', ...(scan && !on.as ? ['refused:scan'] : []), 'net:yes:90:WPA2:11:2462 MHz:65 Mbit/s:AA:Home', ...(pi.found ? ['net:no:40:WPA2:6:2437 MHz:65 Mbit/s:BB:Neighbour'] : [])].join('\n')
    },
  },
}))

import { useApp } from './store'
import { aboutNearby, loadWifi, useWifi } from './wifi'

const wifi = () => useWifi.getState()
const names = () => wifi().wifi!.nearby.map((n) => n.name)
/** What the person does with the sheet that asks for the password. */
const answer = (given: boolean) => vi.waitFor(() => {
  const { password } = useApp.getState()
  if (!password) throw new Error('The app did not ask')
  pi.password = given
  password.answer(given)
})

beforeEach(() => {
  Object.assign(pi, { password: false, found: false, asked: [] })
  useApp.setState({ device: null })
  useApp.setState({ device: { id: 'd1' } as never, info: { user: 'pi' } as never, password: null })
})

test('asks for the password if only root may search, and finds networks', async () => {
  await loadWifi()
  expect([names(), aboutNearby(wifi())?.title]).toEqual([[], 'No other network known yet'])
  await Promise.all([loadWifi(true), answer(true)])
  expect([names(), wifi().search, wifi().busy, aboutNearby(wifi())]).toEqual([['Neighbour'], 'done', null, null])
  // Each later search goes the same way at once, and does not ask again.
  pi.asked = []
  await loadWifi(true)
  await loadWifi(true)
  expect(pi.asked).toEqual(['root searches', 'root searches'])
})

test('says that nobody searched if you give no password', async () => {
  await Promise.all([loadWifi(true), answer(false)])
  expect([names(), wifi().problem, wifi().busy, aboutNearby(wifi())?.title]).toEqual([[], null, null, 'The device did not search'])
  await Promise.all([loadWifi(true), answer(true)])
  expect(names()).toEqual(['Neighbour'])
})
