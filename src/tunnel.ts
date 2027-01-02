/** The Cloudflare Tunnel of the device, which makes its apps public under a domain of yours. One that somebody set up by hand is only to see. */
import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { backend, toSshError, type ToolName } from './backend'
import { guard, refused } from './guard'
import { say } from './language'
import { admin } from './manager'
import { doorsOf, titleOf, type ServiceList } from './probe/services'
import { fullName, isDomain, isLabel, labelFrom, mayBePublic, readLook, readTunnel, readVisit, type Look, type PublicName, type Tunnel, type Visit } from './probe/tunnel'
import { readSpeed, type Speed } from './probe/speed'
import { readTraffic, type Traffic } from './probe/traffic'
import { callStoker } from './services'
import { ask, onDevice, tell, useApp } from './store'

export type TunnelChange = 'on' | 'off' | 'pause' | 'resume' | 'remove' | 'removeAll' | 'check' | 'signIn' | 'signOut' | 'count'
interface State {
  tunnel: Tunnel | null
  reading: boolean
  problem: string | null
  /** The one change that is on its way, and the address it is about. */
  busy: { what: TunnelChange; name: string | null } | null
  /** The steps to make an app public are open. */
  adding: boolean
  /** Where to sign in to Cloudflare. It can fetch the sign-in, so it only ever goes to the browser of the user. */
  link: string | null
  /** How the last visit from outside went, for each address. */
  visits: Record<string, Visit>
  /** What Stoker calls the apps at these ports. */
  titles: Record<number, string>
  /** What went through to each app. Null until it is read, or if only root may see it. */
  traffic: Traffic | null
  /** The address whose statistics are open. */
  stats: string | null
  /** How fast that address is. Null while it is measured, and "failed" if the device did not tell. */
  speed: Speed | 'failed' | null
}
const NOTHING: State = { tunnel: null, reading: false, problem: null, busy: null, adding: false, link: null, visits: {}, titles: {}, traffic: null, stats: null, speed: null }
export const useTunnel = create<State>(() => NOTHING)
const { getState: get, setState: set } = useTunnel
const here = () => useApp.getState().device
/** Where DNS entries and tunnels can be deleted by hand. */
const CLOUDFLARE = 'https://dash.cloudflare.com'

/** Once root has looked, later readings use root too. */
let asRoot = false
/** What waits for the sign-in. */
let then: (() => void) | null = null
/** When the traffic was read last. Summing up a month is work for a small device, so that happens less often than the rest. */
let countedAt = 0
useApp.subscribe((now, before) => {
  if (now.device?.id === before.device?.id) return
  asRoot = false
  then = null
  countedAt = 0
  set(NOTHING)
})

export async function loadTunnel(root = asRoot): Promise<boolean> {
  const device = here()
  if (!device || get().reading) return false
  set({ reading: true })
  try {
    const text = await onDevice(root ? admin() : null, (on) => backend.tool(on, 'tunnel-facts', []))
    if (here()?.id !== device.id) return false
    asRoot = root
    const tunnel = readTunnel(text)
    const { link } = get()
    // It gives up after a while, if nobody signs in.
    const over = link !== null && !tunnel.hidden && !tunnel.signing
    set({ tunnel, problem: null, ...(over && { link: null }) })
    if (over) {
      const next = then
      then = null
      if (tunnel.signed) next?.()
      else tell({ bad: true, text: say('tunnel.signInRanOut') })
    }
    return true
  } catch (e) {
    const { kind, message } = toSshError(e)
    if (here()?.id === device.id && kind !== 'stopped') set({ problem: message })
    return false
  } finally {
    if (here()?.id === device.id) set({ reading: false })
  }
}

/** What went through the tunnel. Without `now` at most twice a minute. Nothing else waits for it, so a failure stays quiet until the next time. */
export async function loadTraffic(now = false) {
  const device = here()
  if (!device || !get().tunnel?.names.length || (!now && Date.now() - countedAt < 30_000)) return
  countedAt = Date.now()
  const ahead = -new Date().getTimezoneOffset()
  const traffic = await onDevice(asRoot ? admin() : null, (on) => backend.tool(on, 'tunnel-traffic', [String(ahead + 1440)])).then((out) => readTraffic(out, ahead), () => null)
  if (traffic && here()?.id === device.id) set({ traffic })
}
/** Opens the statistics of an address, or closes them. */
export function showStats(name: string | null) {
  set({ stats: name, speed: null })
  if (name) void measure()
}
let measured = 0
/** Asks the app behind the open address a few times. That shows up in its log, so it only happens when somebody looks. */
export async function measure() {
  const { stats: name } = get()
  if (!name) return
  const turn = ++measured
  set({ speed: null })
  const speed = await onDevice(asRoot ? admin() : null, (on) => backend.tool(on, 'tunnel-speed', [name])).then(readSpeed, () => 'failed' as const)
  if (turn === measured && get().stats === name) set({ speed })
}

