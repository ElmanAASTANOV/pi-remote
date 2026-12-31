import { say } from '../language'
/** Turns what the device says about its accounts into values. */

export interface Person {
  name: string
  /** The full name, if somebody entered one. */
  about: string
  id: number
  home: string
  /** False when the account has no shell, so nobody can sign in with it. */
  canSignIn: boolean
  admin: boolean
  groups: string[]
  signedIn: boolean
  /** How many programs run in this user's name. */
  programs: number
}

export interface People {
  /** Who the app signed in as. */
  me: string
  /** True if the device has the tools to add and delete accounts. */
  canChange: boolean
  /** The signed-in user first, root last. */
  all: Person[]
}

const ADMINS = ['sudo', 'wheel', 'admin']

export function readPeople(text: string): People {
  const lines = text.split('\n').map((l) => l.split(':'))
  const tagged = (tag: string) => lines.filter((l) => l[0] === tag).map((l) => l.slice(1))
  const me = tagged('me')[0]?.[0] ?? ''
  const meAdmin = tagged('admin').length > 0
  const here = new Set(tagged('in').map(([name]) => name))
  const programs = new Map(tagged('runs').map(([name, count]) => [name, Number(count) || 0]))
  const all = tagged('user').map(([name = '', id, home = '', shell = '', groups = '', ...about]): Person => {
    const list = groups.split(' ').filter(Boolean)
    return {
      name, id: Number(id), home, groups: list,
      about: about.join(':').split(',')[0]!.trim(),
      canSignIn: !/\/(nologin|false)$/.test(shell),
      admin: name === 'root' || (name === me && meAdmin) || list.some((g) => ADMINS.includes(g)),
      signedIn: name === me || here.has(name),
      programs: programs.get(name) ?? 0,
    }
  })
  const rank = (p: Person) => (p.name === me ? 0 : p.id === 0 ? 2 : 1)
  return { me, canChange: tagged('tool').length > 0, all: all.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name)) }
}

/** What Linux allows as a user name everywhere. Null if it is fine. */
export const nameProblem = (name: string, people: People | null): string | null =>
  !/^[a-z_][a-z0-9_-]{0,31}$/.test(name) ? say('users.useSmallLettersDigits') : people?.all.some((p) => p.name === name) ? say('users.thereAlreadyUserWith') : null

/** A user name made from a full name: "Anna Weiß" becomes "anna". */
export const suggestName = (about: string) =>
  about.trim().split(/\s+/)[0]!.toLowerCase().replaceAll('ß', 'ss').normalize('NFD').replace(/[^a-z0-9_-]/g, '').replace(/^[0-9-]+/, '').slice(0, 32)
