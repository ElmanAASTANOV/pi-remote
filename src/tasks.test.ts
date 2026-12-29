import { beforeEach, expect, test, vi } from 'vitest'

const { disk, calls, backend } = vi.hoisted(() => {
  const kept = new Map<string, string>()
  Object.assign(globalThis, {
    localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  })
  const disk = new Map<string, string>()
  const calls = { trouble: null as unknown, writes: 0, before: null as null | (() => void), devices: [] as string[] }
  const fail = (kind: string) => { throw { kind, message: kind } }
  const reach = (on: { id: string }) => { calls.devices.push(on.id); if (calls.trouble) throw calls.trouble }
  const backend = {
    async readText(on: { id: string }, path: string) { reach(on); const text = disk.get(path) ?? fail('missing'); return { text, version: text, writable: true, helper: null } },
    async newFile(on: { id: string }, folder: string, name: string) { reach(on); if (folder === '/gone') fail('missing'); if (disk.has(`${folder}/${name}`)) fail('exists'); disk.set(`${folder}/${name}`, '') },
    async writeText(on: { id: string }, path: string, text: string, version: string, force: boolean) {
      calls.before?.()
      calls.before = null
      reach(on)
      if (!disk.has(path)) fail('missing')
      if (!force && disk.get(path) !== version) fail('changed')
      disk.set(path, text)
      calls.writes++
      return { version: text, backup: null }
    },
    async trash(_on: unknown, folder: string, names: string[]) { names.forEach((n) => disk.delete(`${folder}/${n}`)); return { moved: [], failed: [] } },
    async listFolder(_on: unknown, path: string) { return { path, writable: true, helper: null, entries: [], more: false } },
    listTrash: async () => [],
    setUnsaved() {},
  }
  return { disk, calls, backend }
})
vi.mock('./backend', () => ({ backend, toSshError: (e: unknown) => (typeof e === 'object' ? e : { kind: 'other', message: String(e) }) }))

import { adding, moving, removing, type Task } from './probe/tickets'
import { pathRenamed, useApp } from './store'
import { savePlace, usualPlace, useTaskPlaces } from './taskPlace'
import { changeTasks, keepTasksIn, loadTasks, saveAgain, useTasks } from './tasks'

const KEY = 'd1/'
const FILE = '/home/pi/Tasks.md'
const BOARD = '# Tasks\n\n## To do\n\n- [ ] one\n- [ ] two\n\n## In progress\n\n## Done\n'
const board = () => useTasks.getState().all[KEY]!
const titles = () => board().tasks.map((t) => `${t.status} ${t.title}`)
const task = (title: string, id: number): Task => ({ id, title, text: '', status: 'todo', who: '' })
const settled = () => new Promise((done) => setTimeout(done, 20))

function open(path = usualPlace('/home/pi')) {
  useTasks.setState({ all: { [KEY]: { as: null, usual: usualPlace('/home/pi'), path, doc: null, version: null, waiting: [], tasks: [], gone: false, locked: null, trouble: null } } })
  loadTasks(KEY)
  return settled()
}

beforeEach(() => {
  disk.clear()
  Object.assign(calls, { trouble: null, writes: 0, before: null, devices: [] })
  savePlace(KEY, null)
  useApp.setState({ device: { id: 'd1' } as never, home: '/home/pi', as: null, live: false, notice: null, windows: [] })
})

test('makes the file with the first task, not before', async () => {
  await open()
  expect([board().doc !== null, disk.size]).toEqual([true, 0])
  changeTasks(KEY, adding(task('first', 501)))
  expect(titles()).toEqual(['todo first'])
  await settled()
  expect(disk.get(FILE)).toContain('## To do\n\n- [ ] first\n')
  expect(board().waiting).toEqual([])
})

test('puts a change on top of what somebody else wrote', async () => {
  disk.set(FILE, BOARD)
  await open()
  calls.before = () => disk.set(FILE, BOARD.replace('- [ ] one\n', '- [ ] theirs @lena\n- [ ] one\n'))
  changeTasks(KEY, moving(board().tasks[1]!.id, 'done', null))
  await settled()
  expect(titles()).toEqual(['todo theirs', 'todo one', 'done two'])
  expect(disk.get(FILE)).toBe('# Tasks\n\n## To do\n\n- [ ] theirs @lena\n- [ ] one\n\n## In progress\n\n## Done\n\n- [x] two\n')
})

