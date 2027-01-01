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
let watches = 0
/** What runs until it is stopped: how to let it say something, and how to break it off. */
const streams = new Map<number, { say: (text: string) => void; cut: (e: unknown) => void }>()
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
  newWatch: () => ++watches,
  backend: {
    readText: (_: object, path: string) => work(`read ${path}`, { text: 'text', version: '1', writable: true }),
    writeText: (_: object, path: string) => work(`write ${path}`, { version: '2' }),
    newFile: (_: object, folder: string, name: string) => work(`new ${folder}/${name}`, null),
    trash: (_: object, folder: string, names: string[]) => work(`trash ${folder}/${names}`, { moved: [], failed: [] }),
    watchTool: () => { asked.push('pulse'); return new Promise(() => {}) },
    stopWatch: (watch: number) => void asked.push(streams.delete(watch) ? 'no follow' : 'no pulse'),
    appAsk: (_: object, { app, kind, file, question }: { app: string; kind: string; file: string | null; question: string }) => work(`ask ${app} ${kind} ${file} ${question}`, question.includes('bad') ? '{"error":{"kind":"missing","message":"gone"}}' : question.includes('odd') ? 'Segmentation fault' : '{"ok":[1]}\n'),
    appFollow: (_: object, watch: number, { question }: { question: string }, say: (text: string) => void) => { asked.push(`follow ${question}`); return new Promise((_, cut) => streams.set(watch, { say, cut })) },
    chooseFolder: async () => { chooses(); return folder },
    appSave: (_: object, { to, name, asked: { question } }: { to: string; name: string; asked: { question: string } }) => work(`save ${to}/${name} ${question}`, `${to}/${name}`),
    stokerCall: (on: { as: string | null }, request: { do: string }) => {
      if (request.do === 'start') phase = 'running'
      if (request.do === 'stop') phase = 'stopped'
      if (request.do === 'save') saved.push(request)
      if (request.do === 'get') return work(`stoker get as ${on.as}`, config)
      const mine = { name: 'bell', dir: '/usr/local/lib/pi-remote/apps/bell', phase, message: null, ports: [8095], forward: [], ...(copies && { copies }) }
      return work(`stoker ${request.do} as ${on.as}`, request.do === 'list' ? { services: [mine], broken: [] } : mine)
    },
    setUnsaved() {}, listFolder: () => new Promise(() => {}), listTrash: () => new Promise(() => {}),
  },
}))
let folder: string | null = '/Users/me/Desktop'
let phase = 'stopped'
let copies: { port: number; phase: string }[] | null = null
const config = { name: 'bell', runner: 'program', entry: 'program', args: [], user: 'app-bell', dir: '/usr/local/lib/pi-remote/apps/bell', ports: [8095], restart: 'on-failure', autostart: false, memory_limit_mb: 24, stop_seconds: 10, forward: [], env: {}, copies: [8096] }
const saved: object[] = []
let chooses = () => {}
const { Box } = await import('./box')
const { opensFile, runsOnce, useThere } = await import('./apps')
const { saveChanges, useServices } = await import('./services')
const { give } = await import('./appFiles')
const { useApp } = await import('./store')
type Guest = ConstructorParameters<typeof Box>[1]

