/** Folders of the device that others at home can open, with Samba. */
import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { backend, toSshError, type ToolName } from './backend'
import { loadFirewall, dropRule, saveRule, setPorts, useFirewall } from './firewall'
import { refused } from './guard'
import { say } from './language'
import { admin } from './manager'
import { loadPeople, usePeople } from './people'
import { doorsIn, type Place } from './probe/firewall'
import { cleanShare, readShares, type Share, type ShareFacts } from './probe/shares'
import { ask, fileName, onDevice, tell, useApp } from './store'

interface State {
  facts: ShareFacts | null
  problem: string | null
  /** Who has a password for shared folders. Null until somebody asked, since that takes the administrator. */
  people: string[] | null
  /** What happens right now, in words. */
  busy: string | null
}
const NOTHING: State = { facts: null, problem: null, people: null, busy: null }
export const useShares = create<State>(() => NOTHING)
const { getState: get, setState: set } = useShares
const here = () => useApp.getState().device

useApp.subscribe((now, before) => {
  if (now.device?.id !== before.device?.id) set(NOTHING)
})

export async function loadShares() {
  const device = here()
  if (!device) return
  try {
    const facts = readShares(await backend.tool({ id: device.id, as: null }, 'share-facts', []))
    if (here()?.id === device.id) set({ facts, problem: null })
  } catch (e) {
    if (here()?.id === device.id) set({ problem: toSshError(e).message })
  }
}

const asRoot = (name: ToolName, args: string[], input?: string) => onDevice(admin(), (on) => backend.tool(on, name, args, input))

/** True if it worked. Shows `text` in the meantime. */
async function busy(text: string, run: () => Promise<unknown>): Promise<boolean> {
  if (get().busy) return false
  set({ busy: text })
  let worked = true
  try {
    await run()
  } catch (e) {
    worked = false
    refused(e)
  }
  await loadShares()
  set({ busy: null })
  return worked
}

/** Asks first, since this puts a program on the device that answers others at home. */
export function installSamba() {
  ask({
    title: say('shares.installSamba'), text: say('shares.installSambaText'),
    answers: [{ label: say('shares.cancel') }, { label: say('shares.installIt'), run: () => void busy(say('shares.installing'), () => asRoot('share', ['install'])) }],
  })
}

/** Who has a password already. The form needs to know that before it can ask for new ones. */
export async function loadSharePeople(): Promise<boolean> {
  try {
    const people = (await asRoot('share-people', ['list'])).split('\n').filter(Boolean)
    set({ people })
    return true
  } catch (e) {
    refused(e)
    return false
  }
}

const PORT = 445
const RULE = 'shared-folders'
/** Lets the home network in, and nobody else. Without a firewall there is nothing to do. `first` is the first folder that this device shares at all. */
async function openAtHome(first: boolean) {
  await loadFirewall()
  const f = useFirewall.getState().firewall
  if (!f?.on) return
  const door = doorsIn(f).find((d) => d.port === PORT)
  if (door) {
    // Whoever let more in by hand meant it. But a port that is new goes by a rule for all new ones, which may be wider.
    const open: Place[] = first ? ['home'] : [...new Set<Place>(['home', ...door.open])]
    if (open.length !== door.open.length || !door.open.includes('home')) await setPorts([{ port: PORT, open }])
  } else if (!f.own.some((r) => r.from <= PORT && r.to >= PORT && r.in.includes('home'))) {
    await saveRule({ id: RULE, title: say('shares.sharedFolders'), from: PORT, to: PORT, kind: 'tcp', in: ['home'], out: [] })
  }
}
async function closeAtHome() {
  await loadFirewall()
  const f = useFirewall.getState().firewall
  if (!f?.on) return
  if (f.own.some((r) => r.id === RULE)) await dropRule(RULE)
  if (doorsIn(f).some((d) => d.port === PORT && d.open.length)) await setPorts([{ port: PORT, open: [] }])
}

