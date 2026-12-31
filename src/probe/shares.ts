/** Reads what src-tauri/src/tools/share-facts.sh prints: the folders that the device shares at home with Samba. */
import { partsOf } from './blocks'

export interface Share {
  name: string
  folder: string
  /** Who opens it may also change files. */
  change: boolean
  /** Anybody at home may open it, without a password. */
  guests: boolean
  people: string[]
  /** Its disk is not there right now, so nobody can open it. */
  away: boolean
}
export interface ShareFacts {
  /** "none" is a device that the app can't install Samba on. */
  samba: 'on' | 'off' | 'missing' | 'none'
  /** What others at home find it by: its name, or its address if it gives out no names. */
  host: string
  /** Made here. */
  ours: Share[]
  /** Made by hand, which the app leaves alone. */
  others: { name: string; folder: string }[]
}

type Section = { name: string; values: Record<string, string> }
function sectionsOf(text = ''): Section[] {
  const all: Section[] = []
  for (const line of text.split('\n')) {
    const start = /^\s*\[(.+)\]\s*$/.exec(line)
    if (start) all.push({ name: start[1]!, values: {} })
    const at = line.indexOf('=')
    if (!start && at > 0) all.at(-1) && (all.at(-1)!.values[line.slice(0, at).trim().toLowerCase()] = line.slice(at + 1).trim())
  }
  return all
}
const OWN = new Set(['global', 'homes', 'printers', 'print$'])

export function readShares(text: string): ShareFacts {
  const parts = partsOf(text)
  const away = new Set((parts.away ?? '').split('\n').filter(Boolean))
  const ours = sectionsOf(parts.ours).map(({ name, values: v }): Share => ({
    name, folder: v.path ?? '', change: v['read only'] === 'no', guests: v['guest ok'] === 'yes', people: (v['valid users'] ?? '').split(/\s+/).filter(Boolean),
    away: away.has((v['root preexec'] ?? '').replace(/^.*mountpoint -q /, '')),
  }))
  const known = new Set(ours.map((s) => s.name.toLowerCase()))
  const own = (parts.own ?? '').trim().toLowerCase()
  const samba = (parts.samba ?? '').trim()
  return {
    samba: samba === 'on' || samba === 'off' || samba === 'missing' ? samba : 'none',
    host: (parts.local ?? '').trim() === 'yes' && own ? `${own}.local` : (parts.way ?? '').trim() || own,
    ours,
    others: sectionsOf(parts.all).filter((s) => !OWN.has(s.name.toLowerCase()) && !known.has(s.name.toLowerCase())).map((s) => ({ name: s.name, folder: s.values.path ?? '' })),
  }
}

/** Where others find it: what goes into the Finder, and what goes into the Explorer. */
export const addressesOf = (host: string, name: string) => ({ mac: `smb://${host}/${encodeURIComponent(name)}`, windows: `\\\\${host}\\${name}` })

/** Signs that Samba, Windows and the device all take. The device checks it again, see tools.rs. */
export const cleanShare = (text: string) => text.replace(/[^\p{L}\p{N} ._-]+/gu, '-').replace(/^[^\p{L}\p{N}]+/u, '').slice(0, 40).replace(/[ .]+$/, '')
