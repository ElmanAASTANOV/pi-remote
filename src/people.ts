/** The accounts on the device: who there is, and adding, changing and deleting them. */
import { useEffect } from 'react'
import { create } from 'zustand'
import { backend, toSshError } from './backend'
import { guard } from './guard'
import { readPeople, type People, type Person } from './probe/users'
import { ask, onDevice, switchUser, tell, useApp } from './store'

interface State {
  people: People | null
  reading: boolean
  problem: string | null
  /** Names of accounts with a change on its way. */
  waiting: ReadonlySet<string>
}

const NOTHING: State = { people: null, reading: false, problem: null, waiting: new Set() }
export const usePeople = create<State>(() => NOTHING)
const { getState: get, setState: set } = usePeople
const here = () => useApp.getState().device
const admin = () => (useApp.getState().info?.user === 'root' ? null : 'root')

useApp.subscribe((now, before) => {
  if (now.device !== before.device) set(NOTHING)
})

let turn = 0

export async function loadPeople() {
  const device = here()
  if (!device) return
  const mine = ++turn
  set({ reading: true, problem: null })
  try {
    const people = readPeople(await backend.users(device.id))
    if (here() === device && mine === turn) set({ people })
  } catch (e) {
    if (here() === device && mine === turn) set({ problem: toSshError(e).message })
  } finally {
    if (here() === device && mine === turn) set({ reading: false })
  }
}

/** Shows how the list will be, sends the change and reads the list again. Returns what went wrong, or null. */
async function change(name: string, as: (all: Person[]) => Person[], run: Parameters<typeof onDevice<void>>[1]): Promise<ReturnType<typeof toSshError> | null> {
  const before = get().people
  set((s) => ({ people: s.people && { ...s.people, all: as(s.people.all) }, waiting: new Set([...s.waiting, name]) }))
  let problem = null
  try {
    await onDevice(admin(), run)
  } catch (e) {
    problem = toSshError(e)
    set({ people: before })
  }
  set((s) => ({ waiting: new Set([...s.waiting].filter((n) => n !== name)) }))
  void loadPeople()
  return problem
}

export async function addPerson(user: { name: string; about: string; password: string; admin: boolean }): Promise<string | null> {
  const made: Person = { name: user.name, about: user.about, id: 0, home: `/home/${user.name}`, canSignIn: true, admin: user.admin, groups: [], signedIn: false, programs: 0 }
  const problem = await change(user.name, (all) => [...all.filter((p) => p.name !== 'root'), made, ...all.filter((p) => p.name === 'root')], (on) => backend.addUser(on, user))
  return problem && (problem.kind === 'stopped' ? 'Not added.' : problem.message)
}

export async function changePassword(name: string, password: string): Promise<string | null> {
  const problem = await change(name, (all) => all, (on) => backend.setUserPassword(on, name, password))
  if (!problem) tell({ text: `${name} has a new password.` })
  return problem && (problem.kind === 'stopped' ? 'Not changed.' : problem.message)
}

const refused = (problem: ReturnType<typeof toSshError> | null) => {
  if (problem && problem.kind !== 'stopped') tell({ bad: true, text: `${problem.message}.`.replace(/\.\.$/, '.') })
}

export async function askForAdmin(person: Person) {
  const to = !person.admin
  const go = async () => refused(await change(person.name, (all) => all.map((p) => (p.name === person.name ? { ...p, admin: to } : p)), (on) => backend.setAdmin(on, person.name, to)))
  if (!to) {
    if (await guard({ title: `Take administrator rights from ${person.name}?`, button: 'Take them away', points: [`${person.name} can no longer change the device, or use sudo.`, 'You can give the rights back here.'] })) await go()
    return
  }
  ask({
    title: `Make ${person.name} an administrator?`,
    text: 'Administrators can change everything on the device, read all files and add or delete users.',
    answers: [{ label: 'Cancel' }, { label: 'Make administrator', run: () => void go() }],
  })
}

export function askToDelete(person: Person, endPrograms = false, withFiles?: boolean) {
  const go = async (files: boolean) => {
    if (useApp.getState().as === person.name) await switchUser(null)
    const problem = await change(person.name, (all) => all.filter((p) => p.name !== person.name), (on) => backend.deleteUser(on, person.name, files, endPrograms))
    if (problem?.kind !== 'changed') return refused(problem)
    const count = Number(problem.message)
    ask({
      title: `${person.name} still has ${count} ${count === 1 ? 'program' : 'programs'} running`,
      text: 'The device can only delete a user whose programs have ended. Unsaved work in them is lost.',
      answers: [{ label: 'End them and delete', run: () => askToDelete(person, true, files) }, { label: 'Cancel' }],
    })
  }
  if (withFiles !== undefined) return void go(withFiles)
  const sure = async (files: boolean) => {
    if (await guard({
      title: `Delete ${person.name}${files ? ' and all files' : ''}?`,
      button: 'Delete the user',
      ...(files && { type: person.name }),
      points: [files ? `Everything in ${person.home} is gone for good. It does not go to the Trash.` : `The files in ${person.home} stay, but belong to nobody.`, `${person.name} can no longer sign in, and jobs that run as ${person.name} stop.`],
    })) await go(files)
  }
  ask({
    title: `Delete the user ${person.name}?`,
    text: `You can keep the files in ${person.home}. If you delete them too, they are gone for good.`,
    answers: [{ label: 'Delete user and files', run: () => void sure(true) }, { label: 'Delete user, keep files', run: () => void sure(false) }, { label: 'Cancel' }],
  })
}

/** Whoever uses the device now, for the card at the top of the settings. */
export function useMe() {
  const user = useApp((s) => s.info!.user)
  const name = useApp((s) => s.as) ?? user
  const live = useApp((s) => s.live)
  const people = usePeople((s) => s.people)
  useEffect(() => { if (live && !get().people) void loadPeople() }, [live])
  const person = people?.all.find((p) => p.name === name)
  if (name === 'root') return { name, about: '', role: 'May do everything' }
  return { name, about: person?.about ?? '', role: !person ? 'Account' : person.admin ? 'Administrator' : 'User' }
}
