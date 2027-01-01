/**
 * The other side of the window of an app from the Store. The window runs in a closed box (src-tauri/src/closed.rs) and can
 * only ask here. This does what the app may do, and keeps it to the rules for connections:
 *
 * - An app never gets a connection. Its requests run one after the other, so it takes no more than one place.
 * - At most 30 requests in a minute reach the device. What comes sooner waits.
 * - Nothing is read while nobody sees the window. Saving always goes through.
 * - What several apps want to know at the same moment is read once.
 */
import { LANGUAGE, say } from './language'
import { backend, newWatch, toSshError, type Asked, type SshError, type Target } from './backend'
import { chooseFile, give, givenTo, mayUse, wholePath } from './appFiles'
import { useThere, type StoreApp } from './apps'
import { parentOf } from './files'
import { settledAt } from './folders'
import { useMonitor } from './monitor'
import { loadPeople, usePeople } from './people'
import { askedOf, saveAnswer, service } from './programs'
import type { Observed } from './probe/monitor'
import { followPulse } from './pulse'
import { ask, fileName, filesChanged, onDevice, tell, useApp } from './store'

const IN_A_MINUTE = 30
const MINUTE = 60_000
/** Nobody has so many things to ask. Then the app has a fault, and more would only fill the memory. */
const MOST_WAIT = 200
const MOST_TEXT = 2 * 1024 * 1024
const MOST_KEPT = 64 * 1024
const MOST_ASKED = 64 * 1024
/** Before it asks a device again that went away. */
const TRY_AGAIN = 4000

type Kind = 'missing' | 'exists' | 'changed' | 'denied' | 'invalid' | 'stopped' | 'other'
const refusal = (kind: Kind, message: string) => ({ kind, message })
export interface Picked { path: string; exists: boolean }
/** With one ending the user may also name a new file. */
export interface PickWish { title: string; path: string; endings: string[]; as: string | null }
export interface BoxItem { label: string; on?: boolean; icon?: string; note?: string; bad?: boolean; disabled?: boolean }
export interface Press { key: string; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean }

/** What a computer and a phone do in their own ways. */
export interface Room {
  menu(items: (BoxItem | null)[], at: { x: number; y: number; title?: string; note?: string }): Promise<number | null>
  pick(wish: PickWish): Promise<Picked | null>
  open(path: string): void
  unsaved(on: boolean): void
  touched?(): void
  moved?(x: number, y: number, buttons: number): void
  press?(key: Press): void
  /** How many things lie over the page of the app. */
  layers?(count: number): void
  buzz?(ms: number): void
}
export interface Guest { app: StoreApp; device: string; as: string | null; user: string; home: string; phone: boolean; vars: Record<string, string>; room: Room; /** The file it was opened with. */ opened?: string | null }

// ---- the line of each app, however many windows it has

interface Work { box: Box; write: boolean; run: () => Promise<unknown>; done: (value: unknown) => void; fail: (e: unknown) => void }
interface Line { waiting: Work[]; busy: boolean; times: number[]; timer: ReturnType<typeof setTimeout> | undefined }
const lines = new Map<string, Line>()
const lineOf = (app: string) => lines.get(app) ?? lines.set(app, { waiting: [], busy: false, times: [], timer: undefined }).get(app)!

function next(line: Line) {
  if (line.busy) return
  const at = line.waiting.findIndex((w) => w.write || w.box.isSeen)
  if (at < 0) return
  const now = Date.now()
  line.times = line.times.filter((t) => now - t < MINUTE)
  // Whoever closed the window waits for this last change to be saved.
  if (line.times.length >= IN_A_MINUTE && !line.waiting[at]!.box.leaves) {
    line.timer ??= setTimeout(() => { line.timer = undefined; next(line) }, line.times[0]! + MINUTE - now)
    return
  }
  const [work] = line.waiting.splice(at, 1)
  line.busy = true
  line.times.push(now)
  void work!.run().then(work!.done, work!.fail).finally(() => { line.busy = false; next(line) })
}

// ---- reading once for all who ask at the same moment

const reading = new Map<string, Promise<unknown>>()
function once<T>(key: string, read: () => Promise<T>): Promise<T> {
  const now = reading.get(key) as Promise<T> | undefined
  if (now) return now
  const mine = read().finally(() => reading.delete(key))
  reading.set(key, mine)
  return mine
}