test('keeps changes while the device is away, and saves them all later', async () => {
  disk.set(FILE, BOARD)
  await open()
  calls.trouble = { kind: 'unreachable', message: 'No answer' }
  changeTasks(KEY, adding(task('three', 502)))
  await settled()
  changeTasks(KEY, removing(board().tasks.find((t) => t.title === 'one')!.id))
  await settled()
  expect([board().trouble, titles(), disk.get(FILE)]).toEqual(['No answer.', ['todo three', 'todo two'], BOARD])
  expect(useApp.getState().tasksWait).toBe(true)
  expect(useApp.getState().notice?.text).toBe('Your last change in Tasks is not saved. No answer.')
  loadTasks(KEY) // coming back to the window must not drop them
  await settled()
  expect(titles()).toEqual(['todo three', 'todo two'])
  calls.trouble = null
  saveAgain(KEY)
  await settled()
  expect([board().trouble, board().waiting.length, useApp.getState().tasksWait]).toEqual([null, 0, false])
  expect(disk.get(FILE)).toContain('- [ ] three\n- [ ] two\n')
})

test('makes a deleted file again with all that is on screen', async () => {
  disk.set(FILE, BOARD)
  await open()
  disk.delete(FILE)
  changeTasks(KEY, adding(task('three', 503)))
  loadTasks(KEY)
  await settled()
  expect(disk.get(FILE)).toContain('- [ ] three\n- [ ] one\n- [ ] two\n')
})

test('never writes to a device that was opened in the meantime', async () => {
  disk.set(FILE, BOARD)
  await open()
  calls.devices = []
  changeTasks(KEY, adding(task('three', 504)))
  useApp.setState({ device: { id: 'd2' } as never })
  await settled()
  expect(calls.devices.filter((d) => d !== 'd1')).toEqual([])
  expect(useTasks.getState().all).toEqual({})
})

test('moves to another place, or uses the file that is there', async () => {
  disk.set(FILE, BOARD)
  await open()
  expect(await keepTasksIn(KEY, '/gone/Tasks.md', 'move')).toBe('missing.')
  expect([board().path, disk.has(FILE)]).toEqual([FILE, true])
  expect(await keepTasksIn(KEY, '/mnt/disk/Home.md', 'move')).toBe(null)
  expect([disk.get('/mnt/disk/Home.md'), disk.has(FILE), useTaskPlaces.getState().all]).toEqual([BOARD, false, { [KEY]: '/mnt/disk/Home.md' }])
  disk.set(FILE, '## To do\n- other\n')
  expect(await keepTasksIn(KEY, FILE, 'use')).toBe(null)
  expect([titles(), disk.has('/mnt/disk/Home.md'), useTaskPlaces.getState().all]).toEqual([['todo other'], true, {}])
})

test('starts a new file without tasks, and leaves the old one alone', async () => {
  await open()
  expect(await keepTasksIn(KEY, FILE, 'new')).toBe(null)
  expect([disk.get(FILE), board().version !== null, useTaskPlaces.getState().all]).toEqual(['# Tasks\n\n## To do\n\n## In progress\n\n## Done\n', true, {}])
  changeTasks(KEY, adding(task('old', 505)))
  await settled()
  const old = disk.get(FILE)
  expect(await keepTasksIn(KEY, '/home/pi/Tasks 2.md', 'new')).toBe(null)
  expect([titles(), disk.get(FILE), useTaskPlaces.getState().all]).toEqual([[], old, { [KEY]: '/home/pi/Tasks 2.md' }])
  changeTasks(KEY, adding(task('new', 506)))
  await settled()
  expect([disk.get(FILE), disk.get('/home/pi/Tasks 2.md')?.includes('- [ ] new')]).toEqual([old, true])
})

test('says so if a chosen file is not there, and does not make an empty one', async () => {
  savePlace(KEY, '/mnt/disk/Tasks.md')
  await open('/mnt/disk/Tasks.md')
  expect([board().gone, board().doc, disk.size]).toEqual([true, null, 0])
})

test('follows the file when it gets a new name or place', () => {
  pathRenamed(FILE, '/home/pi/Notes/Tasks.md')
  expect(useTaskPlaces.getState().all).toEqual({ [KEY]: '/home/pi/Notes/Tasks.md' })
  pathRenamed('/home/pi/Notes', '/home/pi/My notes')
  expect(useTaskPlaces.getState().all).toEqual({ [KEY]: '/home/pi/My notes/Tasks.md' })
  pathRenamed('/home/pi/My notes/Tasks.md', FILE)
  expect(useTaskPlaces.getState().all).toEqual({})
})
