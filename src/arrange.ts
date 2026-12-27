/** Puts a list of files in order and into groups, as the Mac's Finder does. All of it happens on this Mac. */
import type { Entry } from './backend'
import { opensAs, sortEntries, type SortKey } from './files'
import { kindOf } from './kinds'

export type GroupKey = 'none' | 'kind' | 'modified' | 'size'
export interface Sort { key: SortKey; down: boolean }
export interface Group { name: string | null; entries: Entry[] }

const DAY = 86_400_000
const SIZES: [number, string][] = [[1e9, 'Over 1 GB'], [1e8, '100 MB to 1 GB'], [1e6, '1 MB to 100 MB'], [1e5, '100 KB to 1 MB'], [0, 'Under 100 KB']]

/** `offset` is how far the clock of the device is ahead of UTC, in minutes, so that "Today" is the device's day. */
function groupName(e: Entry, by: GroupKey, now: number, offset: number): [order: number | string, name: string] {
  if (by === 'kind') {
    const { group, drawing } = kindOf(e)
    return [drawing === 'folder' ? '' : drawing === 'plain' ? '\uffff' : group, group]
  }
  if (by === 'size') {
    if (opensAs(e) === 'folder') return [-1, 'Folders']
    const at = SIZES.findIndex(([least]) => e.size >= least)
    return [at, SIZES[at]![1]]
  }
  const day = (at: number) => Math.floor((at + offset * 60_000) / DAY)
  const days = day(now) - day(e.modified)
  if (days < 1) return [0, 'Today']
  if (days === 1) return [1, 'Yesterday']
  if (days < 8) return [2, 'Last 7 days']
  if (days < 31) return [3, 'Last 30 days']
  const at = new Date(e.modified + offset * 60_000)
  const year = at.getUTCFullYear()
  if (year === new Date(now + offset * 60_000).getUTCFullYear()) return [100 - at.getUTCMonth(), new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' }).format(at)]
  return [10_000 - year, String(year)]
}

export function arrange(entries: Entry[], sort: Sort, group: GroupKey, foldersFirst: boolean, now: number, offset: number): Group[] {
  const sorted = sortEntries(entries, sort.key, sort.down, foldersFirst)
  if (group === 'none') return [{ name: null, entries: sorted }]
  const groups = new Map<string, { order: number | string; entries: Entry[] }>()
  for (const e of sorted) {
    const [order, name] = groupName(e, group, now, offset)
    const old = groups.get(name)
    if (old) old.entries.push(e)
    else groups.set(name, { order, entries: [e] })
  }
  return [...groups].sort(([, a], [, b]) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0)).map(([name, { entries }]) => ({ name, entries }))
}
