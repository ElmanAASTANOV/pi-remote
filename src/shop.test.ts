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
    appVersion: async () => '0.23.0',
    storeList: async (fresh: boolean) => {
      if (fresh) web.asked++
      return { apps: [{ id: 'tasks', name: 'Tasks', version: web.version, type: 'window', 'pi-remote': '0.20.0', needs: [], may: [], files: { all: { name: 'tasks', sha256: '', size: 1 } } }], problem: fresh ? web.problem : null, newest: fresh && !web.problem }
    },
  },
}))

import { say } from './language'
import { useThere, type StoreApp } from './apps'
import { categoryOf, checkForUpdates, choiceOf, inWordsOf, lookAtStore, updateOf, useShop, whyNot } from './shop'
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

test('an app shows in the language of the user, or in English', () => {
  const app = { id: 'tasks', name: 'Tasks', about: 'A board', points: ['Drag'], changes: ['New'], texts: { de: { about: 'Eine Tafel', points: ['Zieh'], changes: ['Neu'] } } } as unknown as StoreApp
  expect(inWordsOf(app, 'de')).toMatchObject({ name: 'Tasks', about: 'Eine Tafel', points: ['Zieh'], changes: ['Neu'] })
  expect(inWordsOf(app, 'az')).toMatchObject({ about: 'A board', points: ['Drag'] })
})

test('the button always asks, and says if there is nothing new', async () => {
  await lookAtStore()
  await checkForUpdates()
  expect([web.asked, useApp.getState().notice?.text]).toEqual([2, say('store.allUpToDate')])
  useApp.setState({ notice: null })
  web.version = '0.1.2'
  await checkForUpdates()
  expect([web.asked, useApp.getState().notice]).toEqual([3, null])
  Object.assign(web, { version: '0.1.1', problem: 'Can’t reach GitHub.' })
  await checkForUpdates()
  expect([useShop.getState().problem, useApp.getState().notice]).toEqual(['Can’t reach GitHub.', null])
})

test('offers the categories that have apps, and all apps if there is nothing to choose', () => {
  const app = (id: string, category?: string) => ({ id, category }) as StoreApp
  const list = [app('flue', 'services'), app('tasks', 'productivity'), app('stoker', 'services'), app('picraft', 'games'), app('songs', 'music'), app('old')]
  const ids = (chosen: string, of = list) => choiceOf(of, chosen).apps.map((a) => a.id)
  expect(choiceOf(list, '').choices.map((c) => c.name)).toEqual([say('store.allApps'), say('store.services'), say('store.productivity'), say('store.games')])
  expect([ids('services'), ids('productivity'), ids('games')]).toEqual([['flue', 'stoker'], ['tasks'], ['picraft']])
  // One that is unknown here, or none at all, shows only under all apps.
  expect([ids(''), ids('music'), ids('developer')]).toEqual(Array(3).fill(list.map((a) => a.id)))
  expect([categoryOf(list[3]!)?.name, categoryOf(list[4]!), categoryOf(list[5]!)]).toEqual([say('store.games'), null, null])
  // A list from before there were categories.
  expect(choiceOf([app('tasks'), app('flue')], 'services')).toEqual({ choices: [], value: '', apps: [app('tasks'), app('flue')] })
})

test('an app runs where there is a build for the processor', () => {
  const file = { name: 'x', sha256: '', size: 1 }
  const app = (files: StoreApp['files']) => ({ id: 'x', name: 'X', version: '0.1.0', type: 'tool', 'pi-remote': '0.20.0', needs: [], may: [], files }) as unknown as StoreApp
  const [all, old, window] = [app({ arm: file, arm64: file, amd64: file }), app({ arm: file, arm64: file }), app({ all: file })]
  for (const machine of ['armv6l', 'armv7l', 'aarch64']) expect(whyNot(old, machine, '0.30.0')).toBeNull()
  expect(whyNot(all, 'x86_64', '0.30.0')).toBeNull()
  expect(whyNot(old, 'x86_64', '0.30.0')).toBe(say('shop.doesNotRunDevice'))
  expect(whyNot(all, 'i686', '0.30.0')).toBe(say('shop.doesNotRunDevice'))
  expect(whyNot(window, 'i686', '0.30.0')).toBeNull()
})
