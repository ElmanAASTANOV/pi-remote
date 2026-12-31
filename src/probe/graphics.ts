import { say } from '../language'
/** The GPU of a Raspberry Pi: what each model has, and what the readings of src-tauri/src/monitor.rs say about it. */

export interface GpuModel {
  name: string
  /** The chip that holds both the CPU and the GPU. */
  chip: string
  /** How many small cores it has, in how many groups. Null where nobody has published it. */
  cores: number | null
  groups: number | null
  speaks: string
  /** The normal top speeds in MHz, from https://www.raspberrypi.com/documentation/computers/config_txt.html#overclocking-options. */
  v3d: number
  core: number
  ram: number
  /** The RAM may go down to this when there is little to do. */
  ramLow: number
  ramType: string
}

const four = { name: 'VideoCore IV', cores: 12, groups: 3, speaks: 'OpenGL ES 2.0', ramLow: 400, ramType: 'LPDDR2' }
const MODELS: [RegExp, GpuModel][] = [
  [/Zero 2/, { ...four, chip: 'BCM2710A1', v3d: 300, core: 400, ram: 450 }],
  [/Zero/, { ...four, chip: 'BCM2835', v3d: 300, core: 400, ram: 450 }],
  [/(Pi|Module) (4|400)\b/, { name: 'VideoCore VI', chip: 'BCM2711', cores: 8, groups: 2, speaks: 'OpenGL ES 3.1 and Vulkan', v3d: 500, core: 500, ram: 3200, ramLow: 3200, ramType: 'LPDDR4' }],
  [/(Pi|Module) (5|500)\b/, { name: 'VideoCore VII', chip: 'BCM2712', cores: null, groups: null, speaks: 'OpenGL ES 3.1 and Vulkan', v3d: 960, core: 910, ram: 4267, ramLow: 4267, ramType: 'LPDDR4X' }],
  [/Pi 3 Model . Plus|Module 3 Plus/, { ...four, chip: 'BCM2837B0', v3d: 400, core: 400, ram: 500 }],
  [/(Pi|Module) 3\b/, { ...four, chip: 'BCM2837', v3d: 400, core: 400, ram: 450 }],
  [/Pi 2 Model B Rev 1\.2/, { ...four, chip: 'BCM2837', v3d: 250, core: 250, ram: 450 }],
  [/Pi 2\b/, { ...four, chip: 'BCM2836', v3d: 250, core: 250, ram: 450 }],
  [/Pi (Model|Compute Module Rev)/, { ...four, chip: 'BCM2835', v3d: 250, core: 250, ram: 400 }],
]
export const gpuOf = (model: string | null) => (model && /^Raspberry/.test(model) ? (MODELS.find(([name]) => name.test(model))?.[1] ?? null) : null)

export interface Gpu {
  /** In MHz, by part: "core", "v3d", "h264" and "isp". */
  clocks: Record<string, number>
  volts: number | null
  /** Percent. Null when the GPU does not count: only a Pi 4 and later do. */
  busy: number | null
  jobs: { name: string; busy: number }[]
  /** Bytes of RAM that pictures take up. Only root may see it. */
  used: number | null
  screens: { name: string; on: boolean; size: string | null }[]
}

/** What does not change while the device runs. */
export interface Chip {
  /** The range of the CPU in MHz, and the program in the kernel that chooses the speed. */
  cpu: { min: number; max: number; governor: string } | null
  ram: { speed: number | null; volts: number | null }
  /** Bytes of RAM that only the GPU may use. */
  reserved: number | null
  codecs: { name: string; on: boolean }[]
  drivers: string[]
  firmware: string | null
  cores: number | null
  groups: number | null
}

/** By queue, when it was read and how long it worked, both in nanoseconds. */
export type Queues = Map<string, [number, number]>
export const readQueues = (lines: string[]): Queues =>
  new Map(lines.map((l) => l.trim().split(/\s+/)).filter((f) => f.length === 4 && /^\d+$/.test(f[1]!)).map((f) => [f[0]!, [Number(f[1]), Number(f[3])]]))

