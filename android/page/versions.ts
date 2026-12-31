/** New versions of this app: looks for them on GitHub as the app starts and twice a day, gets them, and hands them to Android. */
import { create } from 'zustand'
import { say } from '../../src/language'
import { backend, toSshError } from '../../src/backend'
import { bytes } from '../../src/format'
import { isActive, tell, useApp, whenSafe } from '../../src/store'
import { showActions } from './parts'
import { allowInstalls, fetchVersion, newestVersion, placeVersion, updateFacts, type Newer, type UpdateFacts } from './phone'
import { useShells } from './Terminal'

/** What the user chose. */
interface Wishes {
  look: boolean
  /** Installs a new version while nobody uses the app. */
  auto: boolean
  wifiOnly: boolean
  /** Say nothing about this version. */
  skip: string | null
}
interface State extends Wishes {
  /** The one that runs now. */
  version: string | null
  newer: Newer | null
  facts: UpdateFacts | null
  /** `ready`: it is here, and only has to be installed. */
  step: 'idle' | 'looking' | 'loading' | 'checking' | 'ready' | 'placing'
  part: number
  problem: string | null
  lookedAt: number | null
  /** Android needs a permission first, which only the user can give. */
  allow: boolean
}
interface Saved extends Wishes {
  /** The version that ran last time, to notice a new one. */
  ran: string | null
  /** Did not get in. It is not tried again by itself, since each try may cost a large download. */
  failed: string | null
  /** When the user last wanted it installed. Android may end the app as they give the permission. */
  wanted: number
}

const KEY = 'updates'
const TWICE_A_DAY = 12 * 60 * 60 * 1000
/** Whoever looks something up in another app is soon back. */
const AWAY = 60_000
const START: Saved = { look: true, auto: false, wifiOnly: true, skip: null, ran: null, failed: null, wanted: 0 }

function read(): Saved {
  try {
    return { ...START, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    return START
  }
}
const save = (change: Partial<Saved>) => localStorage.setItem(KEY, JSON.stringify({ ...read(), ...change }))

const { look, auto, wifiOnly, skip } = read()
export const useUpdates = create<State>(() => ({ version: null, newer: null, facts: null, step: 'idle', part: 0, problem: null, lookedAt: null, allow: false, look, auto, wifiOnly, skip }))
const { getState: get, setState: set } = useUpdates

/** The new version, if there is one worth talking about. */
export const useNews = () => useUpdates((s) => (s.newer && s.newer.version !== s.skip && !s.facts?.tryout ? s.newer : null))

export function wish(change: Partial<Wishes>) {
  const all = { ...change, ...(change.auto && { look: true }), ...(change.look === false && { auto: false }) }
  set(all)
  save(all)
  if (all.look || all.auto) void lookNow(false)
}

export async function startUpdates() {
  const version = await backend.appVersion()
  const { ran, wanted } = read()
  set({ version })
  save({ ran: version, wanted: 0 })
  if (ran && ran !== version) tell({ text: say('versions.piRemoteNow', { version }) })
  document.addEventListener('visibilitychange', leftOrBack)
  setInterval(() => { if (!document.hidden) lookIfDue() }, 60 * 60 * 1000)
  if (get().look) await lookNow(false)
  // Android ended the app as it got the permission. Go on from there.
  if (Date.now() - wanted < 3 * 60_000 && get().step === 'ready') void place()
}
const lookIfDue = () => { if (get().look && Date.now() - (get().lookedAt ?? 0) > TWICE_A_DAY) void lookNow(false) }

/** Without `byHand`, only a new version is worth a word. */
export async function lookNow(byHand: boolean) {
  if (get().step !== 'idle' && get().step !== 'ready') return
  set({ step: 'looking', problem: null })
  try {
    const newer = await newestVersion()
    const facts = await updateFacts()
    set({ newer, facts, lookedAt: Date.now(), step: newer && facts.here === newer.version ? 'ready' : 'idle' })
  } catch (e) {
    set({ step: 'idle', problem: byHand ? toSshError(e).message : null })
    return
  }
  const { newer, facts, step, auto, wifiOnly, skip } = get()
  if (auto && step === 'idle' && newer && newer.version !== skip && newer.version !== read().failed && !facts!.tryout && !(wifiOnly && facts!.costsData)) await getIt()
}

/** Downloads it and checks who made it. Says if it is here now. */
async function getIt(): Promise<boolean> {
  const { newer, step } = get()
  if (step === 'ready') return true
  if (!newer || step !== 'idle') return false
  set({ step: 'loading', part: 0, problem: null })
  try {
    await fetchVersion(newer.version, (part) => set(part < 1 ? { part } : { part, step: 'checking' }))
    set({ step: 'ready' })
    return true
  } catch (e) {
    // A lost connection says nothing about the version.
    if (get().step === 'checking') save({ failed: newer.version })
    set({ step: 'idle', problem: toSshError(e).message })
    return false
  }
}

/** Ends the app if it works. */
async function place(asks = true) {
  if (get().step !== 'ready' && get().step !== 'placing') return
  set({ step: 'placing', problem: null })
  try {
    const answer = await placeVersion(asks)
    if (answer === 'allow') save({ wanted: Date.now() })
    set({ step: 'ready', allow: answer === 'allow' })
  } catch (e) {
    if (get().newer) save({ failed: get().newer!.version })
    set({ step: 'ready', problem: toSshError(e).message })
  }
}

/** The large button. */
export async function update() {
  const { newer, wifiOnly, step } = get()
  if (!newer) return
  const go = async () => { if (await getIt()) whenSafe('update', () => void place()) }
  if (step !== 'idle') return go()
  const facts = await updateFacts().catch(() => null)
  if (facts) set({ facts })
  if (!facts?.costsData || !wifiOnly) return go()
  showActions({ title: say('versions.areNotWiFi'), note: newer.size ? say('versions.downloadHas', { size: bytes(newer.size) }) : undefined, items: [
    { label: say('versions.downloadAnyway'), icon: 'download', note: say('versions.countsAsMobileData'), run: () => void go() },
    { label: say('versions.waitWiFi'), icon: 'wifi', run: () => {} },
  ] })
}

/** Opens the settings of the phone, and goes on once the user is back from there. */
export async function allow() {
  save({ wanted: Date.now() })
  const allowed = await allowInstalls().catch((e) => { tell({ bad: true, text: toSshError(e).message }); return false })
  save({ wanted: 0 })
  if (!allowed) return
  set({ allow: false })
  void place()
}
export const notNow = () => { save({ wanted: 0 }); set({ allow: false }) }

// ---- by itself, while nobody uses the app

let timer: ReturnType<typeof setTimeout> | undefined
/** Nothing is open that would be lost. */
const isFree = () => { const s = useApp.getState(); return !s.uploads.some(isActive) && ![...s.windows, ...s.leaving].some((w) => w.unsaved) && useShells.getState().all.length === 0 }
function leftOrBack() {
  clearTimeout(timer)
  if (!document.hidden) return lookIfDue()
  timer = setTimeout(() => {
    const { auto, step, newer, skip } = get()
    if (document.hidden && auto && step === 'ready' && newer && newer.version !== skip && newer.version !== read().failed && isFree()) void place(false)
  }, AWAY)
}