/** Who can sign in. The list that the settings read is good enough. */
async function people(): Promise<string[]> {
  if (!usePeople.getState().people) await once('people', loadPeople)
  const { people, problem } = usePeople.getState()
  if (!people) throw refusal('other', problem ?? say('box.deviceDidNotSay'))
  return people.all.filter((p) => p.canSignIn && p.name !== 'root').map((p) => p.name)
}

// ---- what an app keeps on this computer

const KEPT = 'appKept'
function keptOf(key: string): Record<string, unknown> {
  try {
    return JSON.parse(localStorage.getItem(KEPT) ?? '{}')[key] ?? {}
  } catch {
    return {}
  }
}
function keep(key: string, what: Record<string, unknown>) {
  let all: Record<string, unknown> = {}
  try {
    all = JSON.parse(localStorage.getItem(KEPT) ?? '{}')
  } catch { /* begin again */ }
  if (Object.keys(what).length) all[key] = what
  else delete all[key]
  localStorage.setItem(KEPT, JSON.stringify(all))
}
export const forgetKept = (device: string, app: string) => keep(`${device}/${app}`, {})

// ---- one window

const text = (value: unknown, most = 4096) => {
  if (typeof value !== 'string' || value.length > most) throw refusal('invalid', say('box.appAskedSomethingWrong'))
  return value
}
const number = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0)
type Request = Record<string, unknown> & { id?: number; do: string }

export class Box {
  isSeen = true
  leaves = false
  private port: MessagePort | null = null
  private stopStatus: (() => void) | null = null
  private wantsStatus = false
  /** A file that came before the page was there. */
  private early: string | null = null
  /** What the app follows, and the stream that does it while somebody looks. */
  private followed: Asked | null = null
  private watch: number | null = null
  private retry: ReturnType<typeof setTimeout> | undefined
  private ended = false
  /** The files it made or deleted itself are no news to it. */
  private filesVersion = useApp.getState().filesVersion

  constructor(private frame: HTMLIFrameElement, private guest: Guest) {
    const { model, memory } = useApp.getState().info ?? {}
    const device = { name: useApp.getState().info?.host ?? '', model: model ?? null, chip: useThere.getState().machine, memory: memory?.total ?? 0, user: guest.user, home: guest.home, phone: guest.phone }
    frame.setAttribute('sandbox', 'allow-scripts allow-forms')
    // It has to be there before the frame is, or the page inside never gets it.
    frame.name = JSON.stringify({ kit: 1, language: LANGUAGE === 'test' ? 'en' : LANGUAGE, device, vars: guest.vars, kept: keptOf(this.keptKey), ...(guest.opened && { opened: guest.opened }) })
    addEventListener('message', this.greet)
  }

  private get keptKey() { return `${this.guest.device}/${this.guest.app.id}` }

  /** The page says that it is there, and gets the one line it can speak on. */
  private greet = (e: MessageEvent) => {
    if (!e.source || e.source !== this.frame.contentWindow || e.data !== 'kit') return
    this.port?.close()
    this.guest.room.layers?.(0)
    const line = new MessageChannel()
    this.port = line.port1
    this.port.onmessage = ({ data }) => { if (data && typeof data === 'object') this.hear(data as Request) }
    ;(e.source as Window).postMessage('kit', '*', [line.port2]) // the box has no origin of its own to name here
    if (!this.isSeen) this.say({ is: 'seen', seen: false })
    if (this.early) this.file(this.early)
    this.early = null
  }

  private say(event: object) { this.port?.postMessage(event) }

  // ---- what the screen tells it

  /** The window came to the front, or files changed somewhere else in Pi Remote. */
  front(filesVersion?: number) {
    if (filesVersion !== undefined) {
      if (filesVersion === this.filesVersion) return
      this.filesVersion = filesVersion
    }
    this.say({ is: 'front' })
  }
  seen(seen: boolean) {
    if (seen === this.isSeen) return
    this.isSeen = seen
    this.say({ is: 'seen', seen })
    this.followStatus()
    this.followProgram()
    if (seen) next(lineOf(this.guest.app.id))
  }
  /** The window is closed, and only what is not saved yet keeps it alive. */
  leave(leaves: boolean) {
    this.leaves = leaves
    this.seen(!leaves)
    next(lineOf(this.guest.app.id))
  }
  back() { this.say({ is: 'back' }) }
  /** Another file to show. The user gave it to the app already. */
  file(path: string) { if (this.port) this.say({ is: 'file', path }); else this.early = path }
  /** Somebody holds a file over the window that it could open. */
  hover(over: boolean) { this.say({ is: 'hover', over }) }
  wear(vars: Record<string, string>) { this.say({ is: 'vars', vars }) }
  end() {
    this.ended = true
    removeEventListener('message', this.greet)
    this.port?.close()
    this.stopStatus?.()
    this.followed = null
    this.followProgram()
    const line = lineOf(this.guest.app.id)
    line.waiting = line.waiting.filter((w) => w.box !== this)
  }

