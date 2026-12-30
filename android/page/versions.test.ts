import { beforeEach, expect, test, vi } from 'vitest'

const { kept, page, phone } = vi.hoisted(() => {
  const kept = new Map<string, string>()
  const store = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) }
  const page = { hidden: false, change: () => {} }
  Object.assign(globalThis, { localStorage: store, sessionStorage: { getItem: () => null, setItem: () => {} }, document: { get hidden() { return page.hidden }, addEventListener: (_: string, f: () => void) => (page.change = f), documentElement: { classList: {}, style: {} } } })
  const facts = { here: null as string | null, costsData: false, tryout: false, quiet: true }
  return { kept, page, phone: { facts, newestVersion: vi.fn(), updateFacts: vi.fn(async () => ({ ...facts })), fetchVersion: vi.fn(), placeVersion: vi.fn(), allowInstalls: vi.fn() } }
})
vi.mock('./phone', () => phone)
vi.mock('./parts', () => ({ showActions: vi.fn() }))
vi.mock('./Terminal', () => ({ useShells: { getState: () => ({ all: shells }) } }))
import { backend } from '../../src/backend'
import { lookNow, startUpdates, update, useUpdates, wish } from './versions'

let shells: object[] = []
const leave = async (ms = 61_000) => { page.hidden = true; page.change(); await vi.advanceTimersByTimeAsync(ms) }
const comeBack = () => { page.hidden = false; page.change() }
vi.useFakeTimers()

beforeEach(async () => {
  kept.clear()
  shells = []
  page.hidden = false
  Object.assign(phone.facts, { here: null, costsData: false, tryout: false })
  phone.newestVersion.mockReset().mockResolvedValue({ version: '9.0.0', notes: '', size: 1 })
  phone.fetchVersion.mockReset().mockResolvedValue(undefined)
  phone.placeVersion.mockReset().mockResolvedValue('no')
  useUpdates.setState({ newer: null, facts: null, step: 'idle', problem: null, allow: false, look: true, auto: false, wifiOnly: true, skip: null })
})

test('only looks, unless it may do more', async () => {
  await lookNow(false)
  expect(useUpdates.getState()).toMatchObject({ step: 'idle', newer: { version: '9.0.0' } })
  expect(phone.fetchVersion).not.toHaveBeenCalled()
  await update()
  expect(phone.fetchVersion).toHaveBeenCalledOnce()
  expect(phone.placeVersion).toHaveBeenCalledWith(true)
})

test('by itself it installs only while nobody uses the app', async () => {
  backend.appVersion = async () => '0.1.0'
  await startUpdates()
  wish({ auto: true })
  await vi.advanceTimersByTimeAsync(10)
  expect(useUpdates.getState().step).toBe('ready')
  await leave(30_000)
  comeBack()
  await vi.advanceTimersByTimeAsync(60_000)
  expect(phone.placeVersion).not.toHaveBeenCalled()
  shells = [{}] // a terminal would end
  await leave()
  comeBack()
  expect(phone.placeVersion).not.toHaveBeenCalled()
  shells = []
  await leave()
  expect(phone.placeVersion).toHaveBeenCalledWith(false)
})

test.each([
  ['costs mobile data', () => (phone.facts.costsData = true)],
  ['can’t get in, since the app is a tryout', () => (phone.facts.tryout = true)],
  ['is skipped', () => useUpdates.setState({ skip: '9.0.0' })],
])('by itself it gets nothing that %s', async (_, set) => {
  useUpdates.setState({ auto: true })
  set()
  await lookNow(false)
  expect(phone.fetchVersion).not.toHaveBeenCalled()
})

test('a version that did not get in is not tried again by itself', async () => {
  useUpdates.setState({ auto: true })
  phone.fetchVersion.mockRejectedValue('GitHub did not answer.')
  await lookNow(false)
  await lookNow(false)
  expect(phone.fetchVersion).toHaveBeenCalledTimes(2) // the connection may be better now
  phone.fetchVersion.mockReset().mockImplementation(async (_, part) => { part(1); throw 'The download is damaged.' })
  await lookNow(false)
  expect(useUpdates.getState()).toMatchObject({ step: 'idle', problem: 'The download is damaged.' })
  await lookNow(false)
  expect(phone.fetchVersion).toHaveBeenCalledOnce()
  useUpdates.setState({ newer: null }) // as after a new start
  await lookNow(false)
  expect(phone.fetchVersion).toHaveBeenCalledOnce()
  phone.newestVersion.mockResolvedValue({ version: '9.0.1', notes: '', size: 1 })
  await lookNow(false)
  expect(phone.fetchVersion).toHaveBeenCalledTimes(2)
})

test('asks for the permission if the phone wants it', async () => {
  phone.placeVersion.mockResolvedValue('allow')
  await lookNow(false)
  await update()
  expect(useUpdates.getState()).toMatchObject({ step: 'ready', allow: true })
})
