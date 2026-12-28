/** What the app knows about the VPNs of the device, and connecting, adding and removing them. */
import { create } from 'zustand'
import { backend, toSshError } from './backend'
import { refused } from './guard'
import { admin } from './manager'
import { isForeign, readVpns, type Vpn, type Vpns } from './probe/vpn'
import type { VpnFile } from './probe/vpnFile'
import { ask, onDevice, refresh, tell, useApp } from './store'
import { COMPUTER } from './system'

export type VpnChange = 'up' | 'down' | 'auto' | 'manual' | 'remove' | 'signIn'
interface State {
  vpns: Vpns | null
  reading: boolean
  problem: string | null
  /** The one change that is on its way. Two at a time could cut the device off without anybody knowing which one did. */
  busy: { id: string; what: VpnChange } | null
  /** The sheet to add one is open. */
  adding: boolean
  /** Where to sign in to Tailscale. */
  link: string | null
}
const NOTHING: State = { vpns: null, reading: false, problem: null, busy: null, adding: false, link: null }
export const useVpn = create<State>(() => NOTHING)
const { getState: get, setState: set } = useVpn
const here = () => useApp.getState().device

/** Once root has looked, later readings use root too. */
let asRoot = false
useApp.subscribe((now, before) => {
  if (now.device?.id !== before.device?.id) {
    asRoot = false
    set(NOTHING)
  }
  // For the sign in the menu bar.
  if (now.device && now.live && now.takenAt !== before.takenAt) void loadVpns()
})

export async function loadVpns(root = asRoot) {
  const device = here()
  if (!device || get().reading) return
  set({ reading: true })
  try {
    const text = await onDevice(root ? admin() : null, (on) => backend.tool(on, 'vpn-facts', []))
    if (here()?.id !== device.id) return
    asRoot = root
    const vpns = readVpns(text, get().vpns?.at)
    set((s) => ({ vpns, problem: null, link: s.link && vpns.all.some((v) => v.id === 'tailscale' && v.state === 'signIn') ? s.link : null }))
  } catch (e) {
    const { kind, message } = toSshError(e)
    if (here()?.id === device.id && kind !== 'stopped') set({ problem: message })
  } finally {
    if (here()?.id === device.id) set({ reading: false })
  }
}

/** A reading that is under way may be older than the change, so this waits for it and reads again. */
async function readAgain() {
  for (let i = 0; get().reading && i < 100; i++) await new Promise((done) => setTimeout(done, 100))
  // Whoever gave the password for a change may also see all of them.
  await loadVpns(asRoot || !!get().vpns?.hidden)
}

/** Runs a change as root. True if it worked. */
async function change(id: string, what: VpnChange, run: () => Promise<unknown>): Promise<boolean> {
  const device = here()
  if (!device || get().busy) return false
  set({ busy: { id, what } })
  let problem: unknown = null
  try {
    await run()
  } catch (e) {
    problem = e
  }
  if (here()?.id !== device.id) return false
  if (!problem) await readAgain()
  else {
    refused(problem)
    if (toSshError(problem).kind !== 'stopped') await loadVpns()
  }
  if (here()?.id === device.id) set({ busy: null })
  return !problem
}

const run = (what: 'up' | 'down' | 'auto' | 'manual', id: string) => () => onDevice(admin(), (on) => backend.tool(on, 'vpn', [what, id]))

/** Turning off the VPN this computer comes in through would cut it off. */
function needed(v: Vpn, then: string): boolean {
  if (!v.via) return false
  ask({
    title: `You are connected through ${v.name}`,
    text: `This ${COMPUTER} reaches the device through this VPN, so it would lose the device at once. Connect to the device under its address at home first. Then you can ${then}.`,
    answers: [{ label: 'OK' }],
  })
  return true
}

export async function connect(v: Vpn) {
  if (await change(v.id, 'up', run('up', v.id))) {
    tell({ text: `${v.name} is connected.` })
    void refresh() // the device has more addresses now
  }
}

