/** Sorts, filters and nests processes for the list. */
import type { Process } from './monitor'

export type Column = 'name' | 'cpu' | 'memory' | 'disk' | 'network' | 'ports' | 'folder' | 'user' | 'pid' | 'age'

export interface Use { cpu: number; memory: number; disk: number; network: number }

export interface Row {
  process: Process
  depth: number
  /** How many processes hang below it, at any depth. */
  below: number
  open: boolean
  /** Only shown because something below it matches the search. */
  faint: boolean
  /** Its own use, or with everything below it while it is closed. */
  use: Use
}

export interface Order {
  column: Column
  down: boolean
  tree: boolean
  words: string
  closed: ReadonlySet<number>
  /** Keeps rows where they are, by process number. For while the pointer is on the list. */
  hold?: ReadonlyMap<number, number>
}

export const useOf = (p: Process): Use => ({ cpu: p.cpu, memory: p.memory, disk: (p.read ?? 0) + (p.write ?? 0), network: p.down + p.up })
const isUse = (c: Column): c is keyof Use => c === 'cpu' || c === 'memory' || c === 'disk' || c === 'network'

const matches = (p: Process, words: string) =>
  `${p.name} ${p.command} ${p.pid} ${p.user ?? ''} ${p.ports.map((x) => `:${x.number}`).join(' ')} ${p.folder ?? ''} ${p.service?.name ?? ''}`.toLowerCase().includes(words)

export function arrange(processes: Process[], order: Order): Row[] {
  const { column, down, tree, closed, hold } = order
  const words = order.words.trim().toLowerCase()
  const hits = new Set(words ? processes.filter((p) => matches(p, words)) : processes)

  const byPid = new Map(processes.map((p) => [p.pid, p]))
  const children = new Map<number, Process[]>()
  const top: Process[] = []
  for (const p of processes) {
    if (!byPid.has(p.parent) || p.parent === p.pid) top.push(p)
    else if (children.has(p.parent)) children.get(p.parent)!.push(p)
    else children.set(p.parent, [p])
  }
  const sums = new Map<Process, { use: Use; below: number; hit: boolean }>()
  function add(p: Process): { use: Use; below: number; hit: boolean } {
    const total = { use: useOf(p), below: 0, hit: hits.has(p) }
    for (const c of children.get(p.pid) ?? []) {
      const part = add(c)
      total.use.cpu += part.use.cpu
      total.use.memory += part.use.memory
      total.use.disk += part.use.disk
      total.use.network += part.use.network
      total.below += part.below + 1
      total.hit ||= part.hit
    }
    sums.set(p, total)
    return total
  }
  top.forEach(add)

  // In the tree a parent counts with all below it, so a busy child pulls its branch up.
  const value = (p: Process): number | string | null =>
    isUse(column) ? (tree ? sums.get(p)!.use : useOf(p))[column]
    : column === 'ports' ? (p.ports[0]?.number ?? null)
    : column === 'name' ? p.name.toLowerCase()
    : p[column]
  const compare = (a: Process, b: Process) => {
    if (hold) {
      const kept = (hold.get(a.pid) ?? Infinity) - (hold.get(b.pid) ?? Infinity)
      if (kept) return kept
    }
    const [x, y] = [value(a), value(b)]
    if (x === null || y === null) return Number(x === null) - Number(y === null) || a.pid - b.pid // nothing to show goes last
    const by = typeof x === 'string' ? x.localeCompare(String(y), undefined, { numeric: true }) : x - Number(y)
    return (down ? -by : by) || a.pid - b.pid
  }

  if (!tree) return [...hits].sort(compare).map((process) => ({ process, depth: 0, below: 0, open: false, faint: false, use: useOf(process) }))
  const rows: Row[] = []
  function walk(list: Process[], depth: number) {
    for (const process of list.filter((p) => sums.get(p)!.hit).sort(compare)) {
      const { use, below } = sums.get(process)!
      const open = below > 0 && (words !== '' || !closed.has(process.pid))
      rows.push({ process, depth, below, open, faint: !hits.has(process), use: open ? useOf(process) : use })
      if (open) walk(children.get(process.pid)!, depth + 1)
    }
  }
  walk(top, 0)
  return rows
}

/** A process and all below it, the lowest first, so nothing is left without its parent on the way. */
export function branch(processes: Process[], pid: number): Process[] {
  const own = processes.find((p) => p.pid === pid)
  if (!own) return []
  return [...processes.filter((p) => p.parent === pid && p.pid !== pid).flatMap((c) => branch(processes, c.pid)), own]
}
