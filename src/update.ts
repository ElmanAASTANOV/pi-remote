/** New versions of this app: looks for them on GitHub when the app starts, and installs them if the user says so. */
import { create } from 'zustand'
import { backend, toSshError } from './backend'
import { restartApp, useApp } from './store'

interface State {
  /** The version that runs now. */
  version: string | null
  newer: { version: string; notes: string } | null
  step: 'idle' | 'looking' | 'loading' | 'ready'
  /** How much of the download is here, from 0 to 1. */
  part: number
  problem: string | null
  /** When GitHub answered last. */
  lookedAt: number | null
  /** True while the card in the corner shows. */
  open: boolean
  /** Look for a new version when the app starts. */
  look: boolean
  /** Install a new version without asking. */
  auto: boolean
}

const KEY = 'updates'
/** The app may stay open for weeks. */
const AGAIN = 12 * 60 * 60 * 1000

function wishes(): Pick<State, 'look' | 'auto'> {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return { look: saved.look !== false, auto: saved.auto === true }
  } catch {
    return { look: true, auto: false }
  }
}

export const useUpdate = create<State>(() => ({ version: null, newer: null, step: 'idle', part: 0, problem: null, lookedAt: null, open: false, ...wishes() }))
const { getState: get, setState: set } = useUpdate

function save(change: Partial<Pick<State, 'look' | 'auto'>>) {
  set(change)
  const { look, auto } = get()
  localStorage.setItem(KEY, JSON.stringify({ look, auto }))
}

export async function startUpdates() {
  set({ version: await backend.appVersion() })
  const lookNow = () => { if (get().look) void look(false) }
  lookNow()
  setInterval(lookNow, AGAIN)
}

/** Without `byHand` it only speaks up if there is something new. */
export async function look(byHand: boolean) {
  if (get().step !== 'idle') return
  set({ step: 'looking', problem: null })
  try {
    const newer = await backend.lookForUpdate()
    set({ step: 'idle', newer, lookedAt: Date.now() })
    if (!newer) return
    if (get().auto) await install()
    else set({ open: true })
  } catch (e) {
    set({ step: 'idle', problem: byHand ? toSshError(e).message : null })
  }
}

/** From the Mac's menu bar. The card shows at once, to say what goes on. */
export function lookByHand() {
  set({ open: true })
  return look(true)
}

export async function install() {
  if (get().step !== 'idle' || !get().newer) return
  set({ step: 'loading', part: 0, problem: null })
  try {
    await backend.installUpdate((part) => set({ part }))
    set({ step: 'ready', open: true })
  } catch (e) {
    set({ step: 'idle', problem: toSshError(e).message, open: true })
  }
}

/** Installs what the user asked for, and starts it at once if nothing is open that a restart would close. */
export async function installAndStart() {
  await install()
  const { device, question } = useApp.getState()
  if (get().step === 'ready' && !device && !question) restartApp()
}

export const setLook = (look: boolean) => save(look ? { look } : { look, auto: false })

export function setAuto(auto: boolean) {
  save(auto ? { auto, look: true } : { auto })
  if (auto) void install()
}

export const hideCard = () => set({ open: false })
