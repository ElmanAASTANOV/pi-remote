/** The scripts in src-tauri/src/tools print parts that start with "@name", and systemctl prints blocks of Name=value. */

export type Block = Record<string, string>

/** The text of each part, without the line that names it. What follows the name on that line comes first. */
export function partsOf(text: string): Record<string, string> {
  const out: Record<string, string> = {}
  let name = ''
  for (const line of text.split('\n')) {
    const start = /^@([a-z]+)(?: (.*))?$/.exec(line)
    if (start) out[(name = start[1]!)] = start[2] ?? ''
    else if (name) out[name] += (out[name] ? '\n' : '') + line
  }
  return out
}

export function blocksOf(text = ''): Block[] {
  const blocks: Block[] = []
  for (const part of text.split(/\n\s*\n/)) {
    const block: Block = {}
    for (const line of part.split('\n')) {
      const at = line.indexOf('=')
      if (at <= 0) continue
      const name = line.slice(0, at)
      // A timer with several times has a line for each.
      block[name] = name in block && name.startsWith('Timers') ? `${block[name]}\n${line.slice(at + 1)}` : line.slice(at + 1)
    }
    if (Object.keys(block).length) blocks.push(block)
  }
  return blocks
}

/** systemd counts microseconds since the start of the device. Gives back milliseconds since 1970, or null for never. */
export function sinceStart(monotonic: string | undefined, up: number, now: number): number | null {
  const at = Number(monotonic)
  return at > 0 ? now - (up * 1000 - at / 1000) : null
}
