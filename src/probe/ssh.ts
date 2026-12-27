/** Reads what src-tauri/src/tools/ssh-facts.sh prints: how the device lets people in over SSH. */

export type RootWay = 'yes' | 'key' | 'no'

export interface SshKey {
  /** `SHA256:…`, the same on every computer. */
  print: string
  kind: string
  bits: number
  name: string
}

export interface SignIn {
  at: number
  ok: boolean
  user: string
  from: string
  /** `publickey` or `password`, if the device says. */
  how: string
  print: string | null
}

export interface SshPerson {
  /** False if this user may not see the keys and the password of the other one. */
  known: boolean
  /** Null if the device does not say. */
  password: boolean | null
  keys: SshKey[]
}

export interface SshFacts {
  on: boolean
  boots: boolean
  /** ssh.socket opens the port, so sshd has no say in it. */
  bySocket: boolean
  /** The address of this Mac, as the device sees it. */
  from: string
  port: number
  passwords: boolean
  root: RootWay
  /** sshd marks its packets as urgent or as something for the background. Some Wi-Fi loses the second kind. */
  marks: boolean
  /** Files that this user may not read, so the values above may be wrong. */
  hidden: string[]
  /** The keys of the one who signed in. */
  keys: SshKey[]
  /** Everybody with a shell, by name. */
  people: Map<string, SshPerson>
  rules: Record<'allowusers' | 'denyusers' | 'allowgroups' | 'denygroups', string[]>
  signIns: SignIn[]
}

const PARTS = /^@(state|effective|file|hidden|people|signins)(?: (.*))?$/

/** sshd takes the first value it finds, except for ports, which add up. What stands after `Match` only counts for some. */
function valuesOf(files: Map<string, string[]>): { values: Map<string, string>; rules: SshFacts['rules'] } {
  const found = new Map<string, string>()
  const rules = noRules()
  const walk = (lines: string[]): void => {
    for (const line of lines) {
      const [, name = '', value = ''] = /^\s*(\w+)[\s=]+(.*?)\s*$/.exec(line) ?? []
      const key = name.toLowerCase()
      if (key === 'match') return
      if (key === 'include') {
        for (const [path, inner] of files) if (path !== MAIN && value.includes('sshd_config.d')) walk(inner)
      } else if (key in rules) rules[key as keyof typeof rules].push(...value.split(/\s+/))
      else if (key && !found.has(key)) found.set(key, value.replace(/^"|"$/g, '').toLowerCase())
    }
  }
  walk(files.get(MAIN) ?? [])
  return { values: found, rules }
}
const noRules = (): SshFacts['rules'] => ({ allowusers: [], denyusers: [], allowgroups: [], denygroups: [] })
const MAIN = '/etc/ssh/sshd_config'

function readKey(line: string): SshKey[] {
  const [, bits, print, name, kind] = /^(\d+) (SHA256:\S+) (.*) \(([\w-]+)\)$/.exec(line) ?? []
  return print ? [{ print, bits: Number(bits), kind: kind!, name: name === 'no comment' ? '' : name! }] : []
}

function readSignIn(line: string): SignIn[] {
  const [, at, says = ''] = /^(\d+\.\d+) \S+ sshd[^:]*: (.*)$/.exec(line) ?? []
  if (!at) return []
  const base = { at: Number(at) * 1000, print: null }
  const [, word, how, , user, from, print] = /^(Accepted|Failed) (\S+) for (invalid user )?(.*?) from (\S+) port \d+(?: ssh2)?(?:: \S+ (SHA256:\S+))?/.exec(says) ?? []
  if (word) return [{ ...base, ok: word === 'Accepted', how: how!, user: user!, from: from!, print: print ?? null }]
  const other = /^Invalid user (.*?) from (\S+)/.exec(says) ?? /^error: maximum authentication attempts exceeded for (?:invalid user )?(.*?) from (\S+)/.exec(says)
    ?? /authenticating user (\S+) (\S+) port .*\[preauth\]/.exec(says)
  return other ? [{ ...base, ok: false, how: '', user: other[1]!, from: other[2]! }] : []
}