/** `old` is the name of the one that changes. `passwords` are for those who have none yet. They go to the device and nowhere else. */
export async function saveShare(old: string | null, share: Omit<Share, 'away'>, passwords: Record<string, string>): Promise<boolean> {
  const { facts } = get()
  const first = !facts?.ours.length && !facts?.others.length
  const done = await busy(say('shares.sharing'), async () => {
    for (const name of share.guests ? [] : share.people) if (passwords[name]) await asRoot('share-person', ['set', name], `${passwords[name]}\n`)
    await asRoot('share-set', ['set', old ?? '', share.name, share.folder, share.change ? 'yes' : 'no', share.guests ? 'yes' : 'no', share.guests ? '' : share.people.join(' ')])
    await openAtHome(first)
  })
  if (done) set((s) => ({ people: s.people && [...new Set([...s.people, ...Object.keys(passwords).filter((n) => passwords[n])])] }))
  return done
}

export function removeShare(share: Share, then?: () => void) {
  ask({
    title: say('shares.stopSharing', { name: share.name }), text: say('shares.stopSharingText'),
    answers: [{ label: say('shares.cancel') }, { label: say('shares.stopIt'), is: 'harm', run: () => void busy(say('shares.stopping'), async () => {
      await asRoot('share-remove', ['remove', share.name])
      const { facts } = get()
      if (facts?.ours.length === 1 && !facts.others.length) await closeAtHome()
    }).then((done) => { if (done) { tell({ text: say('shares.noLongerShared', { name: share.name }) }); then?.() } }) }],
  })
}

/** What the form for one folder holds. Both apps show it in their own way. `old` is the one that changes, `start` the folder of a new one. */
export function useShareForm(old: Share | null, start: string, done: (name: string) => void) {
  const me = useApp((s) => s.info!.user)
  const { people: known, busy } = useShares()
  const all = usePeople((s) => s.people?.all)
  const [folder, setFolder] = useState(old?.folder ?? start)
  const [typed, setName] = useState<string | null>(old?.name ?? null)
  const [change, setChange] = useState(old?.change ?? true)
  const [guests, setGuests] = useState(old?.guests ?? false)
  const [chosen, setChosen] = useState<string[]>(old?.people.length ? old.people : [me])
  const [passwords, setPasswords] = useState<Record<string, string>>({})
  /** Who gets a new password, although there is one. */
  const [again, setAgain] = useState<string[]>([])
  useEffect(() => void loadPeople(), [])
  const names = [...new Set([...(all?.filter((p) => p.canSignIn && p.name !== 'root').map((p) => p.name) ?? [me]), ...(old?.people ?? [])])]
  const asks = (name: string) => !known?.includes(name) || again.includes(name)
  const people = names.map((name) => ({ name, about: all?.find((p) => p.name === name)?.about ?? '', on: chosen.includes(name), asks: asks(name), password: passwords[name] ?? '' }))
  // Until somebody types a name, it follows the folder.
  const name = typed ?? cleanShare(fileName(folder))
  const wrong = !folder ? say('shares.chooseFolderFirst') : !cleanShare(name) ? say('shares.giveName')
    : guests ? null : !chosen.length ? say('shares.chooseSomebody') : people.some((p) => p.on && p.asks && !p.password) ? say('shares.passwordMissing') : null
  return {
    folder, setFolder, name, setName, clean: cleanShare(name), change, setChange, guests, setGuests, people, wrong, busy: busy !== null,
    toggle: (who: string) => setChosen((c) => (c.includes(who) ? c.filter((n) => n !== who) : [...c, who])),
    setPassword: (who: string, password: string) => setPasswords((p) => ({ ...p, [who]: password })),
    renew: (who: string) => setAgain((a) => [...a, who]),
    save: async () => {
      if (wrong) return false
      const to = cleanShare(name)
      const worked = await saveShare(old?.name ?? null, { name: to, folder, change, guests, people: chosen }, Object.fromEntries(people.filter((p) => p.on && p.asks).map((p) => [p.name, p.password])))
      // They stay no longer than they are needed.
      if (worked) { setPasswords({}); done(to) }
      return worked
    },
  }
}