export async function disconnect(v: Vpn): Promise<boolean> {
  if (needed(v, 'turn it off')) return false
  const done = await change(v.id, 'down', run('down', v.id))
  if (done) void refresh()
  return done
}

export const setAuto = (v: Vpn, on: boolean) => change(v.id, on ? 'auto' : 'manual', run(on ? 'auto' : 'manual', v.id))

/** Tailscale and ZeroTier forget the network. All others lose their settings. */
export function askToRemove(v: Vpn) {
  if (needed(v, 'remove it')) return
  const [title, text, label] = v.kind === 'tailscale'
    ? ['Sign out of Tailscale?', 'The device leaves your network, and its other devices can no longer reach it. Addresses with https over Tailscale stop working. To come back, you have to sign in again.', 'Sign out']
    : v.kind === 'zerotier'
      ? [`Leave ${v.name}?`, `The device disconnects from this network. To come back, you need its number ${v.network}, and its owner may have to let the device in again.`, 'Leave']
      : [`Remove ${v.name}?`, `The device ${v.state === 'on' ? 'disconnects and ' : ''}deletes the settings and the key. To use this VPN again, you need its file.`, 'Remove']
  ask({ title, text, answers: [{ label: 'Cancel' }, { label, run: () => void remove(v) }] })
}

async function remove(v: Vpn) {
  if (v.kind === 'zerotier') {
    if (await disconnect(v)) tell({ text: `The device left ${v.name}.` })
    return
  }
  if ((v.state === 'on' || v.state === 'starting') && !(await disconnect(v))) return
  if (await change(v.id, 'remove', () => onDevice(admin(), (on) => backend.tool(on, 'vpn-remove', [v.id])))) tell({ text: v.kind === 'tailscale' ? 'The device is signed out of Tailscale.' : `${v.name} is removed.` })
}

/** Tailscale gives a link. Whoever opens it says which network the device belongs to. */
export async function signIn() {
  let link = ''
  if (!(await change('tailscale', 'signIn', async () => { link = (await onDevice(admin(), (on) => backend.tool(on, 'vpn-signin', []))).trim() }))) return
  if (!link) return tell({ text: 'Tailscale is connected.' })
  set({ link })
  openLink(link)
}
export const openLink = (link: string) => void backend.openWeb(link).catch((e) => refused(e))

/** Saves a VPN from a file, and connects it if asked to. Gives back what went wrong in words, or null. Calls `saved` before it connects. */
export async function addVpn(name: string, file: VpnFile, login: { user: string; password: string }, then: boolean, saved = () => {}): Promise<string | null> {
  const device = here()
  const nm = !!get().vpns?.has.includes('nmcli')
  const how = file.kind === 'openvpn' ? 'openvpn' : nm ? 'nm' : 'wg-quick'
  const text = (how === 'openvpn' ? `${login.user}\n${login.password}\n` : '') + file.write(name, nm)
  try {
    await onDevice(admin(), (on) => backend.tool(on, 'vpn-add', [how, name], text))
  } catch (e) {
    const { kind, message } = toSshError(e)
    return kind === 'stopped' ? 'Not saved.' : message
  }
  if (here()?.id !== device?.id) return null
  set({ adding: false })
  saved()
  await readAgain()
  const added = get().vpns?.all.find((v) => v.name === name && !isForeign(v))
  if (then && added) await connect(added)
  else tell({ text: `Saved ${name}.` })
  return null
}

/** A ZeroTier network has nothing to save, so the device joins at once. */
export async function joinZeroTier(network: string): Promise<string | null> {
  const id = `zerotier:${network.toLowerCase()}`
  try {
    await run('up', id)()
  } catch (e) {
    const { kind, message } = toSshError(e)
    return kind === 'stopped' ? 'Not joined.' : message
  }
  set({ adding: false })
  await readAgain()
  const joined = get().vpns?.all.find((v) => v.id === id)
  tell({ text: joined?.state === 'on' ? `${joined.name} is connected.` : 'The device asked to join. The owner of the network may have to let it in, on the page of ZeroTier.' })
  return null
}