  // ---- what it asks

  private hear(r: Request) {
    const { room } = this.guest
    if (r.id === undefined) {
      if (r.do === 'touched') room.touched?.()
      if (r.do === 'moved') room.moved?.(number(r.x), number(r.y), number(r.buttons))
      if (r.do === 'key') room.press?.({ key: String(r.key), ctrlKey: !!r.ctrl, shiftKey: !!r.shift, altKey: !!r.alt, metaKey: !!r.meta })
      if (r.do === 'unsaved') room.unsaved(!!r.on)
      if (r.do === 'layers') room.layers?.(number(r.count))
      if (r.do === 'buzz') room.buzz?.(Math.min(40, Math.max(0, number(r.ms))))
      return
    }
    const answer = (more: object) => { if (!this.ended) this.port?.postMessage({ id: r.id, ...more }) }
    this.answer(r).then((ok) => answer({ ok }), (e) => {
      const { kind, message } = 'kind' in Object(e) ? (e as { kind: string; message: string }) : toSshError(e)
      const known = ['missing', 'exists', 'changed', 'denied', 'invalid', 'stopped'].includes(kind)
      answer({ error: { kind: known ? kind : 'other', message } })
    })
  }

  private async answer(r: Request): Promise<unknown> {
    const { app, device, as, room } = this.guest
    const given = () => givenTo(device, as, app.id)
    switch (r.do) {
      case 'read': {
        const path = this.path(r.path, false)
        return this.line(false, () => once(`${device} ${as} ${path}`, async () => {
          await settledAt(path)
          const file = await this.on((to) => backend.readText(to, path))
          return { text: file.text, version: file.version, writable: file.writable }
        }))
      }
      case 'write': {
        const [path, words, version] = [this.path(r.path, true), text(r.text, MOST_TEXT), text(r.version)]
        return this.line(true, async () => ({ version: (await this.on((to) => backend.writeText(to, path, words, version, false))).version }))
      }
      case 'create': {
        const [path, words] = [this.path(r.path, true), text(r.text, MOST_TEXT)]
        return this.line(true, async () => {
          await this.on((to) => backend.newFile(to, parentOf(path), fileName(path)))
          const { version } = await this.on((to) => backend.writeText(to, path, words, '', true))
          this.changedFiles()
          return { version }
        })
      }
      case 'trash': {
        const path = this.path(r.path, true)
        return this.line(true, async () => {
          const { failed } = await this.on((to) => backend.trash(to, parentOf(path), [fileName(path)]))
          if (failed[0]) throw refusal('other', failed[0].message)
          this.changedFiles()
        })
      }
      case 'people':
        this.needs('people')
        return usePeople.getState().people ? people() : this.line(false, people)
      case 'status':
        this.needs('status')
        this.wantsStatus = !!r.on
        return this.followStatus()
      case 'pick': {
        const endings = (Array.isArray(r.ending) ? r.ending : [r.ending]).slice(0, 20).map(String).filter((e) => /^\.[\w.-]{1,20}$/.test(e))
        const picked = await room.pick({ title: text(r.title, 200), path: wholePath(text(r.path), this.guest.home) ?? this.guest.home, endings, as })
        if (picked) give(device, as, app.id, picked.path)
        return picked
      }
      case 'use':
        return chooseFile(device, as, app.id, r.path === null ? null : this.path(r.path, false))
      case 'used': return given().used ?? null
      case 'open': return room.open(this.path(r.path, false))
      case 'ask': {
        const asked = this.asked(r)
        return this.line(false, async () => {
          const said = this.said(await this.on((to) => backend.appAsk(to, asked)))
          if (said.error) throw said.error
          return said.ok
        })
      }
      case 'follow':
        this.followed = null
        this.followProgram()
        if (r.name === null) return
        this.followed = this.asked(r)
        return this.followProgram()
      // The user chooses the place, and then it goes like any other file that is saved.
      case 'save': return saveAnswer(this.asked(r), text(r.title, 200), as)
      case 'service': {
        if (app.type !== 'service') throw refusal('invalid', say('box.noService', { name: app.name }))
        const to = text(r.to, 20)
        if (to === 'address') return service.address(app, this.guest.phone)
        if (to === 'instances') return service.instances(app)
        if (to !== 'state' && to !== 'start' && to !== 'stop') throw refusal('invalid', say('box.serviceCanOnlyStart'))
        // It acts as the one who signed in, or as root, whoever this window belongs to.
        return this.line(to !== 'state', () => this.away() ?? service[to](app))
      }
      case 'keep': {
        const [key, all] = [text(r.key, 100), keptOf(this.keptKey)]
        if (r.value === undefined) delete all[key]
        else all[key] = r.value
        if (JSON.stringify(all).length > MOST_KEPT) throw refusal('invalid', say('box.appKeepsTooMuch'))
        return keep(this.keptKey, all)
      }
      case 'tell': return this.tell(text(r.text, 1000), !!r.bad, r.button === undefined ? undefined : text(r.button, 60))
      case 'menu': return this.menu(r)
      case 'question': return this.question(text(r.title, 200), text(r.text, 2000), r.answers, r.safe)
      default: throw refusal('invalid', say('box.piRemoteKnowsNo', { value: String(r.do).slice(0, 40) }))
    }
  }

