/** An app from the Store may be careless or bad. The rules for connections have to hold anyway. */
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const kept = new Map<string, string>()
vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) })
vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
const listeners = new Set<(e: object) => void>()
vi.stubGlobal('addEventListener', (what: string, run: (e: object) => void) => { if (what === 'message') listeners.add(run) })
vi.stubGlobal('removeEventListener', (_: string, run: (e: object) => void) => void listeners.delete(run))
vi.stubGlobal('document', { documentElement: { style: { setProperty() {} } }, activeElement: null })

/** What the device was asked, how much of it at once, and how long it takes. */
const asked: string[] = []
let now = 0, most = 0
async function work<T>(what: string, result: T): Promise<T> {
  asked.push(what)
  most = Math.max(most, ++now)
  await new Promise((done) => setTimeout(done, 120))
  now--
  return result
}
vi.mock('./backend', () => ({
  toSshError: (e: unknown) => (typeof e === 'object' && e && 'kind' in e ? e : { kind: 'other', message: String(e) }),
  newWatch: () => 1,
  backend: {
    readText: (_: object, path: string) => work(`read ${path}`, { text: 'text', version: '1', writable: true }),
    writeText: (_: object, path: string) => work(`write ${path}`, { version: '2' }),
    newFile: (_: object, folder: string, name: string) => work(`new ${folder}/${name}`, null),
    trash: (_: object, folder: string, names: string[]) => work(`trash ${folder}/${names}`, { moved: [], failed: [] }),
    watchTool: () => { asked.push('pulse'); return new Promise(() => {}) },
    stopWatch: () => void asked.push('no pulse'),
    setUnsaved() {}, listFolder: () => new Promise(() => {}), listTrash: () => new Promise(() => {}),
  },
}))
const { Box } = await import('./box')
const { give } = await import('./appFiles')
const { useApp } = await import('./store')
type Guest = ConstructorParameters<typeof Box>[1]

const app = (id: string, may: string[]) => ({ id, name: id, about: '', version: '1.0.0', type: 'window', 'pi-remote': '0.20.0', needs: [], may, icon: '' })
const boxes: InstanceType<typeof Box>[] = []
/** Opens the window of an app and speaks as the page in it. */
function open(id: string, may: string[], room: Partial<Guest['room']> = {}) {
  const got: { id?: number; ok?: unknown; error?: { kind: string }; is?: string }[] = []
  let port: MessagePort | undefined
  const page = { postMessage: (_: string, __: string, [p]: MessagePort[]) => { port = p; p!.onmessage = (e) => got.push(e.data) } }
  const frame = { setAttribute() {}, contentWindow: page, name: '', blur() {} } as unknown as HTMLIFrameElement
  const box = new Box(frame, { app: app(id, may), device: 'pi', as: null, user: 'pi', home: '/home/pi', phone: false, vars: {}, room: { menu: async () => null, pick: async () => null, open() {}, unsaved() {}, ...room } })
  boxes.push(box)
  listeners.forEach((run) => run({ source: page, data: 'kit' }))
  let next = 0
  const answers = new Map<number, (m: (typeof got)[number]) => void>()
  port!.onmessage = (e) => { got.push(e.data); answers.get(e.data.id)?.(e.data) }
  return { box, got, frame, say: (m: object) => port!.postMessage(m), ask: (what: string, more: object = {}) => new Promise<(typeof got)[number]>((done) => { answers.set(++next, done); port!.postMessage({ id: next, do: what, ...more }) }) }
}
/** Ports deliver in their own time, which the made-up clock does not move. */
const pass = async (ms: number) => { for (let left = ms; left > 0; left -= 50) { await vi.advanceTimersByTimeAsync(50); if (left % 200 === 0 || ms < 2000) await new Promise((done) => setImmediate(done)) } }

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  useApp.setState({ device: { id: 'pi', name: 'pi', target: 'pi', user: null, port: null, source: 'saved' }, live: false, as: null, home: '/home/pi' })
  asked.length = 0
  most = 0
})
afterEach(() => { boxes.splice(0).forEach((b) => b.end()); vi.useRealTimers(); kept.clear() })

