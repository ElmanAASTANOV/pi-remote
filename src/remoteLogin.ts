/** The SSH page: who may sign in to the device, and how. */
import { create } from 'zustand'
import { list, say } from './language'
import { backend, toSshError, type MacKeys } from './backend'
import { dropRule, loadFirewall, saveRule, useFirewall } from './firewall'
import { guard, refused } from './guard'
import { admin } from './manager'
import { readSsh, type RootWay, type SshFacts, type SshKey } from './probe/ssh'
import { loadDevices, onDevice, tell, useApp } from './store'
import { SYSTEM } from './system'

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

const BACK = say('remoteLogin.ifCanNoLonger')

export async function setPasswords(to: boolean) {
  if (!to && !get().mac?.works) return tell({ bad: true, text: say('remoteLogin.setUpKeyFirst') })
  const keyless = [...(get().facts?.people ?? [])].filter(([name, p]) => name !== 'root' && p.known && !p.keys.length).map(([name]) => name)
  if (!(await guard(to
    ? { title: say('remoteLogin.letPeopleSignWith'), button: say('remoteLogin.allowPasswords'), points: [say('remoteLogin.programsAllOverInternet'), say('remoteLogin.everybodyWithAccountDevice')] }
    : { title: say('remoteLogin.signWithKeysOnly'), button: say('remoteLogin.turnPasswordsOff'), points: [say('remoteLogin.computerOrPhoneWithout'), ...(keyless.length ? [say('remoteLogin.noKeyYet', { n: keyless.length, names: list(keyless) })] : []), say('remoteLogin.piRemoteForgetsPassword'), BACK] }))) return
  await change('passwords', true, async () => {
    await set1('ssh-set', ['passwords', to ? 'yes' : 'no'])
    if (!to) await remember(null, true)
  }, to ? say('remoteLogin.passwordsWorkAgainSigning') : say('remoteLogin.onlyKeysOpenDevice'))
}

export async function setRoot(to: RootWay) {
  const danger = {
    yes: { title: say('remoteLogin.letRootSignWith'), button: say('remoteLogin.allowIt'), points: [say('remoteLogin.rootMayDoEverything'), say('remoteLogin.dontNeedPiRemote')] },
    key: { title: say('remoteLogin.letRootSignWithKey'), button: say('remoteLogin.allowIt'), points: [say('remoteLogin.onlyKeysListRoot'), BACK] },
    no: { title: say('remoteLogin.keepRootOut'), button: say('remoteLogin.keepRootOut2'), points: [say('remoteLogin.programsSignAsRoot'), say('remoteLogin.canStillActAs'), BACK] },
  }[to]
  if (!(await guard(danger))) return
  await change('root', true, () => set1('ssh-set', ['root', to]), to === 'no' ? say('remoteLogin.rootCanNoLonger') : say('remoteLogin.rootCanSign'))
}

/** `to`: whether sshd marks its packets. Without marks they get through on every network. */
export async function setMarks(to: boolean) {
  if (!(await guard(to
    ? { title: say('remoteLogin.markPacketsSshAgain'), button: say('remoteLogin.markThem'), points: [say('remoteLogin.someWiFiPhones'), BACK] }
    : { title: say('remoteLogin.makeSshWorkEvery'), button: say('remoteLogin.turnMarksOff'), points: [say('remoteLogin.deviceMarksWhatSsh'), say('remoteLogin.busyNetworkWhatType'), BACK] }))) return
  await change('marks', true, () => set1('ssh-marks', ['marks', to ? 'on' : 'off']), to ? say('remoteLogin.sshMarksPacketsAgain') : say('remoteLogin.sshNowGetsThrough'))
}

/** Lets one user in over SSH or keeps them out. The account itself stays as it is. */
export async function setEntry(name: string, to: boolean) {
  if (name === 'root') return setRoot(to ? 'key' : 'no')
  if (!to && !(await guard({
    title: say('remoteLogin.keepOut', { name }), button: say('remoteLogin.keepOut2', { name }),
    points: [say('remoteLogin.canNoLongerSign', { name }), say('remoteLogin.accountFilesJobsStay'), say('remoteLogin.whatConnectedRightNow')],
  }))) return
  await change('user', true, () => set1('ssh-user', [to ? 'allow' : 'deny', name]), to ? say('remoteLogin.maySignAgain', { name }) : say('remoteLogin.canNoLongerSign2', { name }))
}

