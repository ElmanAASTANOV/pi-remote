import { beforeEach, expect, test, vi } from 'vitest'

/** Notes what the app asks the device for. */
const pi = vi.hoisted(() => {
  const memory = new Map<string, string>()
  for (const store of ['localStorage', 'sessionStorage']) vi.stubGlobal(store, { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => memory.set(k, v), removeItem: (k: string) => memory.delete(k) })
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {} }))
  return { asked: [] as string[] }
})
vi.mock('./backend', async (original) => {
  const note = (what: string, answer: unknown) => async () => { pi.asked.push(what); return answer }
  return {
    ...(await original<typeof import('./backend')>()),
    backend: {
      listFolder: note('folder', { path: '/home/pi/Desktop', entries: [] }),
      listTrash: note('trash', []),
      readDevice: async () => { pi.asked.push('everything'); throw { kind: 'other', message: 'Not in this test' } },
    },
  }
})

import { comeBack, useApp } from './store'

const MINUTE = 60_000
let read = 0
const asked = async (now: number) => {
  pi.asked.length = 0
  comeBack(now)
  await new Promise((done) => setTimeout(done, 10))
  return [...new Set(pi.asked)].sort()
}

beforeEach(() => {
  read += 1000 * MINUTE // each test has its own time, as the last visit is remembered
  useApp.setState({ device: { id: 'd1' } as never, live: true, away: null, home: '/home/pi', takenAt: read })
})

test('coming back to the window reads only the lists of files', async () => {
  expect(await asked(read + 20_000)).toEqual([])
  expect(await asked(read + MINUTE)).toEqual(['folder', 'trash'])
  expect(await asked(read + MINUTE + 5_000)).toEqual([])
  expect(await asked(read + 9 * MINUTE)).toEqual(['folder', 'trash'])
})

test('coming back after a long time reads the whole device', async () => {
  expect(await asked(read + 11 * MINUTE)).toContain('everything')
})

test('coming back asks nothing of a device that is away', async () => {
  useApp.setState({ away: { since: 0, gone: false } })
  expect(await asked(read + 11 * MINUTE)).toEqual([])
})
