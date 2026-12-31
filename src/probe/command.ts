import { say } from '../language'
/** Finds the files that a line of cron starts, so the device can say if they are there and may run. */

export interface Needed {
  /** A program must be executable. A script that python3 or sh gets only has to be readable. */
  how: 'run' | 'read'
  file: string
  /** What reads the script, such as python3. */
  by?: string
}
/** What to call a command that nobody gave a name: the script it starts, or all of it if that is not a file. */
export function shortName(command: string): string {
  const files = filesOf(command)
  const file = files.find((f) => f.how === 'read') ?? files.find((f) => f.file.includes('/'))
  return (file && nameOf(file.file)) || command
}

export type Found = 'ok' | 'missing' | 'folder' | 'closed' | 'noexec' | 'noread'
export interface Checked extends Needed { found: Found; /** Where cron finds a program that has no folder in its name. */ at: string }

const READERS = /^(?:python[\d.]*|(?:ba|da|z|k)?sh|node|perl|ruby|php)$/
const WRAPPERS = new Set(['nice', 'nohup', 'exec', 'time', 'sudo'])
/** The shell does these itself. */
const BUILT_IN = new Set(['cd', 'echo', 'test', '[', 'true', 'false', 'export', '.', 'source', 'set', 'exit', 'if', 'then', 'else', 'fi', 'for', 'do', 'done', 'while'])
const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)

/** Takes the file for the output off a command, if it is written as the app writes it. */
export function outputOf(command: string): { command: string; file: string | null } {
  const m = /^(.+) >> "(?:\$HOME\/)?([^"]+)" 2>&1$/.exec(command)
  if (!m) return { command, file: null }
  const [, before = '', file = ''] = m
  // The brackets are the app's own, if there is only this one pair.
  return { command: /^\([^()]*\)$/.test(before) ? before.slice(1, -1) : before, file: file.replace(/\\%/g, '%') }
}

/** The commands of a script in one line, without its comments. */
export const linesOf = (script: string) => script.replace(/\\\n/g, ' ').split('\n').filter((l) => !/^\s*#/.test(l)).join('; ')

export function filesOf(command: string): Needed[] {
  const all: Needed[] = []
  const words = command.match(/(?:\\.|"(?:\\.|[^"\\])*"|'[^']*'|[^\s;&|()<>"'\\])+|[;&|()]+|\d*[<>]+&?/g) ?? []
  let first = true
  let reader: string | null = null
  let skip = false
  let moved = false // after cd, a path that does not start with / may be anywhere
  const add = (n: Needed) => { if (!moved || /^(\/|~\/|\$HOME\/)/.test(n.file) || (n.how === 'run' && !n.file.includes('/'))) all.push(n) }
  for (const raw of words) {
    if (/^[;&|()]+$/.test(raw)) { first = true; reader = null; skip = false; continue }
    if (/^\d*[<>]+&?$/.test(raw)) { skip = true; continue }
    if (skip) { skip = false; continue }
    const word = raw.replace(/\\(.)|["']/g, '$1')
    // The value of something like $APP is only known when it runs.
    const unknown = /[$`]/.test(word.replace(/^\$HOME\//, '~/'))
    if (first) {
      if (/^\w+=/.test(word) || WRAPPERS.has(word)) continue
      first = false
      if (word === 'cd') moved = true
      if (unknown || BUILT_IN.has(word)) continue
      add({ how: 'run', file: word })
      reader = READERS.test(nameOf(word)) ? nameOf(word) : null
    } else if (reader) {
      if (/^-[cme]/.test(word)) reader = null // the code itself or a module follows, and no file
      else if (!word.startsWith('-')) {
        if (!unknown) add({ how: 'read', file: word, by: reader })
        reader = null
      }
    }
  }
  return all.filter((n, i) => all.findIndex((o) => o.how === n.how && o.file === n.file) === i)
}

/** One line for each file, in the same order: what was found and where. */
export const readChecked = (needed: Needed[], text: string): Checked[] => {
  const lines = text.split('\n')
  return needed.map((n, i) => {
    const [found = 'missing', at = ''] = (lines[i] ?? '').split('\t')
    return { ...n, found: found as Found, at }
  })
}

export function sayFound(c: Checked, user: string): string {
  switch (c.found) {
    case 'ok': return c.how === 'read' ? say('command.thereMayReadRuns', { file: c.file, user, by: c.by }) : c.file.includes('/') ? say('command.thereMayRun', { file: c.file, user }) : say('command.thereAs', { file: c.file, at: c.at })
    case 'missing': return c.file.includes('/') || c.how === 'read' ? say('command.notThereLookPath', { file: c.file }) : say('command.cronDoesNotFind', { file: c.file })
    case 'folder': return say('command.folderNotFile', { file: c.file })
    case 'closed': return say('command.mayNotLookInto', { user, at: c.at, file: c.file })
    case 'noexec': return say('command.thereButMayNot', { file: c.file, user })
    case 'noread': return say('command.thereButMayNotRead', { file: c.file, user })
  }
}
