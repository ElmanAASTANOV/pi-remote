/** Reads what src-tauri/src/tools/disk-health.sh prints: the answer of smartctl for each disk. */

export interface Health {
  /** Tells the disk apart from another one that gets the same name later. */
  id: string
  /** What the disk says about itself. Null if it does not tell. */
  passed: boolean | null
  /** In degrees. */
  heat: number | null
  /** Hours that it has run. */
  hours: number | null
  /** How much of its life is over, from 0 to 1. Only disks without moving parts say so. */
  worn: number | null
  /** Places that it could not read or had to replace. */
  bad: number
  /** It sleeps, and nobody woke it up for this. */
  asleep: boolean
}

type Json = any // what smartctl prints. Every use allows for missing fields.
const number = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null)

function readOne(id: string, text: string): Health {
  let j: Json = {}
  try {
    j = JSON.parse(text) ?? {}
  } catch { /* It said nothing that makes sense, so nobody knows. */ }
  const table: Json[] = j.ata_smart_attributes?.table ?? []
  const raw = (n: number) => number(table.find((a) => a.id === n)?.raw?.value) ?? 0
  const nvme = j.nvme_smart_health_information_log
  const worn = number(nvme?.percentage_used)
  return {
    id,
    // The first bit but one of an NVMe warning is only about heat.
    passed: typeof j.smart_status?.passed === 'boolean' ? j.smart_status.passed && !((number(nvme?.critical_warning) ?? 0) & ~2) : null,
    heat: number(j.temperature?.current) || null,
    hours: number(j.power_on_time?.hours),
    worn: worn === null ? null : Math.min(1, worn / 100),
    // Replaced, waiting to be replaced, and lost for good.
    bad: raw(5) + raw(197) + raw(198) + (number(nvme?.media_errors) ?? 0),
    asleep: !j.smart_status && /STANDBY|SLEEP/.test(text),
  }
}

/** The health of each disk by its name. */
export function readHealth(text: string): Record<string, Health> {
  const all: Record<string, Health> = {}
  for (const part of text.split(/^@disk /m).slice(1)) {
    const [, name, id] = /^(\S+) (\S+)/.exec(part) ?? []
    if (name && id) all[name] = readOne(id, part.slice(part.indexOf('\n') + 1))
  }
  return all
}

/** From good to bad. Null if the disk does not tell. */
export type Mood = 'good' | 'aging' | 'failing'
export function moodOf(h: Health | undefined, worn: { part: number | null; ending: boolean } | null): Mood | null {
  if (h?.passed === false || worn?.ending) return 'failing'
  if ((h?.bad ?? 0) > 0 || (h?.worn ?? 0) >= 0.9 || (worn?.part ?? 0) >= 0.9) return 'aging'
  return h?.passed || worn ? 'good' : null
}

/** From here on a disk counts as almost full. */
export const FULL = 0.9
/** Too hot for a disk, by its kind. One with moving parts suffers earlier. */
export const tooHot = (heat: number, kind: string) => heat >= (kind === 'hdd' ? 55 : 70)
