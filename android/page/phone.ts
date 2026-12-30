/** What only the phone can do and the shared files know nothing of. */
import { backend, newWatch } from '../../src/backend'

async function call<T>(what: string, more?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<T>(what, more)
}
const DEMO = !!import.meta.env.VITE_DEMO

/** Android lets a page read what was copied only through the app. */
export const pasted = (): Promise<string> => (DEMO ? navigator.clipboard.readText() : call('pasted'))

/** Light signs in the bars of Android over a dark page. */
export const ground = (dark: boolean) => { if (!DEMO) void call('ground', { dark }).catch(() => {}) }

/** The screen stays on while something is on its way. */
export const awake = (on: boolean) => { if (!DEMO) void call('awake', { on }).catch(() => {}) }

/** The device lets us in, but the network loses what it says. src/ssh.rs finds out and says it with these words. */
export const losesAnswers = (message: string) => message.startsWith('Your network loses the answers') || (DEMO && location.search.includes('lost'))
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
