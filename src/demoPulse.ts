/** Made-up readings for the wallpaper Volcano, in the words of src-tauri/src/tools/pulse.sh. */

/** Percent, degrees and MB a second. */
interface Mood { cpu: number; heat: number; memory: number; swap: number; read: number; write: number; down: number; up: number }
const REST: Mood = { cpu: 4, heat: 44, memory: 28, swap: 0, read: 0, write: 0, down: 0.004, up: 0.004 }
const MOODS: Record<string, Partial<Mood>> = {
  rest: {},
  download: { cpu: 28, heat: 52, memory: 40, write: 11, down: 10 },
  backup: { cpu: 42, heat: 57, memory: 46, read: 30, up: 9 },
  cpu: { cpu: 99, heat: 78, memory: 50 },
  memory: { cpu: 45, heat: 60, memory: 97, swap: 75, read: 8, write: 14 },
  all: { cpu: 100, heat: 85, memory: 97, swap: 60, read: 40, write: 40, down: 12, up: 6 },
}

/** Gives back what makes the next reading, `seconds` after the last one. */
export function demoPulse(name: string): (seconds: number) => string {
  const m = { ...REST, ...MOODS[name] }
  let up = 5000
  const sum = { busy: 0, idle: 0, read: 0, write: 0, down: 0, up: 0 }
  return (seconds) => {
    up += seconds
    sum.busy += m.cpu * seconds; sum.idle += (100 - m.cpu) * seconds
    for (const k of ['read', 'write', 'down', 'up'] as const) sum[k] += m[k] * 1e6 * seconds
    const kb = (percent: number) => Math.round(4000 * percent)
    return [
      '@time', `${up}.00 1`, '@temp', `${m.heat * 1000} cpu-thermal`, '@cpu', `cpu ${Math.round(sum.busy)} 0 0 ${Math.round(sum.idle)} 0 0 0 0 0 0`,
      '@mem', `MemTotal: ${kb(100)} kB`, `MemFree: ${kb((100 - m.memory) / 2)} kB`, `MemAvailable: ${kb(100 - m.memory)} kB`, `SwapTotal: ${kb(100)} kB`, `SwapFree: ${kb(100 - m.swap)} kB`,
      '@net', `wlan0: ${Math.round(sum.down)} 0 0 0 0 0 0 0 ${Math.round(sum.up)} 0 0 0 0 0 0 0`, '@disk', `0 0 mmcblk0 0 0 ${Math.round(sum.read / 512)} 0 0 0 ${Math.round(sum.write / 512)} 0 0 0 0`, '@end', '',
    ].join('\n')
  }
}
