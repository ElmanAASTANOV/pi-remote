import { say } from '../language'
import type { Device } from '../backend'

/** Linux 6.12.47+rpt-rpi-v8 aarch64, in parts. Null if the text looks different. */
export function readKernel(text: string): { system: string; version: string; build: string; chip: string; bits: 32 | 64 } | null {
  const found = /^(\S+) (\d+(?:\.\d+)*)(\S*) (\S+)$/.exec(text.trim())
  if (!found) return null
  const [, system, version, build, chip] = found as unknown as [string, string, string, string, string]
  return { system, version, build: build.replace(/^[+-]/, ''), chip, bits: /64|s390x/.test(chip) ? 64 : 32 }
}

/** What the load of the last 1, 5 and 15 minutes means for this many cores. */
export function loadInWords(load: number[], cores: number): { now: string; trend: 'up' | 'down' | 'even' } {
  const [now = 0, , before = now] = load.map((n) => n / cores)
  const change = now - before
  return {
    now: now > 1 ? say('about.overloaded') : now > 0.7 ? say('about.busy') : now > 0.2 ? say('about.atWork') : say('about.mostlyIdle'),
    trend: change > 0.1 ? 'up' : change < -0.1 ? 'down' : 'even',
  }
}

/** What to type in the Mac's Terminal to get to the device the way the app does. */
export const sshCommand = (d: Device) =>
  ['ssh', d.address && `-o HostName=${d.address}`, d.port && `-p ${d.port}`, d.user ? `${d.user}@${d.target}` : d.target].filter(Boolean).join(' ')
