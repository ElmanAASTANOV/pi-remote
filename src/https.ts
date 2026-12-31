/** The Certificates page: addresses with https for apps, and the certificates on the device. */
import { create } from 'zustand'
import { say } from './language'
import { backend, toSshError } from './backend'
import { refused } from './guard'
import { admin } from './manager'
import { freePort, readHttps, safeUrl, type Https } from './probe/https'
import { onDevice, tell, useApp } from './store'

interface State {
  facts: Https | null
  problem: string | null
  /** What has a change on its way: ports of apps and names of certificates. */
  busy: ReadonlySet<number | string>
  /** The page where the owner of the network has to allow https first, and the app that waits for it. */
  ask: { link: string; title: string; port: number } | null
}
const NOTHING: State = { facts: null, problem: null, busy: new Set(), ask: null }
export const useHttps = create<State>(() => NOTHING)
const { getState: get, setState: set } = useHttps
const here = () => useApp.getState().device

/** Once root has looked, later readings use root too. */
let asRoot = false
useApp.subscribe((now, before) => {
  if (now.device?.id === before.device?.id) return
  asRoot = false
  set(NOTHING)
})

export async function loadHttps(root = asRoot) {
  const device = here()
  if (!device) return
  try {
    const facts = readHttps(await onDevice(root ? admin() : null, (on) => backend.tool(on, 'https-facts', [])))
    if (here()?.id !== device.id) return
    asRoot = root
    set({ facts, problem: null })
  } catch (e) {
    const { kind, message } = toSshError(e)
    if (here()?.id === device.id && kind !== 'stopped') set({ problem: message })
  }
}

async function change(id: number | string, run: () => Promise<unknown>, done: string): Promise<unknown> {
  if (get().busy.has(id)) return
  set((s) => ({ busy: new Set([...s.busy, id]) }))
  let problem: unknown
  try {
    await run()
    tell({ text: done })
  } catch (e) {
    problem = e
  }
  await loadHttps()
  set((s) => ({ busy: new Set([...s.busy].filter((b) => b !== id)) }))
  return problem
}

/** Gives the app on this port an address with https, or takes it away again. */
export async function setHttps(title: string, port: number, on: boolean) {
  const { facts } = get()
  if (!facts?.name) return
  const from = on ? freePort(facts) : facts.addresses.find((a) => a.to === port)?.port
  if (!from) return
  if (on) set({ ask: null })
  const problem = await change(port, () => onDevice(admin(), (at) => backend.tool(at, 'https', [on ? 'on' : 'off', String(from), String(port)])), on ? say('https.isAtNow', { title, name: safeUrl(facts.name, from) }) : say('https.hasNoHttpsAddress', { title }))
  if (!problem) return
  const link = /https:\/\/login\.tailscale\.com\/\S+/.exec(toSshError(problem).message)?.[0]
  if (link) set({ ask: { link, title, port } })
  else refused(problem)
}

export async function renew(name: string) {
  const problem = await change(name, () => onDevice(admin(), (on) => backend.tool(on, 'cert-renew', [name])), say('https.isRenewed', { name }))
  if (problem) refused(problem)
}

export const openPage = (address: string) => void backend.openWeb(address).catch((e) => refused(e))