  /** Lets work for the device wait for its turn. */
  private line(write: boolean, run: () => Promise<unknown>): Promise<unknown> {
    const line = lineOf(this.guest.app.id)
    if (line.waiting.length >= MOST_WAIT) return Promise.reject(refusal('other', say('box.asksTooMuchOnce', { name: this.guest.app.name })))
    return new Promise((done, fail) => {
      line.waiting.push({ box: this, write, run, done, fail })
      next(line)
    })
  }
  /** A question for the program of the app, about nothing but a file that the app may read. */
  private asked(r: Request): Asked {
    const file = r.file === undefined || r.file === null ? null : this.path(r.file, false)
    const asked = askedOf(this.guest.app, text(r.name, 60), r.data, file)
    text(asked.question, MOST_ASKED)
    return asked
  }
  private said(line: string): { ok?: unknown; error?: { kind: string; message: string }; end?: boolean } {
    try {
      const said = JSON.parse(line)
      if (said && typeof said === 'object') return said
    } catch { /* said below */ }
    throw refusal('other', say('box.programGaveNoAnswer', { name: this.guest.app.name }))
  }
  /** Runs the stream while somebody sees the window. When they come back it begins anew. */
  private followProgram() {
    clearTimeout(this.retry)
    if (this.watch !== null) backend.stopWatch(this.watch)
    this.watch = null
    const asked = this.followed
    if (!asked || !this.isSeen || this.ended) return
    const watch = (this.watch = newWatch())
    const mine = () => this.watch === watch
    const fail = (error: { kind: string; message: string }) => {
      if (!mine()) return
      this.watch = null
      this.followed = null
      this.say({ is: 'part', error })
    }
    const run = () => this.on((to) => backend.appFollow(to, watch, asked, (some) => {
      for (const line of some.split('\n')) {
        if (!line || !mine()) continue
        try {
          const { ok, error, end } = this.said(line)
          if (end) fail(refusal('stopped', say('box.itEnded')))
          else if (error) fail(error)
          else this.say({ is: 'part', ok })
        } catch (e) { fail(e as ReturnType<typeof refusal>) }
      }
    })).catch((e) => {
      if (!mine()) return
      const error = toSshError(e)
      if (!['dropped', 'unreachable', 'full'].includes(error.kind)) return fail(error)
      this.watch = null
      this.retry = setTimeout(() => this.followProgram(), TRY_AGAIN)
    })
    // It counts as one request, and then holds up no other one.
    void this.line(false, async () => { if (mine()) void run() }).catch(fail)
  }