export function readSsh(text: string): SshFacts {
  const parts: Record<string, string[]> = {}
  const files = new Map<string, string[]>()
  const hidden: string[] = []
  let into: string[] = []
  for (const line of text.split('\n')) {
    const [, part, rest = ''] = PARTS.exec(line) ?? []
    if (!part) into.push(line)
    else if (part === 'hidden') hidden.push(rest)
    else {
      into = []
      if (part === 'file') files.set(rest, into)
      else parts[part] = into
    }
  }
  const state = new Map((parts.state ?? []).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
  // Root gets the values from sshd itself.
  const sure = (parts.effective ?? []).some(Boolean)
  const inFiles = valuesOf(files)
  const values = sure ? new Map((parts.effective ?? []).toReversed().map((l) => [l.slice(0, l.indexOf(' ')), l.slice(l.indexOf(' ') + 1)])) : inFiles.values
  const rules = sure ? noRules() : inFiles.rules
  if (sure) for (const line of parts.effective!) {
    const [key = '', ...names] = line.split(/\s+/)
    if (key in rules) rules[key as keyof typeof rules].push(...names)
  }
  const people: SshFacts['people'] = new Map()
  let person: SshPerson | undefined
  for (const line of parts.people ?? []) {
    const [, name, sees, word = ''] = /^user (\S+) (yes|no) ?(\w*)$/.exec(line) ?? []
    // Some systems say P, L and NP, others PS, LK and NP.
    if (name) people.set(name, (person = { known: sees === 'yes', password: word ? word.startsWith('P') : null, keys: [] }))
    else person?.keys.push(...readKey(line))
  }
  const root = values.get('permitrootlogin') ?? 'prohibit-password'
  return {
    on: state.get('active') === 'active' || state.get('socket') === 'active',
    boots: state.get('boot') !== 'disabled' || state.get('socket') === 'active',
    bySocket: state.get('socket') === 'active',
    from: state.get('from') ?? '',
    port: Number(values.get('port') ?? 22) || 22,
    passwords: (values.get('passwordauthentication') ?? 'yes') === 'yes',
    marks: !/^(cs0|none)( (cs0|none))?$/.test(values.get('ipqos') ?? ''),
    root: root === 'yes' ? 'yes' : root === 'no' ? 'no' : 'key',
    hidden: sure ? [] : hidden,
    keys: people.get(state.get('me') ?? '')?.keys ?? [],
    people, rules,
    signIns: (parts.signins ?? []).flatMap(readSignIn),
  }
}

/** `an*` and `pi@192.168.1.5` are fine for sshd too. */
const fits = (pattern: string, name: string) => new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replaceAll('*', '.*').replaceAll('?', '.')}$`).test(name)

/** If somebody may sign in at all, and with what. */
export function entryOf(f: SshFacts, who: { name: string; groups: string[]; canSignIn: boolean }): { open: boolean; key: boolean; password: boolean; known: boolean } {
  const { allowusers, denyusers, allowgroups, denygroups } = f.rules
  const inGroup = (all: string[]) => all.some((g) => who.groups.some((mine) => fits(g, mine)))
  const kept = denyusers.some((u) => fits(u, who.name)) || inGroup(denygroups)
    || (allowusers.length > 0 && !allowusers.some((u) => fits(u.split('@')[0]!, who.name))) || (allowgroups.length > 0 && !inGroup(allowgroups))
  const isRoot = who.name === 'root'
  const person = f.people.get(who.name)
  const open = who.canSignIn && !kept && !(isRoot && f.root === 'no')
  return { open, known: person?.known ?? false, key: open && !!person?.keys.length, password: open && f.passwords && person?.password !== false && (!isRoot || f.root === 'yes') }
}

/** Who knocks in vain, the busiest first. One try may leave several lines, so lines of the same second count once. */
export function knocksOf(signIns: SignIn[]): { from: string; tries: number; names: string[]; last: number }[] {
  const all = new Map<string, { from: string; seen: Set<number>; names: Set<string>; last: number }>()
  for (const s of signIns) {
    if (s.ok) continue
    const one = all.get(s.from) ?? { from: s.from, seen: new Set(), names: new Set(), last: 0 }
    one.seen.add(Math.floor(s.at / 1000))
    one.names.add(s.user)
    one.last = Math.max(one.last, s.at)
    all.set(s.from, one)
  }
  return [...all.values()].map((k) => ({ from: k.from, tries: k.seen.size, names: [...k.names], last: k.last })).sort((a, b) => b.tries - a.tries || b.last - a.last)
}

/** How hard it is to get in without being asked, from 0 to 3. */
export const strengthOf = (f: SshFacts, keyWorks: boolean) => Number(keyWorks) + Number(!f.passwords) + Number(f.root !== 'yes')

export function portProblem(text: string, now: number): string | null {
  const port = Number(text)
  if (!/^\d+$/.test(text) || port < 1 || port > 65535) return 'A port is a number from 1 to 65535'
  if (port === now) return 'SSH uses this port already'
  if ([80, 443, 53, 5900].includes(port)) return 'Websites and other programs use this port'
  return port < 1024 && port !== 22 ? 'Ports below 1024 belong to known programs. Take a higher one' : null
}

/** A small picture of a key: 5 by 5 squares, left like right. The same key always looks the same. */
export function faceOf(print: string): { hue: number; cells: boolean[] } {
  const bytes = [...atob(print.replace('SHA256:', '').padEnd(44, '='))].map((c) => c.charCodeAt(0))
  const half = Array.from({ length: 15 }, (_, i) => (bytes[i + 2]! & 1) === 1)
  return { hue: Math.round(((bytes[0]! * 256 + bytes[1]!) / 65536) * 360), cells: Array.from({ length: 25 }, (_, i) => half[Math.floor(i / 5) * 3 + Math.min(i % 5, 4 - (i % 5))]!) }
}