/** Tunnels from before do not count yet. */
export async function startCounting() {
  if ((await change('count', null, () => run('tunnel-count'))) !== null) await loadTraffic(true)
}

/** Without Stoker the names of the programs have to do. */
export async function loadTitles() {
  const device = here()
  const titles = await callStoker<ServiceList>({ do: 'list' }).then((l) => Object.fromEntries(l.services.flatMap((s) => [...s.ports, ...doorsOf(s).map((d) => d.port)].map((port) => [port, titleOf(s)]))), () => null)
  if (titles && here()?.id === device?.id) set({ titles })
}

/** A reading that is under way may be older than the change, so this waits for it and reads again. */
async function readAgain() {
  for (let i = 0; get().reading && i < 100; i++) await new Promise((done) => setTimeout(done, 100))
  return loadTunnel(true)
}
const run = (name: ToolName, args: string[] = []) => onDevice(admin(), (on) => backend.tool(on, name, args))

/** Runs a change as root and reads again. Gives back what the device said, or null if it did not work. */
async function change(what: TunnelChange, name: string | null, work: () => Promise<string>): Promise<string | null> {
  const device = here()
  if (!device || get().busy) return null
  set({ busy: { what, name } })
  let out: string | null = null
  try {
    out = await work()
  } catch (e) {
    if (here()?.id === device.id) refused(e)
  }
  if (here()?.id !== device.id) return null
  if (out !== null) await readAgain()
  else await loadTunnel()
  if (here()?.id === device.id) set({ busy: null })
  return out
}

/** Nobody can read names of programs or the sign-in without root, and the steps need both. */
export async function openTunnelSteps() {
  const t = get().tunnel
  if (t?.program && t.hidden && !(await loadTunnel(true))) return
  set({ adding: true })
}
export const closeTunnelSteps = () => set({ adding: false })

export const setTunnel = (on: boolean) => change(on ? 'on' : 'off', null, () => run('tunnel', [on ? 'on' : 'off', '']))

export async function setPaused(n: PublicName, paused: boolean) {
  if ((await change(paused ? 'pause' : 'resume', n.name, () => run('tunnel', [paused ? 'pause' : 'resume', n.name]))) === null) return
  forgetVisit(n.name)
  tell({ text: say(paused ? 'tunnel.isPaused' : 'tunnel.isPublicAgain', { name: n.name }) })
}
const forgetVisit = (name: string) => set((s) => ({ visits: Object.fromEntries(Object.entries(s.visits).filter(([n]) => n !== name)) }))

/** The device opens the address once, as a visitor would. That takes no rights. */
const visit = async (name: string) => {
  const device = here()!
  const how = readVisit(await backend.tool({ id: device.id, as: null }, 'tunnel-check', [name]))
  if (here()?.id === device.id) set((s) => ({ visits: { ...s.visits, [name]: how } }))
  return how
}
export async function checkName(n: PublicName) {
  if (get().busy) return
  set({ busy: { what: 'check', name: n.name } })
  try {
    await visit(n.name)
  } catch (e) {
    refused(e)
  }
  set({ busy: null })
}

export const openPublic = (name: string) => openLink(`https://${name}`)
export const openLink = (link: string) => void backend.openWeb(link).catch((e) => refused(e))
export const openCloudflare = () => openLink(CLOUDFLARE)

