import { say } from '../language'
/** Turns the folder sizes the device measured into what fills the disk. */

export interface Share {
  id: 'system' | 'homes' | 'data' | 'logs' | 'rest'
  name: string
  about: string
  bytes: number
}

export interface Space {
  shares: Share[]
  /** The largest folders, none inside another one of them. */
  folders: { path: string; bytes: number; kind: Share['id'] }[]
}

const NAMES: Record<Share['id'], [string, string]> = {
  system: [say('space.systemPrograms'), say('space.whatCameWithSystem')],
  homes: [say('space.homeFolders'), say('space.filesPeopleWhoUse')],
  data: [say('space.programData'), say('space.databasesContainersDownloadsPrograms')],
  logs: [say('space.logs'), say('space.whatProgramsWroteDown')],
  rest: [say('space.other'), say('space.allOtherFoldersWhat')],
}

const kindOf = (path: string): Share['id'] =>
  /^\/(home|root)(\/|$)/.test(path) ? 'homes'
    : /^\/var\/log(\/|$)/.test(path) ? 'logs'
      : /^\/(var|srv)(\/|$)/.test(path) ? 'data'
        : /^\/(usr|opt|etc|boot|bin|sbin|lib\w*|snap)(\/|$)/.test(path) ? 'system' : 'rest'

/** `used` is what the disk itself says. Folders the app may not see are missing in the text, so the rest makes up for it. */
export function readSpace(text: string, used: number): Space {
  const sizes = new Map<string, number>()
  for (const line of text.split('\n')) {
    const match = /^(\d+)\t(\/.*)$/.exec(line)
    if (match) sizes.set(match[2]!, Number(match[1]) * 1024)
  }
  const depth = (path: string) => (path === '/' ? 0 : path.split('/').length - 1)
  const totals: Record<Share['id'], number> = { system: 0, homes: 0, data: 0, logs: 0, rest: 0 }
  for (const [path, size] of sizes) if (depth(path) === 1) totals[kindOf(path)] += size
  const logs = sizes.get('/var/log') ?? 0
  totals.logs += logs
  totals.data = Math.max(0, totals.data - logs)
  const known = totals.system + totals.homes + totals.data + totals.logs
  totals.rest = Math.max(totals.rest, used - known, 0)

  // Go down into a folder as long as one or a few folders in it hold most of it. Those are the better answer.
  const below = (path: string) => [...sizes].filter(([p]) => p !== path && depth(p) === depth(path) + 1 && (path === '/' || p.startsWith(`${path}/`)))
  const found: Space['folders'] = []
  const look = (path: string, size: number) => {
    const inside = below(path)
    const large = inside.filter(([, s]) => s > size * 0.25)
    if (large.length && large.reduce((sum, [, s]) => sum + s, 0) > size * 0.6) inside.forEach(([p, s]) => look(p, s))
    else found.push({ path, bytes: size, kind: kindOf(path) })
  }
  below('/').forEach(([p, s]) => look(p, s))
  return {
    shares: (Object.keys(NAMES) as Share['id'][]).map((id) => ({ id, name: NAMES[id][0], about: NAMES[id][1], bytes: totals[id] })).filter((s) => s.bytes > 0),
    folders: found.sort((a, b) => b.bytes - a.bytes).filter((f) => f.bytes >= 1024 * 1024).slice(0, 24),
  }
}
