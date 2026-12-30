/** The live side of the first page: reads processor, memory, storage and heat as often as you like. See src/glance.rs. */
import { create } from 'zustand'
import { toSshError } from '../../src/backend'
import { useMonitor } from '../../src/monitor'
import { readPower, type Power } from '../../src/probe/monitor'
import { useApp } from '../../src/store'
import { watchGlance } from './phone'

export interface Glance {
  /** Part of the time that the processor worked since the reading before, 0 to 1. Null with the first one. */
  cpu: number | null
  memory: { total: number; available: number } | null
  heat: number | null
  disk: { used: number; free: number } | null
  /** Null if it is no Pi, or can't tell. */
  power: Power | null
  /** Counters since the device started: all time, and the time it had nothing to do. */
  raw: { all: number; idle: number }
}

/** Reads one line of the script. `before` is the last reading. */
export function readGlance(line: string, before: Glance | null): Glance | null {
  const [cpu = '', total, available, heat, disk = '', power = ''] = line.split('|')
  // Of the ten counters, the last two are part of the first two already.
  const times = cpu.trim().split(/\s+/).slice(1, 9).map(Number)
  if (!cpu.startsWith('cpu') || times.length < 4 || times.some(Number.isNaN)) return null
  const all = times.reduce((a, b) => a + b, 0)
  // While it waits for the memory card, the processor has nothing to do.
  const idle = times[3]! + (times[4] ?? 0)
  const passed = before ? all - before.raw.all : 0
  const [used, free] = disk.split(' ').map((n) => Number(n) * 1024)
  return {
    cpu: passed > 0 ? Math.min(1, Math.max(0, 1 - (idle - before!.raw.idle) / passed)) : (before?.cpu ?? null),
    memory: Number(total) && available ? { total: Number(total) * 1024, available: Number(available) * 1024 } : null,
    heat: heat ? Number(heat) / 1000 : null,
    disk: used && free !== undefined ? { used, free } : null,
    power: readPower(power),
    raw: { all, idle },
  }
}

/** `off` while the device restarts, until its first reading after that. */
export const useGlance = create<{ now: Glance | null; off: boolean }>(() => ({ now: null, off: false }))
const { setState: set } = useGlance

// What it said before a restart is no longer true.
useApp.subscribe(({ away }, before) => {
  if (!away || before.away) return
  stopGlance()
  set({ now: null, off: true })
  useMonitor.setState({ now: null })
})

const TRY_AGAIN = 4000
let stop: (() => void) | null = null
let retry: ReturnType<typeof setTimeout> | undefined
let device: string | null = null

/** With `once`, it ends as soon as it knows how busy the processor is, which takes two readings. */
export function startGlance(seconds: number, once: boolean) {
  stopGlance()
  const id = useApp.getState().device?.id
  if (!id) return
  if (device !== id) set({ now: null, off: false })
  device = id
  // The counters from before a break say nothing about now, so the first line only shows the rest.
  let last: Glance | null = null
  const mine = watchGlance(id, seconds, (line) => {
    if (stop !== mine.stop) return
    const now = readGlance(line, last)
    if (!now) return
    set((s) => ({ now: { ...now, cpu: now.cpu ?? s.now?.cpu ?? null }, off: s.off && now.cpu === null }))
    if (last && once) stopGlance()
    last = now
  })
  stop = mine.stop
  mine.ended.catch((e) => {
    if (stop !== mine.stop) return
    stopGlance()
    if (toSshError(e).kind !== 'stopped') retry = setTimeout(() => startGlance(seconds, once), TRY_AGAIN)
  })
}

export function stopGlance() {
  clearTimeout(retry)
  const end = stop
  stop = null
  end?.()
}