/** Opens the page of Cloudflare to sign in on. `next` runs once that is done. Gives back what went wrong, in words. */
async function askToSignIn(next: (() => void) | null): Promise<string | null> {
  let link: string
  try {
    link = (await run('tunnel-signin', ['ask'])).trim()
  } catch (e) {
    const { kind, message } = toSshError(e)
    return kind === 'stopped' ? '' : message
  }
  await readAgain()
  if (!link) { next?.(); return null }
  then = next
  set({ link })
  openLink(link)
  return null
}
const signInThen = (next: () => void) => void change('signIn', null, async () => {
  const wrong = await askToSignIn(next)
  if (wrong) throw { kind: 'other', message: wrong }
  return ''
})
export const signOut = () => void change('signOut', null, () => run('tunnel-signin', ['forget'])).then((out) => { if (out !== null) tell({ text: say('tunnel.signedOut') }) })

/** Cloudflare deletes the DNS entry only for somebody who is signed in. Without that it stays, and leads nowhere. */
const signedIn = () => !!get().tunnel?.signed
export function askToRemoveName(n: PublicName | string) {
  const name = typeof n === 'string' ? n : n.name
  const go = () => void removeName(name)
  ask({
    title: say('tunnel.removeName', { name }),
    text: say(signedIn() ? 'tunnel.removeNameText' : 'tunnel.removeNameSignIn'),
    answers: [{ label: say('vpn.cancel') }, ...(signedIn() ? [{ label: say('vpn.remove3'), is: 'harm' as const, run: go }]
      : [{ label: say('tunnel.removeHere'), is: 'harm' as const, run: go }, { label: say('tunnel.signInFirst'), is: 'safe' as const, run: () => signInThen(go) }])],
  })
}
async function removeName(name: string) {
  const out = await change('remove', name, () => run('tunnel', ['remove', name]))
  if (out === null) return
  forgetVisit(name)
  if (!out.includes('left ')) tell({ text: say('tunnel.nameRemoved', { name }) })
}
/** Somebody deleted the entry by hand. */
export const forgetLeft = (name: string) => void change('remove', name, () => run('tunnel', ['forget', name]))

export function askToRemoveTunnel() {
  const go = () => void removeTunnel()
  ask({
    title: say('tunnel.removeTunnel'),
    text: say(signedIn() ? 'tunnel.removeTunnelText' : 'tunnel.removeTunnelSignIn'),
    answers: [{ label: say('vpn.cancel') }, ...(signedIn() ? [{ label: say('vpn.remove3'), is: 'harm' as const, run: go }]
      : [{ label: say('tunnel.removeHere'), is: 'harm' as const, run: go }, { label: say('tunnel.signInFirst'), is: 'safe' as const, run: () => signInThen(go) }])],
  })
}
async function removeTunnel() {
  const out = await change('removeAll', null, () => run('tunnel-remove'))
  if (out === null) return
  set({ visits: {} })
  const names = [...out.matchAll(/^left (.+)$/gm)].map((m) => m[1]!)
  const tunnel = /^tunnel (.+)$/m.exec(out)?.[1]
  if (!names.length && !tunnel) return tell({ text: say('tunnel.tunnelRemoved') })
  // The device no longer remembers these, so this is the only time to say it.
  ask({
    title: say('tunnel.stillAtCloudflare'),
    text: [names.length && say('tunnel.leftNames', { names: names.join(', ') }), tunnel && say('tunnel.leftTunnel', { tunnel })].filter(Boolean).join(' '),
    answers: [{ label: say('tunnel.openCloudflare'), is: 'safe', run: openCloudflare }, { label: say('word.ok') }],
  })
}

// ---- the steps to make an app public, which both apps show in their own way

export type TunnelStep = 'install' | 'signIn' | 'address' | 'done'
export type TunnelDoing = 'install' | 'signIn' | 'look' | 'add' | 'check'
export interface PublicApp { port: number; title: string; /** Where it is public already. */ names: string[] }

