import { expect, test } from 'vitest'
import { addReading, configOf, copyPorts, idFor, movePort, wantedPorts, draftOf, joinWords, newDraft, portTexts, readEnv, splitWords, writeEnv, type Service } from './services'

test('arguments split as in a shell and come back the same', () => {
  expect(splitWords(`--name "my app" --x='a "b"' plain\\ word ""`)).toEqual(['--name', 'my app', '--x=a "b"', 'plain word', ''])
  expect(splitWords('  ')).toEqual([])
  expect(splitWords('say "hello')).toBeNull()
  const odd = ['a b', '', '"', "it's", 'back\\slash', '--ok']
  expect(splitWords(joinWords(odd))).toEqual(odd)
})

test('variables read as in an .env file and come back the same', () => {
  expect(readEnv('# keys\nA=1\nexport B = "two words"\n\nC=\'x\\n\'\nURL=http://a/?b=c')).toEqual({ A: '1', B: 'two words', C: 'x\\n', URL: 'http://a/?b=c' })
  expect(readEnv('no value')).toContain('no value')
  const odd = { KEY: 'line one\nline "two" \\ end', SPACE: ' x ', PLAIN: 'C:\\new', QUOTED: '"q"', EMPTY: '' }
  expect(readEnv(writeEnv(odd))).toEqual(odd)
})

const draft = { ...newDraft('pi'), name: 'web', entry: './server.js' }

test('a form becomes a config and back', () => {
  const config = configOf({ ...draft, args: '--fast', ports: '3000, 3001', forward: '80 8443:3001', env: 'A=1', memory: '100', dir: '/srv/web/' })
  expect(config).toMatchObject({ entry: 'server.js', args: ['--fast'], ports: [3000, 3001], forward: [{ from: 80, to: 3000 }, { from: 8443, to: 3001 }], env: { A: '1' }, memory_limit_mb: 100, dir: '/srv/web' })
  if (typeof config === 'string') throw new Error(config)
  expect(configOf(draftOf(config))).toEqual(config)
  expect(configOf(draft)).toMatchObject({ dir: null, memory_limit_mb: null, forward: [] })
})

test.each([
  [{ name: ' ' }, 'a name'], [{ name: 'x'.repeat(61) }, 'too long'], [{ ports: '3000, 80', forward: '80' }, 'itself listens'], [{ ports: '80', forward: '80', times: 2 }, 'at once'], [{ entry: ' ' }, 'file that starts'], [{ args: '"' }, 'quote'], [{ ports: '99999' }, '65535'], [{ ports: 'web' }, '65535'],
  [{ forward: '80' }, 'listens on'], [{ dir: 'srv' }, 'full path'], [{ memory: '1.5' }, 'whole number'],
])('a form with %j is refused', (part, why) => expect(configOf({ ...draft, ...part })).toContain(why))

const service = (part: Partial<Service>): Service => ({ name: 'web', user: 'pi', runner: 'node', phase: 'running', pid: 7, uptime_s: 1, retry_in_s: null, restarts: 0, message: null, ports: [3000], forward: [], autostart: true, memory: 1, cpu_ms: 1000, disk_read: 0, disk_write: 500, net_in: 100, net_out: null, dir: '/x', changed: false, mine: true, ...part })

test('use comes from two readings of the same process', () => {
  const before = { services: [service({})], at: 10_000 }
  const [sample] = addReading({}, before, [service({ cpu_ms: 1500, memory: 7, disk_write: 2500, net_in: 300 })], 12_000).web!
  expect(sample).toEqual({ at: 12, cpu: 25, memory: 7, read: 0, write: 1000, down: 100, up: null })
  expect(addReading({}, before, [service({ cpu_ms: 900 })], 12_000).web![0]!.cpu).toBe(0)
  const history = { web: [sample!] }
  expect(addReading(history, before, [service({ pid: 8 })], 12_000)).toEqual(history)
  expect(addReading(history, before, [service({ pid: null })], 12_000)).toEqual({})
  expect(addReading({}, null, [service({})], 12_000)).toEqual({ web: [] })
})

