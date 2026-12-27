/** Reads what src-tauri/src/tools/disk-facts.sh prints: the disks, their parts, and the free places between them. */
import { partsOf } from './blocks'
import { readDisks, type DiskKind } from './read'

export const SECTOR = 512
/** Parts begin at whole megabytes. */
const STEP = 2048
/** A gap below this many sectors is not worth a part. */
const LEAST = 32 * STEP

export type FileSystem = 'ext4' | 'exfat' | 'vfat'

export interface DiskPart {
  name: string
  /** Tells it apart from another disk that gets the same name later. */
  id: string
  /** In sectors. */
  start: number
  length: number
  size: number
  type: string | null
  label: string | null
  /** Where it is open, or null. */
  mount: string | null
  /** The device opens it at each start. */
  always: boolean
  used: number | null
  /** Sectors right behind it that nothing uses. */
  room: number
}
export interface Gap { start: number; length: number; size: number }

export interface DiskDetails {
  name: string
  id: string
  size: number
  kind: DiskKind
  label: string
  model: string | null
  /** The system runs from it. */
  system: boolean
  readOnly: boolean
  /** Null if it has no table of parts. */
  table: string | null
  /** Its file system, if the whole disk is one without parts. */
  whole: DiskPart | null
  parts: DiskPart[]
  gaps: Gap[]
  /** Why no part can be added. */
  full: string | null
}
export interface DiskFacts { disks: DiskDetails[]; kinds: FileSystem[]; canGrow: boolean; canDivide: boolean }

type Json = any // what lsblk prints. Every use allows for missing fields.

export function readDiskFacts(text: string): DiskFacts {
  const parts = partsOf(text)
  const lines = (name: string) => (parts[name] ?? '').split('\n').filter(Boolean)
  const places = new Map(lines('places').map((l) => l.split(' ')).map(([name, start, length, number, id]) => [name!, { start: Number(start), length: Number(length), number: Number(number), id: id! }]))
  const system = new Set(lines('system'))
  const always = lines('always').map((l) => l.trim().split(/\s+/)[0]!)
  const used = new Map(lines('df').map((l) => l.split(/\s+/)).map((w) => [w[0]!, Number(w[2])]))
  const tools = new Set(lines('tools'))
  let raw: Json[] = []
  try {
    raw = JSON.parse(parts.disks ?? '').blockdevices ?? []
  } catch { /* An lsblk without JSON. Then there is nothing to show. */ }

  const disks = readDisks(parts.disks ?? '', '').flatMap((d): DiskDetails[] => {
    const own = raw.find((r) => r.name === d.name)
    const place = places.get(d.name)
    if (!own || !place) return []
    const read = (r: Json, name: string): DiskPart[] => {
      const p = places.get(name)
      if (!p) return []
      return [{
        name, id: p.id, start: p.start, length: p.length, size: p.length * SECTOR, type: r.fstype ?? null, label: r.label ?? null, mount: r.mountpoint ?? null,
        always: always.some((a) => (r.uuid && a === `UUID=${r.uuid}`) || a === `/dev/${name}` || (r.label && a === `LABEL=${r.label}`)) , used: used.get(`/dev/${name}`) ?? null, room: 0,
      }]
    }
    const all: DiskPart[] = (own.children ?? []).filter((c: Json) => c.type === 'part').flatMap((c: Json) => read(c, String(c.name))).sort((a: DiskPart, b: DiskPart) => a.start - b.start)
    const table: string | null = own.pttype ?? null
    // A table of the new sort has a copy in the last 33 sectors.
    const end = place.length - (table === 'gpt' ? 34 : 0)
    const gaps: Gap[] = []
    let at = STEP
    const gap = (to: number, before: DiskPart | undefined) => {
      const length = to - at
      if (before && length > 0) before.room = length
      const start = Math.ceil(at / STEP) * STEP
      const whole = Math.floor((to - start) / STEP) * STEP
      if (whole >= LEAST) gaps.push({ start, length: whole, size: whole * SECTOR })
    }
    // An extended part of the old sort shows up as 2 sectors and holds others. Too odd to change here.
    const nested = all.some((p) => p.length <= 2)
    all.forEach((p, i) => {
      gap(p.start, all[i - 1])
      at = Math.max(at, p.start + p.length)
    })
    if (table) gap(end, all.at(-1))
    const full = nested ? 'This disk has parts within a part, which the app leaves alone.' : table === 'dos' && all.length >= 4 ? 'This kind of disk holds at most 4 parts.' : null
    return [{
      name: d.name, id: place.id, size: d.size, kind: d.kind, label: d.label, model: d.model, readOnly: d.readOnly, system: system.has(d.name), table,
      whole: !all.length && own.fstype ? (read(own, d.name)[0] ?? null) : null, parts: all, gaps: nested ? [] : gaps, full,
    }]
  })
  return {
    disks, kinds: (['ext4', 'exfat', 'vfat'] as const).filter((k) => tools.has(`mkfs.${k}`)), canGrow: tools.has('resize2fs') && tools.has('sfdisk'), canDivide: tools.has('sfdisk') && tools.has('wipefs') && system.size > 0,
  }
}

/** File systems take different signs. These work in all of them. */
export const cleanLabel = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^[-_]+/, '').slice(0, 11)

export const growsInto = (p: DiskPart, f: DiskFacts) => (f.canGrow && /^ext[234]$/.test(p.type ?? '') && p.room >= LEAST ? p.room * SECTOR : 0)