const JOBS: Record<string, string> = { bin: say('graphics.shapes'), render: say('graphics.drawing'), tfu: say('graphics.textures'), csd: say('graphics.computing') }
export function busyWith(now: Queues, then: Queues | undefined): Pick<Gpu, 'busy' | 'jobs'> {
  if (!now.size) return { busy: null, jobs: [] }
  const jobs = Object.entries(JOBS).flatMap(([queue, name]) => {
    const [a, b] = [now.get(queue), then?.get(queue)]
    return a ? [{ name, busy: b && a[0] > b[0] ? Math.max(0, Math.min(100, ((a[1] - b[1]) / (a[0] - b[0])) * 100)) : 0 }] : []
  })
  // They work side by side, so the busiest one tells how busy the whole is.
  return { busy: Math.max(0, ...jobs.map((j) => j.busy)), jobs }
}

const volts = (text: string | undefined) => Number(/volt=([\d.]+)V/.exec(text ?? '')?.[1]) || null
const after = (lines: string[], name: string) => lines.filter((l) => l.startsWith(`${name} `)).map((l) => l.slice(name.length + 1).trim())

export function readGpu(lines: string[]): Pick<Gpu, 'clocks' | 'volts'> {
  const clocks = lines.flatMap((l) => { const m = /^(\w+) frequency\(\d+\)=(\d+)/.exec(l); return m ? [[m[1]!, Number(m[2]) / 1e6] as const] : [] })
  return { clocks: Object.fromEntries(clocks), volts: volts(after(lines, 'volts')[0]) }
}

/** The two drivers count in their own words: "V3D: 512kb BOs (3)" and "allocated bo size (kb): 512". */
export function readUsed(lines: string[]): number | null {
  const sizes = lines.filter((l) => !/total purged/.test(l)).flatMap((l) => /(\d+)kb BOs/.exec(l)?.[1] ?? /size \(kb\):\s*(\d+)/.exec(l)?.[1] ?? [])
  return sizes.length ? sizes.reduce((sum, n) => sum + Number(n), 0) * 1024 : null
}

export const readScreens = (lines: string[]): Gpu['screens'] =>
  lines.map((l) => l.split(' ')).filter((f) => f[1] === 'connected' || f[1] === 'disconnected').map(([name, state, size]) => ({ name: name!.replace(/^card\d+-/, '').replace(/-A-/, ' ').replace(/-/g, ' '), on: state === 'connected', size: size || null }))

const CODECS: Record<string, string> = { H264: 'H.264', MPG4: 'MPEG-4', MPG2: 'MPEG-2', WVC1: 'VC-1', MJPG: 'Motion JPEG' }
export function readChip(lines: string[]): Chip {
  const [min, max, governor] = after(lines, 'cpu')[0]?.split(' ') ?? []
  const count = (name: string) => Number(new RegExp(`${name}:\\s*(\\d+)`).exec(lines.join('\n'))?.[1]) || null
  // The firmware does not name every setting. If it does not, the settings file may.
  const speeds = after(lines, 'ram').map((l) => Number(/^\s*sdram_freq=(\d+)/.exec(l)?.[1]) || 0)
  return {
    cpu: Number(max) ? { min: Number(min) / 1000, max: Number(max) / 1000, governor: governor ?? '' } : null,
    ram: { speed: speeds.find((n) => n > 0) ?? null, volts: volts(after(lines, 'ramvolts')[0]) },
    reserved: Number(/^gpu=(\d+)M/.exec(after(lines, 'reserved')[0] ?? '')?.[1]) * 1024 ** 2 || null,
    codecs: after(lines, 'codec').flatMap((l) => { const m = /^(\w+)=(enabled|disabled)/.exec(l); return m ? [{ name: CODECS[m[1]!] ?? m[1]!, on: m[2] === 'enabled' }] : [] }),
    drivers: [...new Set(after(lines, 'driver').map((l) => l.replace(/^DRIVER=/, '')))],
    firmware: after(lines, 'firmware')[0]?.replace(/\s+\d\d:\d\d:\d\d.*$/, '').replace(/\s+/g, ' ') || null,
    cores: count('QPUs'), groups: count(say('graphics.slices')),
  }
}
