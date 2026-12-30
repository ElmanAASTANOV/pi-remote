/** The SSH page: who may sign in to the device, and how. */
import { create } from 'zustand'
import { backend, toSshError, type MacKeys } from './backend'
import { dropRule, loadFirewall, saveRule, useFirewall } from './firewall'
import { guard, refused } from './guard'
import { admin } from './manager'
import { readSsh, type RootWay, type SshFacts, type SshKey } from './probe/ssh'
import { loadDevices, onDevice, tell, useApp } from './store'
import { COMPUTER, SYSTEM } from './system'

interface State {
  facts: SshFacts | null
  mac: MacKeys | null
  problem: string | null
  /** What changes right now. */
  busy: 'passwords' | 'root' | 'port' | 'power' | 'key' | 'user' | 'marks' | null
  /** While the device tries a change: when it goes back by itself. */
  until: number | null
}
const NOTHING: State = { facts: null, mac: null, problem: null, busy: null, until: null }
export const useSsh = create<State>(() => NOTHING)
const { getState: get, setState: set } = useSsh
const here = () => useApp.getState().device

useApp.subscribe((now, before) => {
  if (now.device?.id === before.device?.id) return
  asRoot = false
  set(NOTHING)
})

/** Once root has read the settings, later readings use root too. */
let asRoot = false

export async function loadSsh(root = asRoot) {
  const device = here()
  if (!device) return
  try {
    const facts = readSsh(await onDevice(root ? admin() : null, (on) => backend.tool(on, 'ssh-facts', [])))
    asRoot = root
    // sudo hides where this Mac comes from.
    if (here()?.id === device.id) set((s) => ({ facts: { ...facts, from: facts.from || (s.facts?.from ?? '') }, problem: null }))
  } catch (e) {
    const { kind, message } = toSshError(e)
    if (here()?.id === device.id && kind !== 'stopped') set({ problem: message })
  }
}

/** Tries the keys of this Mac on the device, which takes a connection of its own. So this only happens when the page opens or keys change. */
export async function loadMacKeys(make = false) {
  const device = here()
  if (!device) return
  const mac = await backend.macKeys(device.id, make)
  if (here()?.id === device.id) set({ mac })
}

/** `trial`: the device takes the change back after 30 seconds, unless this Mac still gets in. */
async function change(busy: NonNullable<State['busy']>, trial: boolean, run: () => Promise<unknown>, done: string, readAsRoot = false): Promise<boolean> {
  if (get().busy) return false
  set({ busy })
  let worked = true
  try {
    if (trial) set({ until: Date.now() + 30_000 })
    await run()
    tell({ text: done })
  } catch (e) {
    worked = false
    refused(e)
  }
  set({ until: null })
  await loadSsh(readAsRoot || asRoot)
  set({ busy: null })
  return worked
}
const set1 = (name: 'ssh-set' | 'ssh-marks' | 'ssh-user' | 'ssh-port' | 'ssh-power', args: string[]) => onDevice(admin(), (on) => {
  if (name !== 'ssh-power') set({ until: Date.now() + 30_000 }) // anew after the question for a password
  return backend.tool(on, name, args)
})

/** From now on this app goes in another way: over another port, or without the saved password. */
async function remember(port: number | null, forget: boolean) {
  const device = here()!
  const s = await backend.deviceSettings(device.id)
  const fromConfig = device.id.startsWith('config:')
  await backend.editDevice(device.id, {
    name: device.name === device.target ? '' : device.name, target: fromConfig ? s.address : device.target, user: fromConfig ? s.user : device.user, port: port ?? (fromConfig ? s.port : device.port),
  }, forget ? '' : null)
  await loadDevices()
}

const BACK = `If this ${COMPUTER} can no longer get in, the device takes the change back after 30 seconds.`