test('an app that asks without end gets one place and 30 requests a minute', async () => {
  const bad = open('endless', ['read:~/notes'])
  for (let i = 0; i < 150; i++) void bad.ask('read', { path: `~/notes/${i}` })
  await pass(30_000)
  expect([most, asked.length]).toEqual([1, 30])
  // Another one is not held up by it.
  const good = open('other', ['read:~/x'])
  void good.ask('read', { path: '~/x' })
  await pass(200)
  expect(asked).toContain('read /home/pi/x')
  await pass(60_000)
  expect(asked.length).toBeLessThanOrEqual(61 + 1)
  expect(most).toBeLessThanOrEqual(2)
})

test('two windows of one app share its place, and too much at once is refused', async () => {
  const [a, b] = [open('twice', ['read:~/n']), open('twice', ['read:~/n'])]
  for (let i = 0; i < 300; i++) void (i % 2 ? a : b).ask('read', { path: `~/n/${i}` })
  await pass(1000)
  expect(most).toBe(1)
  const refused = [...a.got, ...b.got].filter((m) => m.error)
  expect(refused.length).toBeGreaterThan(80)
  expect(refused[0]!.error!.kind).toBe('other')
})

test('nothing is read while nobody sees the window, but saving goes through', async () => {
  const { box, ask } = open('quiet', ['change:~/n', 'status'])
  box.seen(false)
  const read = ask('read', { path: '~/n/a' })
  const write = ask('write', { path: '~/n/a', text: 'x', version: '1' })
  void ask('status', { on: true })
  await pass(300)
  expect(asked).toEqual(['write /home/pi/n/a'])
  expect((await write).ok).toEqual({ version: '2' })
  box.seen(true)
  await pass(300)
  expect(asked).toEqual(['write /home/pi/n/a', 'pulse', 'read /home/pi/n/a'])
  expect((await read).ok).toMatchObject({ text: 'text' })
  box.seen(false)
  expect(asked.at(-1)).toBe('no pulse')
})

test('three apps that want the same read it once', async () => {
  const three = ['one', 'two', 'three'].map((id) => open(id, ['read:~/n', 'status']))
  const answers = three.map((a) => a.ask('read', { path: '~/n/same' }))
  three.forEach((a) => void a.ask('status', { on: true }))
  await pass(300)
  expect(asked.filter((a) => a.startsWith('read'))).toHaveLength(1)
  expect(asked.filter((a) => a === 'pulse')).toHaveLength(1)
  for (const a of answers) expect((await a).ok).toMatchObject({ version: '1' })
})

test('an app reaches only what it may use, and what the user gave it', async () => {
  const { ask } = open('nosy', ['change:~/Tasks.md', 'read:~/n'])
  const kind = async (what: string, more: object) => { const a = ask(what, more); await pass(300); return (await a).error?.kind }
  expect(await kind('read', { path: '~/.ssh/id_ed25519' })).toBe('denied')
  expect(await kind('read', { path: '~/n/../.ssh/id_ed25519' })).toBe('invalid')
  expect(await kind('read', { path: '~/nx' })).toBe('denied')
  expect(await kind('write', { path: '~/n/a', text: '', version: '1' })).toBe('denied')
  expect(await kind('trash', { path: '/etc/passwd' })).toBe('denied')
  expect(await kind('use', { path: '/etc/shadow' })).toBe('denied')
  expect(await kind('open', { path: '/etc/shadow' })).toBe('denied')
  expect(await kind('people', {})).toBe('denied')
  expect(await kind('status', { on: true })).toBe('denied')
  expect(await kind('format', {})).toBe('invalid')
  expect(await kind('read', { path: 5 })).toBe('invalid')
  expect(asked).toEqual([])
  expect(await kind('read', { path: '~/Tasks.md' })).toBeUndefined()
  give('pi', null, 'nosy', '/srv/list.md')
  expect(await kind('write', { path: '/srv/list.md', text: '', version: '1' })).toBeUndefined()
})

test('what waited never reaches another device', async () => {
  const { ask } = open('late', ['change:~/n'])
  const all = [ask('write', { path: '~/n/a', text: '', version: '1' }), ask('write', { path: '~/n/b', text: '', version: '1' })]
  await pass(20)
  useApp.setState({ device: { id: 'other', name: 'o', target: 'o', user: null, port: null, source: 'saved' } })
  await pass(300)
  expect(asked).toEqual(['write /home/pi/n/a'])
  expect((await all[1]!).error?.kind).toBe('stopped')
})
