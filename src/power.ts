/** Restarting the device, waiting for it, and shutting it down. */
import { backend, toSshError, type SshError, type Target } from './backend'
import { ask, isActive, leaveNow, losses, onDevice, refresh, tell, useApp } from './store'

/** How often to look for the device while it restarts. */
const LOOK = 3000
/** What to expect of a device that is off or still starting. All else means it answered. */
const AWAY: SshError['kind'][] = ['unreachable', 'dropped', 'notFound', 'full', 'other']

const { getState: app, setState: set } = useApp
const admin = () => (app().info?.user === 'root' ? null : 'root')
const name = () => app().info?.host ?? app().device?.name ?? 'the device'
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

export function askToRestart() {
  const uploading = app().uploads.some(isActive)
  ask({
    title: `Restart ${name()}?`,
    text: `All programs on it stop, also those in the Terminal${uploading ? ', and the upload stops' : ''}. Your windows and text that is not saved stay here. The device is usually back in a minute or two.`,
    answers: [{ label: 'Cancel' }, { label: 'Restart', run: () => void restart() }],
  })
}

export function askToShutDown() {
  const lost = losses(app())
  ask({
    title: `Shut down ${name()}?`,
    text: `All programs on it stop${lost.length ? `, ${lost.join(', and ')}` : ''}. You can't start it again from here: somebody has to unplug it and plug it in again.`,
    answers: [{ label: 'Shut down', run: () => void shutDown() }, { label: 'Cancel' }],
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
    if (app().device === device && kind !== 'stopped') tell({ bad: true, text: `Still running. ${message}.`.replace(/\.\.$/, '.') })
    return null
  }
}

async function shutDown() {
  const host = name()
  if ((await order((on) => backend.power(on, true))) === null) return
  leaveNow()
  ask({
    title: `${host} is shutting down`,
    text: 'Wait until its green light stays off, about 15 seconds, before you unplug it. To start it again, plug it back in.',
    answers: [{ label: 'OK' }],
  })
}

async function restart() {
  const host = name()
  if (await goAndWait((on) => backend.power(on, false))) tell({ text: `${host} is back.` })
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
