/** The device's clock: reading it again, and setting the time and the time zone. */
import { create } from 'zustand'
import { backend, toSshError, type Target } from './backend'
import { placeOf, readTime, readZones, type TimeFacts } from './probe/time'
import { onDevice, refresh, tell, useApp } from './store'
import { COMPUTER } from './system'

type What = 'auto' | 'clock' | 'zone'

interface State {
  /** How the time gets set. Null until the settings page asked. */
  facts: TimeFacts | null
  zones: string[]
  reading: boolean
  problem: string | null
  /** The change on its way, and the zone if it is one. */
  waiting: { what: What; zone?: string } | null
}

const NOTHING: State = { facts: null, zones: [], reading: false, problem: null, waiting: null }
export const useClock = create<State>(() => NOTHING)
const { getState: get, setState: set } = useClock
const here = () => useApp.getState().device
const admin = () => (useApp.getState().info?.user === 'root' ? null : 'root')

useApp.subscribe((now, before) => {
  if (now.device !== before.device) set(NOTHING)
})

export const macZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone

let turn = 0

/** Reads the clock again, so it is right even if the device set it since we connected. `all` also asks how it gets set. */
export async function loadTime(all = false) {
  const device = here()
  if (!device) return
  const mine = ++turn
  if (all) set({ reading: true, problem: null })
  try {
    const text = await backend.timeFacts(device.id, all)
    const facts = readTime(text)
    if (here() !== device || mine !== turn || !facts) return
    if (all) set({ facts, zones: readZones(text) })
    moveClock(facts)
  } catch (e) {
    // The small panel keeps counting on. Only the settings page says why it knows nothing.
    if (all && here() === device && mine === turn) set({ problem: toSshError(e).message })
  } finally {
    if (all && here() === device) set({ reading: false })
  }
}

function moveClock({ clock }: TimeFacts) {
  const { info, takenAt, live } = useApp.getState()
  if (!info || !live) return
  // The app counts on from the moment it read all values, so the clock has to fit that moment.
  const now = clock.now - (Date.now() - takenAt)
  const by = now - info.clock.now
  const other = clock.zone !== info.clock.zone || clock.offsetMinutes !== info.clock.offsetMinutes
  useApp.setState({ info: { ...info, clock: { ...clock, now }, bootedAt: info.bootedAt && info.bootedAt + by } })
  // The times of jobs and files come from the old clock.
  if (other || Math.abs(by) > 60_000) void refresh()
}

async function change(waiting: NonNullable<State['waiting']>, run: (on: Target) => Promise<void>, notice: Parameters<typeof tell>[0]): Promise<boolean> {
  const device = here()
  if (!device || get().waiting) return false
  set({ waiting })
  let done = false
  try {
    await onDevice(admin(), run)
    done = true
  } catch (e) {
    const { kind, message } = toSshError(e)
    if (here() === device && kind !== 'stopped') tell({ bad: true, text: `${message}.`.replace(/\.\.$/, '.') })
  }
  if (here() !== device) return false
  await loadTime(true)
  if (here() !== device) return false
  set({ waiting: null })
  if (done) tell(notice)
  return done
}

export const setAuto = (on: boolean) =>
  change({ what: 'auto' }, (to) => backend.setAutoTime(to, on), { text: on ? 'The device sets its time from the internet.' : 'The device no longer sets its time from the internet.' })

/** `to` is a date and time in the device's zone. Null for the time of this Mac. */
export const setClock = (to: string | null) =>
  change({ what: 'clock' }, (on) => backend.setClock(on, to), { text: to ? 'The device has a new date and time.' : `The device now has the time of this ${COMPUTER}.` })

export function setZone(zone: string, undo = true): Promise<boolean> {
  const before = useApp.getState().info?.clock.zone
  return change({ what: 'zone', zone }, (on) => backend.setTimeZone(on, zone), {
    text: `The device now uses the time of ${placeOf(zone).place}.`,
    action: undo && before && before !== zone ? { label: 'Undo', run: () => void setZone(before, false) } : undefined,
  })
}