export async function setPort(port: number): Promise<boolean> {
  if (!(await guard({
    title: say('remoteLogin.moveSshPort', { port }), button: say('remoteLogin.usePort', { port }),
    points: [say('remoteLogin.terminalThenHaveType', { port }), say('remoteLogin.ifRouterLeadsVisitors'), say('remoteLogin.terminalsAreOpenClose'), BACK],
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
  }, say('remoteLogin.sshNowUsesPort', { port }))
}

/** Otherwise nobody gets as far as the new port. Gives back the rule it made. */
async function openInFirewall(port: number): Promise<string | null> {
  await loadFirewall()
  const f = useFirewall.getState().firewall
  if (!f?.on || f.other || f.own.some((r) => r.from <= port && port <= r.to)) return null
  const door = f.apps.flatMap((a) => a.doors).find((d) => d.fixed.length > 0)
  const id = `rule-${Date.now().toString(36)}`
  if (!(await saveRule({ id, title: 'SSH', from: port, to: port, kind: 'tcp', in: door?.open ?? ['home'], out: [] }))) throw { kind: 'other', message: say('remoteLogin.firewallDidNotOpen') }
  return id
}

export async function turnOff(forGood: boolean) {
  const host = useApp.getState().info!.host
  if (!(await guard({
    title: forGood ? say('remoteLogin.turnSshOffGood') : say('remoteLogin.turnSshOffUntil'), button: say('remoteLogin.turnSshOff'), type: host,
    points: [
      say('remoteLogin.piRemoteTerminalGo'),
      forGood ? say('remoteLogin.evenRestartDoesNot') : say('remoteLogin.getBackPullPlug'),
      // On Windows each action opens a connection of its own, so none is left to go back over.
      SYSTEM === 'windows' ? say('remoteLogin.fromWindowsPageCant') : say('remoteLogin.asLongAsStay'),
    ],
  }))) return
  await change('power', false, () => set1('ssh-power', [forGood ? 'off' : 'pause']), SYSTEM === 'windows' ? say('remoteLogin.sshOffKeepOpen') : say('remoteLogin.sshOffStayConnected'))
}
export const turnOn = () => change('power', false, () => set1('ssh-power', ['on']), say('remoteLogin.sshAgain'))

// ---- keys ----

/** `who` has the list of keys, null is the one who signed in. The device writes it in that name, so nobody else can read it. */
const own = (name: 'ssh-key' | 'ssh-key-remove', args: string[], input?: string, who: string | null = null) => onDevice(who, (on) => backend.tool(on, name, args, input))

export const addKey = (line: string, who: string | null) => change('key', false, () => own('ssh-key', ['add'], `${line.trim()}\n`, who), who ? say('remoteLogin.canSignWithKey', { who }) : say('remoteLogin.keyList'), !!who)

/** Puts the key of this Mac on the device. Makes one first if there is none. */
export const setUpMacKey = () => change('key', false, async () => {
  if (!get().mac?.keys.length) await loadMacKeys(true)
  const key = get().mac?.keys[0]
  if (!key) throw { kind: 'other', message: say('remoteLogin.hasNoKey') }
  if (!get().facts?.keys.some((k) => k.print === key.print)) await own('ssh-key', ['add'], `${key.line}\n`)
  await loadMacKeys()
  if (!get().mac?.works) throw { kind: 'other', message: say('remoteLogin.keyDeviceButDevice') }
}, say('remoteLogin.nowSignsWithKey'))

export async function removeKey(key: SshKey, who: string | null) {
  const { mac, facts } = get()
  const mine = !who && mac?.keys.some((k) => k.print === key.print)
  const last = !facts!.keys.some((k) => k.print !== key.print && mac?.keys.some((m) => m.print === k.print))
  if (mine && last && !facts!.passwords) return tell({ bad: true, text: say('remoteLogin.getsWithKeyOnly') })
  if (!(await guard({
    title: say('remoteLogin.removeKey', { name: key.name || key.kind }), button: say('remoteLogin.removeKey2'),
    points: [mine ? say('remoteLogin.keyAfterPiRemote') : who ? say('remoteLogin.whoeverUsesKeyAs', { who }) : say('remoteLogin.whoeverUsesKey'), say('remoteLogin.whatConnectedRightNow')],
  }))) return
  await change('key', false, async () => {
    await own('ssh-key-remove', ['remove', key.print], undefined, who)
    if (mine) await loadMacKeys()
  }, say('remoteLogin.keyOffList'), !!who)
}
