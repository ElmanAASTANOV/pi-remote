import { beforeEach, expect, test, vi } from 'vitest'

/** Notes when the app asks GitHub. */
const web = vi.hoisted(() => {
  const memory = new Map<string, string>()
  for (const store of ['localStorage', 'sessionStorage']) vi.stubGlobal(store, { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => memory.set(k, v), removeItem: (k: string) => memory.delete(k) })
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {} }))
  return { asked: 0, version: '0.1.1', problem: null as string | null }
})
vi.mock('./backend', async (original) => ({
  ...(await original<typeof import('./backend')>()),
  backend: {
    appVersion: async () => '0.22.1',
    storeList: async (fresh: boolean) => {
      if (fresh) web.asked++
      return { apps: [{ id: 'tasks', name: 'Tasks', version: web.version, type: 'window', 'pi-remote': '0.20.0', needs: [], may: [], files: { all: { name: 'tasks', sha256: '', size: 1 } } }], problem: fresh ? web.problem : null, newest: fresh && !web.problem }
    },
  },
}))

import { useThere } from './apps'
import { checkForUpdates, lookAtStore, updateOf, useShop } from './shop'
import { useApp } from './store'

const MINUTE = 60_000
beforeEach(() => {
  Object.assign(web, { asked: 0, version: '0.1.1', problem: null })
  useShop.setState({ list: null, lookedAt: 0, problem: null })
  useApp.setState({ notice: null })
  useThere.setState({ apps: [{ id: 'tasks', version: '0.1.1' }] as never, known: true })
})

test('an open Store asks again after a minute, the rest of the app after half a day', async () => {
  await lookAtStore()
  expect(web.asked).toBe(1)
  await lookAtStore(false, MINUTE)
  expect(web.asked).toBe(1)
  web.version = '0.1.2'
  useShop.setState({ lookedAt: Date.now() - 2 * MINUTE })
  await lookAtStore()
  expect([web.asked, updateOf('tasks')]).toEqual([1, null])
  await lookAtStore(false, MINUTE)
  expect([web.asked, updateOf('tasks')?.version]).toEqual([2, '0.1.2'])
})

test('the button always asks, and says if there is nothing new', async () => {
  await lookAtStore()
  await checkForUpdates()
  expect([web.asked, useApp.getState().notice?.text]).toEqual([2, 'All your apps are up to date.'])
  useApp.setState({ notice: null })
  web.version = '0.1.2'
  await checkForUpdates()
  expect([web.asked, useApp.getState().notice]).toEqual([3, null])
  Object.assign(web, { version: '0.1.1', problem: 'Can’t reach GitHub.' })
  await checkForUpdates()
  expect([useShop.getState().problem, useApp.getState().notice]).toEqual(['Can’t reach GitHub.', null])
})