export function useTunnelSteps() {
  const { tunnel: t, link, visits, titles } = useTunnel()
  /** Null is another port than those on the list. */
  const [port, choosePort] = useState<number | null | undefined>(undefined)
  const [typedPort, setTypedPort] = useState('')
  const [typedLabel, setLabel] = useState<string | null>(null)
  const [typedDomain, setDomain] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [doing, setDoing] = useState<TunnelDoing | null>(null)
  const [made, setMade] = useState<string | null>(null)
  useEffect(() => void loadTitles(), [])
  const waiting = link !== null
  useEffect(() => {
    if (!waiting) return
    const timer = setInterval(() => void loadTunnel(true), 3000)
    return () => clearInterval(timer)
  }, [waiting])

  const apps: PublicApp[] = (t ? mayBePublic(t) : []).map((p) => ({
    port: p.port, title: titles[p.port] ?? (p.program || say('tunnel.port', { port: p.port })), names: t!.names.filter((n) => n.port === p.port).map((n) => n.name),
  })).sort((a, b) => Number(b.port in titles) - Number(a.port in titles) || a.port - b.port)
  const other = port === null || (port === undefined && !apps.length)
  const chosen = other ? undefined : apps.find((a) => a.port === port)
  const number = other ? Number(typedPort) : chosen?.port ?? 0
  const label = typedLabel ?? (chosen ? labelFrom(chosen.title) : '')
  const domain = typedDomain ?? t?.signedFor ?? t?.domain ?? ''
  const name = fullName(label, domain)
  const step: TunnelStep = made ? 'done' : !t?.program ? 'install' : !t.signed ? 'signIn' : 'address'

  const wrongIn = () => !chosen && !other ? say('tunnel.chooseApp')
    : !Number.isInteger(number) || number < 1 || number > 65535 ? say('tunnel.portNumber')
      : !isDomain(domain) ? say('tunnel.typeDomain')
        : !isLabel(label) ? say('tunnel.nameSigns')
          : t?.names.some((n) => n.name === name) ? say('tunnel.nameInUse', { name }) : null

  /** Runs one part and keeps what goes wrong in words. Null if it did. */
  async function part<T>(what: TunnelDoing, work: () => Promise<T>): Promise<T | null> {
    setProblem(null)
    setDoing(what)
    try {
      return await work()
    } catch (e) {
      const { kind, message } = toSshError(e)
      if (kind !== 'stopped') setProblem(message)
      return null
    } finally {
      setDoing(null)
    }
  }
  const install = () => part('install', async () => { await run('tunnel-install'); await readAgain() })
  const signIn = () => part('signIn', async () => { const wrong = await askToSignIn(null); if (wrong) setProblem(wrong) })

  async function publish() {
    const wrong = wrongIn()
    if (wrong) return setProblem(wrong)
    const look = await part('look', async () => readLook(await run('tunnel-look', [String(number)])))
    if (!look) return
    const go = () => void add(look, false)
    if (look.login) return ask({ title: say('tunnel.makePublic', { name }), text: say('tunnel.everybodySeesSignIn'), answers: [{ label: say('vpn.cancel') }, { label: say('tunnel.makeItPublic'), run: go }] })
    if (await guard({ title: say('tunnel.withoutPassword'), button: say('tunnel.makeItPublic'), points: [say('tunnel.everybodyUses', { name }), say('tunnel.sawNoSignIn'), say('tunnel.turnOnPassword')] })) go()
  }
  async function add(look: Look, replace: boolean) {
    const out = await part('add', () => run('tunnel-add', [name, String(number), look.scheme, replace ? 'yes' : 'no']))
    if (out === null) return void readAgain() // the sign-in may be over, which shows the step before
    if (out.startsWith('taken')) {
      // Nobody can bring the old entry back, so this is the strict kind of question.
      if (await guard({ title: say('tunnel.replaceEntry', { name }), button: say('tunnel.replace'), points: [say('tunnel.replaceCuts'), say('tunnel.replaceForGood')] })) void add(look, true)
      return
    }
    await readAgain()
    setMade(name)
    await check(name)
  }
  const check = (at: string) => part('check', () => visit(at))

  return {
    step, doing, problem, waiting, apps, name, label, domain, made, other,
    port: port ?? null, typedPort, visit: made ? visits[made] ?? null : null,
    chooseApp: (to: number | null) => { choosePort(to); setProblem(null) },
    setTypedPort: (text: string) => { setTypedPort(text.replace(/\D/g, '').slice(0, 5)); setProblem(null) },
    setLabel: (text: string) => { setLabel(text); setProblem(null) },
    setDomain: (text: string) => { setDomain(text); setProblem(null) },
    openAgain: () => { if (link) openLink(link) },
    checkAgain: () => void (made && check(made)),
    /** What the large button does now. */
    go: () => void (step === 'install' ? install() : step === 'signIn' ? signIn() : step === 'address' ? publish() : undefined),
  }
}
export type TunnelSteps = ReturnType<typeof useTunnelSteps>
