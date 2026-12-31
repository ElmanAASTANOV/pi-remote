/** What only the phone can do and the shared files know nothing of. */
import { backend, newWatch } from '../../src/backend'
import { say } from '../../src/language'
import { heard } from '../../src/said'

async function call<T>(what: string, more?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<T>(what, more).then(heard, (e) => { throw heard(e) })
}
const DEMO = !!import.meta.env.VITE_DEMO

/** Android lets a page read what was copied only through the app. */
export const pasted = (): Promise<string> => (DEMO ? navigator.clipboard.readText() : call('pasted'))

/** Light signs in the bars of Android over a dark page. */
export const ground = (dark: boolean) => { if (!DEMO) void call('ground', { dark }).catch(() => {}) }

/** The screen stays on while something is on its way. */
export const awake = (on: boolean) => { if (!DEMO) void call('awake', { on }).catch(() => {}) }

/** The device lets us in, but the network loses what it says. src/ssh.rs finds out and says so. */
export const losesAnswers = (message: string) => message === say('said.networkLosesAnswers') || (DEMO && location.search.includes('lost'))
/** Tells the device to send its answers without the mark that gets them lost. Needs root. */
export const stopMarks = (on: { id: string; as: string | null }): Promise<void> => (DEMO ? new Promise((done) => setTimeout(done, 2500)) : call('stop_marks', { id: on.id, runAs: on.as }))

/** Sends a line for readGlance() until it is stopped. Then `ended` fails with "stopped". */
export function watchGlance(id: string, seconds: number, onLine: (line: string) => void): { stop: () => void; ended: Promise<void> } {
  if (DEMO) return demoGlance(seconds, onLine)
  const watch = newWatch()
  const ended = (async () => {
    const { Channel } = await import('@tauri-apps/api/core')
    const lines = new Channel<string>()
    lines.onmessage = onLine
    await call('glance', { id, watch, seconds, lines })
  })()
  return { stop: () => backend.stopWatch(watch), ended }
}

function demoGlance(seconds: number, onLine: (line: string) => void) {
  let [work, idle, turn] = [0, 0, 0]
  let timer: ReturnType<typeof setTimeout>
  const say = () => {
    const busy = Math.round(18 + 14 * Math.sin(turn / 2) + 5 * Math.random())
    work += busy
    idle += 100 - busy
    onLine(`cpu ${work} 0 0 ${idle} 0 0 0 0 0 0|426364|${Math.round(262000 + 9000 * Math.sin(turn / 3))}|${45100 + Math.round(900 * Math.sin(turn / 4))}|11300000 17900000|throttled=0x50000`)
    timer = setTimeout(say, turn++ ? seconds * 1000 : 1000)
  }
  timer = setTimeout(say, 300)
  return { stop: () => clearTimeout(timer), ended: new Promise<void>(() => {}) }
}

// ---- new versions of this app, see src/update.rs

export interface Newer { version: string; notes: string; /** In bytes, if GitHub says so. */ size: number | null }
export interface UpdateFacts {
  /** The version that is here already and waits to be installed. */
  here: string | null
  /** The phone is on mobile data, or on a Wi-Fi that counts what you use. */
  costsData: boolean
  /** Built on a computer to try it out, so nothing from GitHub can take its place. */
  tryout: boolean
  /** Android can install without a question. */
  quiet: boolean
}
/** In the demo: ?update has one, =fails can't install it, =offline can't ask, =allow needs a permission first, =mobile costs data, =tryout is a copy from a computer. */
const DEMO_UPDATE = DEMO ? new URLSearchParams(location.search).get('update') : null
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
let demoHere: string | null = null
let demoAllowed = false

export async function newestVersion(): Promise<Newer | null> {
  if (!DEMO) return call('newest_version')
  await wait(700)
  if (DEMO_UPDATE === 'offline') throw 'GitHub did not answer. Check if this phone is online, then try again.'
  return DEMO_UPDATE === null ? null : { version: '0.2.0', notes: 'A home screen with apps of its own\nGroups: drag one app onto another\nA control panel, a pull away from anywhere\nThe app updates itself', size: 17_942_952 }
}
export async function updateFacts(): Promise<UpdateFacts> {
  return DEMO ? { here: demoHere, costsData: DEMO_UPDATE === 'mobile', tryout: DEMO_UPDATE === 'tryout', quiet: true } : call('update_facts')
}
/** `onPart` gets how much of it is here, from 0 to 1. At 1, the phone looks who made it. */
export async function fetchVersion(version: string, onPart: (part: number) => void): Promise<void> {
  if (!DEMO) {
    const { Channel } = await import('@tauri-apps/api/core')
    const part = new Channel<number>()
    part.onmessage = onPart
    return call('fetch_version', { version, part })
  }
  for (let i = 1; i <= 25; i++) { await wait(90); onPart(i / 25) }
  await wait(900)
  if (DEMO_UPDATE === 'fails') throw 'The download is not signed with the key of this app, so it was not installed.'
  demoHere = version
}
/** If all goes well, the app ends here. Else somebody said "no", Android wants to "ask" first, or the user has to "allow" it in the settings. */
export async function placeVersion(asks: boolean): Promise<'done' | 'no' | 'ask' | 'allow'> {
  if (!DEMO) return call('place_version', { asks })
  await wait(1200)
  return DEMO_UPDATE === 'allow' && !demoAllowed ? 'allow' : 'done'
}
/** Opens the page of the phone where the user allows it, and tells if they did. */
export const allowInstalls = (): Promise<boolean> => (DEMO ? wait(500).then(() => (demoAllowed = true)) : call('allow_installs'))

const CHECK = 'owner-check'
export const checksOwner = () => localStorage.getItem(CHECK) !== 'off'
/** Turning it off takes the owner too. */
export async function setChecksOwner(on: boolean): Promise<boolean> {
  if (!on && !(await isOwner('To stop asking before dangerous changes'))) return false
  localStorage.setItem(CHECK, on ? 'on' : 'off')
  return true
}
/** Asks for the finger, face or code of the owner. A phone without a lock can't ask, so there it goes on. */
export async function isOwner(why: string): Promise<boolean> {
  if (DEMO || !checksOwner()) return true
  return (await call<string>('owner', { why }).catch(() => 'no')) !== 'no'
}

declare global {
  interface Window { setBars?: (top: number, bottom: number, typing: boolean) => void }
}
/** The app says how high the bars of Android are, now and at each change. `typing` is true while the keyboard is up. */
export function keepClearOfBars() {
  if (DEMO) return
  const { style, classList } = document.documentElement
  window.setBars = (top, bottom, typing) => {
    style.setProperty('--top', `${top}px`)
    style.setProperty('--bottom', `${bottom}px`)
    classList.toggle('typing', typing)
    if (typing) requestAnimationFrame(() => document.activeElement?.scrollIntoView({ block: 'nearest' }))
  }
  void call<{ top: number; bottom: number }>('bars').then(({ top, bottom }) => window.setBars!(top, bottom, false), () => {})
}