const app = (id: string, may: string[], type = 'window') => ({ id, name: id, about: '', version: '1.0.0', type, 'pi-remote': '0.20.0', needs: [], may, icon: '' })
const boxes: InstanceType<typeof Box>[] = []
/** Opens the window of an app and speaks as the page in it. */
function open(id: string, may: string[], room: Partial<Guest['room']> = {}, type?: string, opened?: string) {
  const got: { id?: number; ok?: unknown; error?: { kind: string }; is?: string; path?: string }[] = []
  let port: MessagePort | undefined
  const page = { postMessage: (_: string, __: string, [p]: MessagePort[]) => { port = p; p!.onmessage = (e) => got.push(e.data) } }
  const frame = { setAttribute() {}, contentWindow: page, name: '', blur() {} } as unknown as HTMLIFrameElement
  const box = new Box(frame, { app: app(id, may, type), ...(opened && { opened }), device: 'pi', as: null, user: 'pi', home: '/home/pi', phone: false, vars: {}, room: { menu: async () => null, pick: async () => null, open() {}, unsaved() {}, ...room } })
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
  streams.clear()
  folder = '/Users/me/Desktop'
  phase = 'stopped'
  copies = null
  useThere.setState({ apps: [] })
  useApp.setState({ device: { id: 'pi', name: 'pi', target: 'pi', user: null, port: null, source: 'saved' }, info: { user: 'pi', host: 'pi' } as never, uploads: [], live: false, as: null, home: '/home/pi' })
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

test('a program is asked only about files that the user gave', async () => {
  const { ask, frame } = open('peek', [], {}, 'tool', '/srv/a.db')
  expect(JSON.parse(frame.name)).toMatchObject({ opened: '/srv/a.db', language: 'en' })
  const say = async (more: object) => { const a = ask('ask', more); await pass(300); return a }
  expect((await say({ name: 'tables', file: '/etc/shadow' })).error?.kind).toBe('denied')
  give('pi', null, 'peek', '/srv/a.db')
  // What the app sends can't take the place of the name.
  expect((await say({ name: 'tables', data: { do: 'other', page: 2 }, file: '/srv/a.db' })).ok).toEqual([1])
  expect((await say({ name: 'bad' })).error).toEqual({ kind: 'missing', message: 'gone' })
  expect((await say({ name: 'odd' })).error?.kind).toBe('other')
  expect((await say({ name: 'x', data: { text: 'a'.repeat(70_000) } })).error?.kind).toBe('invalid')
  expect(asked).toEqual(['ask peek tool /srv/a.db {"do":"tables","page":2}', 'ask peek tool null {"do":"bad"}', 'ask peek tool null {"do":"odd"}'])
  // An app without a program has none to ask, and only a service can start.
  const plain = open('plain', [])
  for (const what of ['ask', 'follow', 'save']) { const a = plain.ask(what, { name: 'x', title: 'x' }); await pass(200); expect((await a).error?.kind).toBe('invalid') }
  const start = ask('service', { to: 'start' })
  await pass(200)
  expect((await start).error?.kind).toBe('invalid')
})

test('it follows only while somebody looks, one thing at a time, and comes back after a break', async () => {
  const { box, got, ask } = open('bell', [], {}, 'service')
  const parts = () => got.filter((m) => m.is === 'part').map((m) => m.ok ?? m.error?.kind)
  void ask('follow', { name: 'all' })
  await pass(200)
  const say = (text: string) => [...streams.values()].at(-1)!.say(text)
  say('{"ok":1}\n{"ok":2}\n')
  await pass(50)
  expect(parts()).toEqual([1, 2])
  // It holds up nothing else.
  const other = ask('ask', { name: 'one' })
  await pass(300)
  expect((await other).ok).toEqual([1])
  box.seen(false)
  expect([asked.at(-1), streams.size]).toEqual(['no follow', 0])
  await pass(10_000)
  expect(asked.filter((a) => a.startsWith('follow'))).toHaveLength(1)
  box.seen(true)
  await pass(200)
  expect(streams.size).toBe(1)
  // The connection breaks. It tries again by itself, and says nothing of it.
  streams.values().next().value!.cut({ kind: 'dropped', message: 'gone' })
  streams.clear()
  await pass(5000)
  expect(asked.filter((a) => a.startsWith('follow'))).toHaveLength(3)
  // Another one takes its place.
  void ask('follow', { name: 'more' })
  await pass(200)
  expect([streams.size, asked.at(-1)]).toEqual([1, 'follow {"do":"more"}'])
  say('{"end":true}\n')
  await pass(6000)
  expect(parts()).toEqual([1, 2, 'stopped'])
  expect(asked.filter((a) => a.startsWith('follow'))).toHaveLength(4)
  box.end()
})

test('a program saves where the user says, or not at all', async () => {
  const { ask } = open('peek', [], {}, 'tool')
  const save = async () => { const a = ask('save', { title: 'orders.csv', name: 'export' }); await pass(400); return (await a).ok }
  expect(await save()).toBe(true)
  folder = null
  expect(await save()).toBe(false)
  // Another device while the window for the folder is open: nothing runs there.
  folder = '/Users/me/Desktop'
  chooses = () => useApp.setState({ device: { id: 'other', name: 'o', target: 'o', user: null, port: null, source: 'saved' } })
  expect(await save()).toBe(false)
  chooses = () => {}
  expect(asked).toEqual(['save /Users/me/Desktop/orders.csv {"do":"export"}'])
})

test('a service says how it is, and only root starts it', async () => {
  const { ask } = open('bell', [], {}, 'service')
  const to = async (what: string) => { const a = ask('service', { to: what }); await pass(1500); return (await a).ok }
  expect(await to('state')).toEqual({ running: false, problem: null, addresses: ['http://pi.local:8095'] })
  expect(await to('start')).toMatchObject({ running: true })
  expect(await to('stop')).toMatchObject({ running: false })
  expect(asked).toEqual(['stoker list as null', 'stoker start as root', 'stoker list as null', 'stoker stop as root'])
})

test('an app that can run several times hears how many do, and leads to that setting', async () => {
  const bell = { ...app('bell', [], 'service'), service: { port: 8095, memory_limit_mb: 24, copies: true } }
  const { ask } = open('bell', [], {}, 'service')
  const state = async () => { const a = ask('service', { to: 'state' }); await pass(1500); return (await a).ok }
  copies = [{ port: 8095, phase: 'running' }, { port: 8096, phase: 'waiting' }]
  expect(await state()).not.toHaveProperty('instances')
  useThere.setState({ apps: [bell] })
  expect(await state()).toMatchObject({ instances: { up: 1, all: 2 } })
  copies = null
  expect(await state()).toMatchObject({ instances: { up: 0, all: 1 } })
  void ask('service', { to: 'instances' })
  await pass(200)
  expect(useServices.getState().place).toEqual({ at: 'service', name: 'bell', show: 'copies' })
})

test('only an app that says so gets more copies, and any can have fewer', async () => {
  const [once, more] = [app('bell', [], 'service'), { ...app('bell', [], 'service'), service: { port: 8095, memory_limit_mb: 24, copies: true } }]
  const of = '/usr/local/lib/pi-remote/apps/'
  expect([runsOnce(`${of}bell`, [once]), runsOnce(`${of}bell`, [more]), runsOnce(`${of}other`, [more]), runsOnce('/var/lib/stoker/apps/bell', [once])]).toEqual([true, false, true, false])
  const s = { name: 'bell', dir: `${of}bell`, mine: true, ports: [8095], pid: null } as never
  const save = async (times: number, apps: (typeof once)[]) => {
    useThere.setState({ apps })
    saved.length = 0
    const { copies: _, ...rest } = config
    const answer = saveChanges(s, { ...rest, ...(times > 1 && { copies: Array.from({ length: times - 1 }, (_, i) => 8096 + i) }) } as never, false, { times, balance: 'turns' })
    await pass(1500)
    return [await answer, saved.length]
  }
  // It has two already.
  expect(await save(3, [once])).toEqual(['This app runs only once', 0])
  expect(await save(1, [once])).toEqual([null, 1])
  expect(await save(3, [more])).toEqual([null, 1])
})

test('a file that comes early waits for the page, and several endings can be chosen from', async () => {
  const wishes: object[] = []
  const { box, got, ask } = open('peek', [], { pick: async (wish) => (wishes.push(wish), { path: '/srv/b.db', exists: true }) }, 'tool')
  box.file('/srv/a.db')
  box.hover(true)
  await pass(50)
  expect(got).toEqual([{ is: 'file', path: '/srv/a.db' }, { is: 'hover', over: true }])
  const picked = ask('pick', { title: 'Open', path: '~', ending: ['.db', '.sqlite', '/../x', 5] })
  await pass(50)
  expect((await picked).ok).toEqual({ path: '/srv/b.db', exists: true })
  expect(wishes).toEqual([{ title: 'Open', path: '/home/pi', endings: ['.db', '.sqlite'], as: null }])
  // What the user picked can be asked about.
  const a = ask('ask', { name: 'tables', file: '/srv/b.db' })
  await pass(200)
  expect((await a).ok).toEqual([1])
})

test('an app opens the endings it names, and no others', () => {
  const peek = { opens: ['db', 'sqlite3'] }
  expect(['a.db', 'A.DB', 'x.y.sqlite3', 'db', '.db', 'a.dbx', 'adb', 'a.db.bak'].filter((n) => opensFile(peek, n))).toEqual(['a.db', 'A.DB', 'x.y.sqlite3'])
  expect(opensFile({}, 'a.db')).toBe(false)
})
