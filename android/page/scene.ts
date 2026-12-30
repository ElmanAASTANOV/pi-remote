/** What the scenes behind the home screen show while they stand still. */
import type { Levels } from '../../src/living'
import type { Glance } from './glance'

/** Some traffic of each kind, so that ships sail and the river runs in a picture that stands still. */
const USUAL: Levels = { cpu: .3, heat: .1, lava: 0, read: .42, write: .5, down: .34, up: .3, mem: .4, swap: 0, gpu: .2 }
/** Each change draws the whole scene anew, so only one that somebody can see counts. */
export function levelsFrom(now: Glance, before: Levels | null): Levels | null {
  const next = { cpu: now.cpu ?? USUAL.cpu, heat: now.heat === null ? 0 : Math.min(1, Math.max(0, (now.heat - 45) / 40)), mem: now.memory ? 1 - now.memory.available / now.memory.total : USUAL.mem }
  const same = before && Math.abs(next.cpu - before.cpu) < .25 && Math.abs(next.heat - before.heat) < .1 && Math.abs(next.mem - before.mem) < .08
  return same ? null : { ...USUAL, ...next }
}
