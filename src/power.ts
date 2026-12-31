/** Restarting the device, waiting for it, and shutting it down. */
import { say } from './language'
import { backend, toSshError, type SshError, type Target } from './backend'
import { ask, isActive, leaveNow, losses, onDevice, refresh, tell, useApp } from './store'

/** How often to look for the device while it restarts. */
const LOOK = 3000
/** What to expect of a device that is off or still starting. All else means it answered. */
const AWAY: SshError['kind'][] = ['unreachable', 'dropped', 'notFound', 'full', 'other']

const { getState: app, setState: set } = useApp
const admin = () => (app().info?.user === 'root' ? null : 'root')
const name = () => app().info?.host ?? app().device?.name ?? say('power.theDevice')
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

export function askToRestart() {
  const uploading = app().uploads.some(isActive)
  ask({
    title: say('power.restart', { name: name() }),
    text: say(uploading ? 'power.restartStopsUpload' : 'power.restartStops'),
    answers: [{ label: say('power.cancel') }, { label: say('power.restart2'), run: () => void restart() }],
  })
}

export function askToShutDown() {
  const { files, copies } = losses(app())
  ask({
    title: say('power.shutDown', { name: name() }),
    text: files ? say(copies ? 'power.shutDownBoth' : 'power.shutDownFiles', { files }) : say(copies ? 'power.shutDownCopies' : 'power.shutDownStops'),
    answers: [{ label: say('power.shutDown2'), is: 'harm', run: () => void shutDown() }, { label: say('power.cancel') }],
  })
}

/** Sends the order. Returns the number of the present start, or null if the device refused. */
async function order(send: (on: Target) => Promise<string>): Promise<string | null> {
  const { device } = app()
  if (!device || app().away) return null
  try {
    const start = await onDevice(admin(), send)
    return app().device === device ? start : null
  } catch (e) {
    const { kind, message } = toSshError(e)
    if (app().device === device && kind !== 'stopped') tell({ bad: true, text: say('power.stillRunning', { message }).replace(/\.\.$/, '.') })
    return null
  }
}

async function shutDown() {
  const host = name()
  if ((await order((on) => backend.power(on, true))) === null) return
  leaveNow()
  ask({
    title: say('power.shuttingDown', { host }),
    text: say('power.waitUntilGreenLight'),
    answers: [{ label: say('word.ok') }],
  })
}

async function restart() {
  const host = name()
  if (await goAndWait((on) => backend.power(on, false))) tell({ text: say('power.isBack', { host }) })
}

/** Restarts the device and shows that it is away until it answers again. False if it did not go, or somebody left meanwhile. */
export async function goAndWait(send: (on: Target) => Promise<string>, trial = false): Promise<boolean> {
  const { device } = app()
  const before = await order(send)
  if (before === null || !device) return false
  app().uploads.filter(isActive).forEach((u) => backend.stopUpload(u.id))
  const since = Date.now()
  const mine = () => app().away?.since === since
  set({ away: { since, gone: false, trial } })
  let odd = 0
  for (;;) {
    await wait(LOOK)
    if (!mine()) return false
    try {
      const back = await backend.cameBack(device.id, before)
      if (!mine()) return false
      odd = 0
      if (back) break
    } catch (e) {
      if (!mine()) return false
      set({ away: { since, gone: true, trial } })
      // While it starts, a device may turn everybody away for a moment. If it goes on, the usual questions have to come up.
      odd = AWAY.includes(toSshError(e).kind) ? 0 : odd + 1
      if (odd > 3) break
    }
  }
  set({ away: null })
  await refresh()
  return app().device === device && app().live && !app().error
}