  /** Work that waited must not reach another device. */
  private on<T>(run: (on: Target) => Promise<T>): Promise<T> {
    return this.away() ?? onDevice(this.guest.as, run)
  }
  private away(): Promise<never> | null {
    return this.ended || useApp.getState().device?.id !== this.guest.device ? Promise.reject({ kind: 'stopped', message: say('box.leftDevice') } satisfies SshError) : null
  }
  private path(value: unknown, change: boolean): string {
    const { app, device, as, home } = this.guest
    const path = wholePath(text(value), home)
    if (!path) throw refusal('invalid', say('box.notWholePath'))
    if (!mayUse(app.may, givenTo(device, as, app.id), home, path, change)) throw refusal('denied', say(change ? 'box.mayNotChange' : 'box.mayNotRead', { name: app.name, path }))
    return path
  }
  private needs(right: string) {
    if (!this.guest.app.may.includes(right)) throw refusal('denied', say('box.mayNotAsk', { name: this.guest.app.name, right }))
  }
  private changedFiles() {
    this.filesVersion = useApp.getState().filesVersion + 1
    filesChanged()
  }

  private followStatus() {
    const wanted = this.wantsStatus && this.isSeen && !this.ended
    if (wanted === !!this.stopStatus) return
    if (!wanted) { this.stopStatus!(); this.stopStatus = null; return }
    this.stopStatus = followStatus(this.guest.device, (status) => this.say({ is: 'status', status }))
  }

  private tell(words: string, bad: boolean, button?: string) {
    return new Promise<boolean>((done) => {
      const notice = { text: words, bad, ...(button && { action: { label: button, run: () => done(true) } }) }
      tell(notice)
      const stop = useApp.subscribe((s) => { if (s.notice !== notice) { stop(); setTimeout(() => done(false)) } }) // a click comes first
    })
  }
  private question(title: string, words: string, answers: unknown, safe: unknown) {
    const labels = Array.isArray(answers) ? answers.slice(0, 3).map((a) => text(a, 60)) : []
    if (!labels.length) throw refusal('invalid', say('box.questionNeedsAnswers'))
    // An app that does not say which one is safe speaks English.
    const isSafe = (label: string, i: number) => (typeof safe === 'number' ? i === safe : /^(Cancel|Go back|Keep|Not now)$/.test(label))
    return new Promise<number | null>((done) => {
      const question = { title, text: words, answers: labels.map((label, i) => ({ label, ...(isSafe(label, i) && { is: 'safe' as const }), run: () => done(i) })) }
      ask(question)
      const stop = useApp.subscribe((s) => { if (s.question !== question) { stop(); setTimeout(() => done(null)) } })
      this.takeFocus()
    })
  }
  private async menu(r: Request) {
    const items = Array.isArray(r.items) ? r.items.slice(0, 60).map((i) => (i === null ? null : { label: text(i.label, 200), on: i.on === undefined ? undefined : !!i.on, icon: typeof i.icon === 'string' ? i.icon : undefined, note: typeof i.note === 'string' ? i.note.slice(0, 200) : undefined, bad: !!i.bad, disabled: !!i.disabled })) : []
    if (!items.some(Boolean)) throw refusal('invalid', say('box.menuNeedsSomethingChoose'))
    const chosen = this.guest.room.menu(items, { x: number(r.x), y: number(r.y), title: typeof r.title === 'string' ? r.title.slice(0, 200) : undefined, note: typeof r.note === 'string' ? r.note.slice(0, 200) : undefined })
    this.takeFocus()
    return chosen
  }
  /** So that the keys go to what lies over the window now. */
  private takeFocus() {
    setTimeout(() => { if (document.activeElement === this.frame) { this.frame.blur(); window.focus() } })
  }
}

/** Load, memory and heat, in the words of the kit. The System Monitor reads the same and more, so while it is open its readings do. */
export function followStatus(device: string, hear: (status: object) => void): () => void {
  let stop: (() => void) | null = null
  const send = (now: Observed) => {
    const last = now.samples.at(-1)
    if (!last) return
    const disks = (useApp.getState().info?.volumes ?? []).map((v) => ({ name: v.mount, used: v.used, size: v.size }))
    hear({ cpu: last.cpu / 100, memory: now.memory.total ? now.memory.used / now.memory.total : 0, temperature: last.temperature, disks })
  }
  const check = () => {
    const { live, now } = useMonitor.getState()
    if (live && now) send(now)
    if (live === !stop) return
    if (live) { stop!(); stop = null }
    else stop = followPulse(device, send)
  }
  check()
  const end = useMonitor.subscribe(check)
  return () => { end(); stop?.() }
}
