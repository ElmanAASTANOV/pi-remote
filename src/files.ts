/** Small helpers for paths and permissions. */
import { say } from './language'
import type { Entry } from './backend'
import { kindOf } from './kinds'
import { isCommand } from './system'

/** Stands for the Trash where a window has a folder. Not a path, so it can't clash with a real one. */
export const TRASH = 'trash:'

export const joinPath = (folder: string, name: string) => (folder === '/' ? `/${name}` : `${folder}/${name}`)
export const parentOf = (path: string) => path.slice(0, path.lastIndexOf('/')) || '/'

export const isWithin = (path: string, folder: string) => path === folder || path.startsWith(folder === '/' ? '/' : `${folder}/`)

/** "notes.txt" becomes "notes 2.txt", or the next number that is free. */
export function freeName(name: string, taken: ReadonlySet<string>): string {
  const dot = name.lastIndexOf('.')
  const [stem, end] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
  let n = 2
  while (taken.has(`${stem} ${n}${end}`)) n++
  return `${stem} ${n}${end}`
}

/** What is wrong with a name, or null. The device checks again. */
export function nameProblem(name: string, taken: Entry[] = []): string | null {
  if (!name.trim()) return say('files.enterName')
  if (name === '.' || name === '..') return say('files.linuxKeepsNameItself')
  if (name.includes('/') || name.includes('\0')) return say('files.nameCantContain')
  if (new TextEncoder().encode(name).length > 255) return say('files.nameTooLong')
  return taken.some((e) => e.name === name) ? say('files.somethingWithNameAlready') : null
}

/** The parts of a path, each with the full path up to it. */
export function crumbs(path: string): { name: string; path: string }[] {
  const parts = path.split('/').filter(Boolean)
  return [{ name: '/', path: '/' }, ...parts.map((name, i) => ({ name, path: `/${parts.slice(0, i + 1).join('/')}` }))]
}

/** What opening an entry leads to. Links count as what they point to. */
export const opensAs = (e: Pick<Entry, 'kind' | 'targetKind'>) => (e.kind === 'link' ? e.targetKind : e.kind)

export type Who = 'owner' | 'group' | 'others'
export type Right = 'read' | 'write' | 'run'
const SHIFT: Record<Who, number> = { owner: 6, group: 3, others: 0 }
const BIT: Record<Right, number> = { read: 4, write: 2, run: 1 }

export const hasRight = (mode: string, who: Who, right: Right) => (parseInt(mode, 8) & (BIT[right] << SHIFT[who])) !== 0

/** Flips one right and leaves all others, including the special bits, as they are. */
export function flipRight(mode: string, who: Who, right: Right): string {
  return (parseInt(mode, 8) ^ (BIT[right] << SHIFT[who])).toString(8).padStart(3, '0')
}

/** The way ls writes it, such as rwxr-xr-x. */
export function modeText(mode: string): string {
  const bits = parseInt(mode, 8)
  const special = [bits & 0o4000, bits & 0o2000, bits & 0o1000]
  return (['owner', 'group', 'others'] as const)
    .map((who, i) => {
      const run = hasRight(mode, who, 'run')
      const letter = i === 2 ? 't' : 's'
      const last = special[i] ? (run ? letter : letter.toUpperCase()) : run ? 'x' : '-'
      return (hasRight(mode, who, 'read') ? 'r' : '-') + (hasRight(mode, who, 'write') ? 'w' : '-') + last
    })
    .join('')
}

export type SortKey = 'name' | 'size' | 'modified' | 'kind'

const names = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** By the chosen column, and folders before all else if wanted. "file10" comes after "file9". */
export function sortEntries(entries: Entry[], key: SortKey, down: boolean, foldersFirst = true): Entry[] {
  const kinds = key === 'kind' ? new Map(entries.map((e) => [e, kindOf(e).name])) : null
  const byName = (a: Entry, b: Entry) => names.compare(a.name, b.name)
  const order = (a: Entry, b: Entry) =>
    key === 'name' ? byName(a, b) : (kinds ? names.compare(kinds.get(a)!, kinds.get(b)!) : (a[key as 'size'] - b[key as 'size'])) || byName(a, b)
  return entries.toSorted(
    (a, b) => (foldersFirst ? Number(opensAs(b) === 'folder') - Number(opensAs(a) === 'folder') : 0) || (down ? order(b, a) : order(a, b)),
  )
}

/** The mounted disk that `path` lies on. */
export const mountOf = (path: string, mounts: string[]) => mounts.filter((m) => isWithin(path, m)).reduce((a, b) => (b.length > a.length ? b : a), '/')

/** Text boxes turn every line end into \n, so remember the file's own and put it back on saving. */
export type LineEnds = '\n' | '\r\n' | 'mixed'

export function lineEndsOf(text: string): LineEnds {
  const windows = text.split('\r\n').length - 1
  const returns = text.split('\r').length - 1
  const newlines = text.split('\n').length - 1
  if (returns === 0) return '\n'
  return windows === returns && windows === newlines ? '\r\n' : 'mixed'
}

export const toBox = (text: string) => text.replaceAll('\r\n', '\n')
export const fromBox = (text: string, ends: LineEnds) => (ends === '\r\n' ? text.replaceAll('\n', '\r\n') : text)

/** What is marked in a list. `from` is where a range starts and `at` is where the arrow keys go on. */
export interface Picked { names: ReadonlySet<string>; from: string | null; at: string | null }
export const NOTHING: Picked = { names: new Set(), from: null, at: null }

/** Marks as Finder does: a click takes one, ⌘ adds or drops one, shift takes all in between. */
export function pick(order: string[], old: Picked, name: string, how: 'one' | 'toggle' | 'range'): Picked {
  if (how === 'toggle') {
    const names = new Set(old.names)
    if (!names.delete(name)) names.add(name)
    return { names, from: name, at: name }
  }
  const start = how === 'range' && old.from !== null ? order.indexOf(old.from) : -1
  if (start < 0) return { names: new Set([name]), from: name, at: name }
  const end = order.indexOf(name)
  return { names: new Set(order.slice(Math.min(start, end), Math.max(start, end) + 1)), from: old.from, at: name }
}

export const howFrom = (e: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }) => (isCommand(e) ? 'toggle' : e.shiftKey ? 'range' : 'one')