export async function setPasswords(to: boolean) {
  if (!to && !get().mac?.works) return tell({ bad: true, text: `Set up a key for this ${COMPUTER} first. Without one, nobody could sign in any more.` })
  const keyless = [...(get().facts?.people ?? [])].filter(([name, p]) => name !== 'root' && p.known && !p.keys.length).map(([name]) => name)
  if (!(await guard(to
    ? { title: 'Let people sign in with a password?', button: 'Allow passwords', points: ['Programs all over the internet try passwords on SSH day and night. A short one does not last long.', 'Everybody with an account on the device can then sign in with theirs.'] }
    : { title: 'Sign in with keys only?', button: 'Turn passwords off', points: ['A computer or phone without a key on the list below can no longer sign in.', ...(keyless.length ? [`${keyless.join(' and ')} ${keyless.length === 1 ? 'has' : 'have'} no key yet.`] : []), 'Pi Remote forgets the password it saved for signing in, and uses the key.', BACK] }))) return
  await change('passwords', true, async () => {
    await set1('ssh-set', ['passwords', to ? 'yes' : 'no'])
    if (!to) await remember(null, true)
  }, to ? 'Passwords work again for signing in.' : 'Only keys open the device now.')
}

export async function setRoot(to: RootWay) {
  const danger = {
    yes: { title: 'Let root sign in with a password?', button: 'Allow it', points: ['Root may do everything, and every attacker knows its name. They only need to guess the password.', 'You don’t need this. Pi Remote asks for your password when something takes root.'] },
    key: { title: 'Let root sign in with a key?', button: 'Allow it', points: ['Only keys on the list of root itself get in.', BACK] },
    no: { title: 'Keep root out?', button: 'Keep root out', points: ['Programs that sign in as root, such as some backups, stop working.', 'You can still act as root from your own account.', BACK] },
  }[to]
  if (!(await guard(danger))) return
  await change('root', true, () => set1('ssh-set', ['root', to]), to === 'no' ? 'Root can no longer sign in.' : 'Root can sign in.')
}

/** `to`: whether sshd marks its packets. Without marks they get through on every network. */
export async function setMarks(to: boolean) {
  if (!(await guard(to
    ? { title: 'Mark the packets of SSH again?', button: 'Mark them', points: ['On some Wi-Fi, phones and other programs then sign in and never hear back.', BACK] }
    : { title: 'Make SSH work on every Wi-Fi?', button: 'Turn the marks off', points: ['The device marks what SSH sends as urgent or as background traffic, and some Wi-Fi loses the second kind. Without marks it all gets through.', 'On a busy network, what you type in a terminal no longer goes first.', BACK] }))) return
  await change('marks', true, () => set1('ssh-marks', ['marks', to ? 'on' : 'off']), to ? 'SSH marks its packets again.' : 'SSH now gets through on every Wi-Fi.')
}

/** Lets one user in over SSH or keeps them out. The account itself stays as it is. */
export async function setEntry(name: string, to: boolean) {
  if (name === 'root') return setRoot(to ? 'key' : 'no')
  if (!to && !(await guard({
    title: `Keep ${name} out?`, button: `Keep ${name} out`,
    points: [`${name} can no longer sign in over SSH or copy files with it, neither with a key nor with a password.`, 'The account, its files and its jobs stay.', 'What is connected right now stays connected.'],
  }))) return
  await change('user', true, () => set1('ssh-user', [to ? 'allow' : 'deny', name]), to ? `${name} may sign in again.` : `${name} can no longer sign in.`)
}

export async function setPort(port: number): Promise<boolean> {
  if (!(await guard({
    title: `Move SSH to port ${port}?`, button: `Use port ${port}`,
    points: [`In a terminal you then have to type ssh -p ${port}, and every other program needs the new port too.`, 'If your router leads visitors to SSH, change the port there as well.', 'Terminals that are open close.', BACK],
  }))) return false
  return change('port', true, async () => {
    const rule = await openInFirewall(port)
    try {
      await set1('ssh-port', ['port', String(port)])
    } catch (e) {
      if (rule) await dropRule(rule)
      throw e
    }
    await remember(port, false)
  }, `SSH now uses port ${port}, and Pi Remote knows it.`)
}