test('each copy has a history of its own', () => {
  const copy = (port: number, pid: number | null, cpu_ms: number) => ({ port, phase: 'running' as const, pid, uptime_s: 1, retry_in_s: null, restarts: 0, message: null, memory: 5, cpu_ms, disk_read: 0, disk_write: 0, net_in: 0, net_out: 0 })
  const at = (pids: (number | null)[], cpu: number) => [service({ pid: pids[0]!, cpu_ms: cpu * 2, copies: pids.map((p, i) => copy(3000 + i, p, cpu * i)) })]
  const first = addReading({}, { services: at([7, 8], 1000), at: 10_000 }, at([7, 8], 2000), 12_000)
  expect([first.web!.length, first['web.3000']![0]!.cpu, first['web.3001']![0]!.cpu]).toEqual([1, 0, 50])
  // The first one starts again. Nothing that was there gets lost.
  const second = addReading(first, { services: at([7, 8], 2000), at: 12_000 }, at([null, 8], 3000), 14_000)
  expect([second.web!.length, second['web.3000']!.length, second['web.3001']!.length]).toEqual([1, 1, 2])
})

test('the same port in and out needs nobody in between', () => {
  expect(configOf({ ...draft, ports: '3000', forward: '3000' })).toMatchObject({ ports: [3000], forward: [] })
})

test('forwarded ports show where they lead', () => {
  expect(portTexts(service({ ports: [3000, 9000], forward: [{ from: 80, to: 3000 }] }))).toEqual(['80 → 3000', '9000'])
})

test('any name gets a folder name that Stoker takes', () => {
  const names = ['File Sync 📁', 'Müller & Söhne', 'İşıq və Səs', 'Погода', '--', 'x'.repeat(60)].map((n) => idFor(n))
  expect(names).toEqual(['file-sync', 'muller-sohne', 'isiq-ve-ses', 'service', 'service', 'x'.repeat(36)])
  expect(idFor('Web', ['web', 'web-2'])).toBe('web-3')
  expect(configOf({ ...draft, name: ' File Sync ' })).toMatchObject({ name: 'file-sync', title: 'File Sync' })
  expect(configOf({ ...draft, name: 'web' })).toMatchObject({ name: 'web', title: null })
  // A new title leaves the folder as it is.
  expect(configOf({ ...draft, id: 'web', name: 'Shop' }, ['web'])).toMatchObject({ name: 'web', title: 'Shop' })
})

test('ports in use move everywhere in the form', () => {
  expect(wantedPorts({ ports: '3000, 80800 x', forward: '80 8443:3000' })).toEqual([3000, 80, 8443])
  expect(movePort({ ports: '3000, 3001', forward: '80 8443:3000 81:30001' }, 3000, 3002)).toEqual({ ports: '3002, 3001', forward: '80 8443:3002 81:30001' })
  expect(movePort({ ports: '3000', forward: '80:3000' }, 80, 8080)).toEqual({ ports: '3000', forward: '8080:3000' })
})

test('copies keep their ports', () => {
  const config = configOf({ ...draft, ports: '3000', times: 3, copies: [3001, 3002, 3003] })
  expect(config).toMatchObject({ ports: [3000], copies: [3001, 3002] })
  if (typeof config === 'string') throw new Error(config)
  expect(draftOf(config, 'visitor')).toMatchObject({ times: 3, copies: [3001, 3002], balance: 'visitor' })
  // One that the app itself or a visitor uses now has to find another place.
  expect(configOf({ ...draft, ports: '3001', forward: '3002', times: 3, copies: [3001, 3002] })).not.toHaveProperty('copies')
  expect(configOf({ ...draft, ports: '1, 2', times: 2 })).toContain('one port')
  const copy = (port: number) => ({ port, phase: 'running' as const, pid: 1, uptime_s: 1, retry_in_s: null, restarts: 0, message: null, memory: 1, cpu_ms: 1, disk_read: 0, disk_write: 0, net_in: null, net_out: null })
  expect([copyPorts(service({})), copyPorts(service({ copies: [copy(3000), copy(3004)] }))]).toEqual([[3000], [3000, 3004]])
})
