/** Lets the processor run a little faster: a trial start, a test under full load, and only then for good. */
import { create } from 'zustand'
import { say, sentences } from './language'
import { backend, toSshError, type Speed } from './backend'
import { goAndWait } from './power'
import { onDevice, tell, useApp } from './store'

interface State {
  /** Undefined until the device answers. Null if there is nothing to offer. */
  speed: Speed | null | undefined
  open: boolean
  /** When the test began. */
  testing: number | null
  result: { good: boolean; title: string; text: string } | null
}

export const TEST_SECONDS = 20
const NOTHING: State = { speed: undefined, open: false, testing: null, result: null }
export const useSpeed = create<State>(() => NOTHING)
const { getState: get, setState: set } = useSpeed
const here = () => useApp.getState().device
const admin = () => (useApp.getState().info?.user === 'root' ? null : 'root')

useApp.subscribe((now, before) => {
  if (now.device !== before.device) set(NOTHING)
})

export const faster = (s: Speed, percent: number) => Math.floor((s.normal * (100 + percent)) / 100)
/** It runs with the new speed, but only until its next start. */
export const onTrial = (s: Speed) => s.trial !== null && Math.abs(s.now - faster(s, s.trial)) <= 4

export async function loadSpeed() {
  const device = here()
  if (!device) return
  try {
    const speed = await backend.speed(device.id)
    if (here() === device) set({ speed })
  } catch { /* The page is complete without it. */ }
}

const failed = (e: unknown, title: string) => {
  const { kind, message } = toSshError(e)
  set({ testing: null, ...(kind !== 'stopped' && { result: { good: false, title, text: message } }) })
}

export async function trySpeed(percent: number) {
  const device = here()
  set({ open: false, result: null })
  if (!(await goAndWait((on) => backend.trySpeed(on, percent), true)) || here() !== device) return
  await loadSpeed()
  const { speed } = get()
  if (speed && onTrial(speed)) return void test()
  // Nobody restarts it: a start at the old speed is what it just did.
  await onDevice(admin(), (on) => backend.settleSpeed(on, 'drop')).catch(() => {})
  await loadSpeed()
  set({ open: true, result: { good: false, title: say('speed.runsOldSpeed'), text: say('speed.newSpeedDidNot') } })
}

/** Tests the speed on trial, and keeps it if all goes well. */
export async function test() {
  const device = here()
  const { speed } = get()
  if (!device || !speed || get().testing) return
  set({ open: true, result: null, testing: Date.now() })
  try {
    const { heat, problem } = await onDevice(admin(), (on) => backend.testSpeed(on))
    if (here() !== device) return
    await onDevice(admin(), (on) => backend.settleSpeed(on, problem ? 'drop' : 'keep'))
    if (here() !== device) return
    const warm = heat !== null && say('speed.gotCWarmTest', { heat: Math.round(heat) })
    set({ testing: null, result: problem
      ? { good: false, title: say('speed.notSafeDevice'), text: say('speed.appDidNotKeep', { problem }) }
      : { good: true, title: say('speed.mhzItIs', { now: speed.now }), text: sentences(say('speed.devicePassedTestKeeps'), warm) } })
  } catch (e) {
    if (here() === device) failed(e, say('speed.notKept'))
  }
  void loadSpeed()
}

export async function backToNormal() {
  const host = useApp.getState().info?.host
  set({ open: false, result: null })
  try {
    await onDevice(admin(), (on) => backend.settleSpeed(on, 'normal'))
  } catch (e) {
    return failed(e, say('speed.notChanged')), set({ open: true })
  }
  if (await goAndWait((on) => backend.power(on, false))) tell({ text: say('speed.runsNormalSpeed', { host }) })
  void loadSpeed()
}
