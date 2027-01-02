/** Reads what src-tauri/src/tools/tunnel-speed.sh prints: how fast a public app answers just now, and what it uses. Null where nobody can tell. */
export interface Speed {
  /** Milliseconds until the app on the device begins to answer: the middle one, the fastest and the slowest. */
  answer: { middle: number; least: number; most: number } | 'none' | null
  /** Milliseconds to Cloudflare and back, for the whole tunnel. */
  way: number | null
  /** Percent of one core. */
  cpu: number | null
  memory: number | null
  /** The memory of the device. */
  total: number | null
  /** Of all addresses, since the tunnel started. */
  errors: { bad: number; all: number } | null
}

export function readSpeed(out: string): Speed {
  const s: Speed = { answer: null, way: null, cpu: null, memory: null, total: null, errors: null }
  const took: number[] = []
  for (const line of out.split('\n')) {
    const [kind, a, b] = line.trim().split(' ')
    if (kind === 'answer' && a === '-') s.answer = 'none'
    else if (kind === 'answer') took.push(Number(a) * 1000)
    else if (kind === 'way' || kind === 'cpu' || kind === 'memory' || kind === 'total') s[kind] = Number(a)
    else if (kind === 'errors') s.errors = { bad: Number(a), all: Number(b) }
  }
  took.sort((a, b) => a - b)
  if (s.answer !== 'none' && took.length) s.answer = { middle: took[Math.floor(took.length / 2)]!, least: took[0]!, most: took.at(-1)! }
  return s
}