/** Otherwise nobody gets as far as the new port. Gives back the rule it made. */
async function openInFirewall(port: number): Promise<string | null> {
  await loadFirewall()
  const f = useFirewall.getState().firewall
  if (!f?.on || f.other || f.own.some((r) => r.from <= port && port <= r.to)) return null
  const door = f.apps.flatMap((a) => a.doors).find((d) => d.fixed.length > 0)
  const id = `rule-${Date.now().toString(36)}`
  if (!(await saveRule({ id, title: 'SSH', from: port, to: port, kind: 'tcp', in: door?.open ?? ['home'], out: [] }))) throw { kind: 'other', message: 'The firewall did not open the new port, so SSH stays where it is.' }
  return id
}

export async function turnOff(forGood: boolean) {
  const host = useApp.getState().info!.host
  if (!(await guard({
    title: forGood ? 'Turn SSH off for good?' : 'Turn SSH off until the device restarts?', button: 'Turn SSH off', type: host,
    points: [
      'Pi Remote and the Terminal go through SSH. When this connection ends, they can’t come back.',
      forGood ? 'Even a restart does not bring it back. You need a screen and a keyboard on the device, or its memory card in another computer.' : 'To get back in, pull the plug of the device and put it in again.',
      // On Windows each action opens a connection of its own, so none is left to go back over.
      SYSTEM === 'windows' ? 'From Windows, this page can’t turn it on again. A Terminal that is open now still can: sudo systemctl start ssh' : 'As long as you stay connected, you can turn it on again on this page.',
    ],
  }))) return
  await change('power', false, () => set1('ssh-power', [forGood ? 'off' : 'pause']), SYSTEM === 'windows' ? 'SSH is off. Keep an open Terminal until you are sure.' : 'SSH is off. Stay connected until you are sure.')
}
export const turnOn = () => change('power', false, () => set1('ssh-power', ['on']), 'SSH is on again.')

// ---- keys ----

/** `who` has the list of keys, null is the one who signed in. The device writes it in that name, so nobody else can read it. */
const own = (name: 'ssh-key' | 'ssh-key-remove', args: string[], input?: string, who: string | null = null) => onDevice(who, (on) => backend.tool(on, name, args, input))

export const addKey = (line: string, who: string | null) => change('key', false, () => own('ssh-key', ['add'], `${line.trim()}\n`, who), who ? `${who} can sign in with this key now.` : 'The key is on the list.', !!who)

/** Puts the key of this Mac on the device. Makes one first if there is none. */
export const setUpMacKey = () => change('key', false, async () => {
  if (!get().mac?.keys.length) await loadMacKeys(true)
  const key = get().mac?.keys[0]
  if (!key) throw { kind: 'other', message: `This ${COMPUTER} has no key` }
  if (!get().facts?.keys.some((k) => k.print === key.print)) await own('ssh-key', ['add'], `${key.line}\n`)
  await loadMacKeys()
  if (!get().mac?.works) throw { kind: 'other', message: 'The key is on the device, but the device still does not take it. Its log under Service Manager, Logs says why.' }
}, `This ${COMPUTER} now signs in with its key.`)

export async function removeKey(key: SshKey, who: string | null) {
  const { mac, facts } = get()
  const mine = !who && mac?.keys.some((k) => k.print === key.print)
  const last = !facts!.keys.some((k) => k.print !== key.print && mac?.keys.some((m) => m.print === k.print))
  if (mine && last && !facts!.passwords) return tell({ bad: true, text: `This ${COMPUTER} gets in with this key only. Turn on sign-in with a password first.` })
  if (!(await guard({
    title: `Remove the key ${key.name || key.kind}?`, button: 'Remove the key',
    points: [mine ? `It is the key of this ${COMPUTER}. After that, Pi Remote needs your password.` : `Whoever uses this key can no longer sign in ${who ? `as ${who}` : 'with it'}.`, 'What is connected right now stays connected.'],
  }))) return
  await change('key', false, async () => {
    await own('ssh-key-remove', ['remove', key.print], undefined, who)
    if (mine) await loadMacKeys()
  }, 'The key is off the list.', !!who)
}
