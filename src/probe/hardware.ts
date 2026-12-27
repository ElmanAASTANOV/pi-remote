/** The header of a Pi, and what hw-facts.sh and pins.sh in src-tauri/src/tools print about it. */
import { partsOf } from './blocks'

export type WayName = 'i2c' | 'spi' | 'serial' | 'console' | 'onewire' | 'camera'
export interface HwWay {
  /** What the settings say. It counts from the next start. */
  set: boolean
  /** What works right now. */
  live: boolean
}
export interface Hardware {
  /** raspi-config is there, so the app can change it. */
  canSet: boolean
  hasPins: boolean
  ways: Partial<Record<WayName, HwWay>>
  /** Numbers of the 1-Wire things that answer. */
  oneWire: string[]
}

export function readHardware(text: string): Hardware {
  const parts = partsOf(text)
  const ways: Hardware['ways'] = {}
  for (const line of (parts.ways ?? '').split('\n')) {
    const [name, set, live] = line.split(' ')
    if (name && set) ways[name as WayName] = { set: set === 'on', live: live === 'on' }
  }
  return {
    canSet: (parts.state ?? '').includes('tool=yes'), hasPins: (parts.state ?? '').includes('pins=yes'), ways,
    oneWire: [...(parts.found ?? '').matchAll(/^onewire (\S+)/gm)].map((m) => m[1]!),
  }
}

/** Pins 1 to 40 of the header, in order: a GPIO number or what else is there. */
export const HEADER: (number | '3V3' | '5V' | 'GND')[] = [
  '3V3', '5V', 2, '5V', 3, 'GND', 4, 14, 'GND', 15, 17, 18, 27, 'GND', 22, 23, '3V3', 24, 10, 'GND',
  9, 25, 11, 8, 'GND', 7, 0, 1, 5, 'GND', 6, 12, 13, 'GND', 19, 16, 26, 20, 'GND', 21,
]
/** The first Pis have only 26 of them. */
export const pinCount = (model: string | null) => (/raspberry pi (model )?[ab]\b(?!\s*(plus|\+))/i.test(model ?? '') ? 26 : 40)

/** The pins that belong to each interface. */
export const WAY_PINS: Record<WayName, number[]> = { i2c: [2, 3], spi: [7, 8, 9, 10, 11], serial: [14, 15], console: [14, 15], onewire: [4], camera: [] }
const JOBS: Record<number, [short: string, name: string]> = {
  0: ['ID', 'HAT memory, data'], 1: ['ID', 'HAT memory, clock'], 2: ['SDA', 'I²C data'], 3: ['SCL', 'I²C clock'], 4: ['1W', '1-Wire'],
  7: ['CE1', 'SPI select 1'], 8: ['CE0', 'SPI select 0'], 9: ['MISO', 'SPI in'], 10: ['MOSI', 'SPI out'], 11: ['SCLK', 'SPI clock'], 14: ['TX', 'Serial out'], 15: ['RX', 'Serial in'],
}

export interface PinState {
  gpio: number
  way: 'in' | 'out' | 'busy' | 'off'
  high: boolean | null
  pull: 'up' | 'down' | 'none' | null
  /** Its job, if it has one: `SDA1`, or the program that holds it. */
  job: string | null
  by: 'chip' | 'program' | null
}

const PULLS: Record<string, PinState['pull']> = { pu: 'up', pd: 'down', pn: 'none', UP: 'up', DOWN: 'down', NONE: 'none' }

function readPin(line: string): PinState | null {
  // pinctrl: "17: op dh pn | hi // GPIO17 = output"
  const [, n, f, pull, level, name] = /^\s*(\d+):\s+(\S+)\s+(?:d[hl]\s+)?(\S\S)\s+\|\s+(\S\S)\s+\/\/\s*(?:.*= )?(.*)$/.exec(line) ?? []
  if (n) {
    const way = f === 'ip' ? 'in' : f === 'op' ? 'out' : f === 'no' ? 'off' : 'busy'
    return { gpio: Number(n), way, high: level === 'hi' ? true : level === 'lo' ? false : null, pull: PULLS[pull!] ?? null, job: way === 'busy' ? name! : null, by: way === 'busy' ? 'chip' : null }
  }
  // raspi-gpio: "GPIO 2: level=1 fsel=4 alt=0 func=SDA1 pull=UP"
  const old = /^\s*GPIO (\d+): level=(\d).*?func=(\S+)(?:.*pull=(\S+))?/.exec(line)
  if (!old) return null
  const way = old[3] === 'INPUT' ? 'in' : old[3] === 'OUTPUT' ? 'out' : 'busy'
  return { gpio: Number(old[1]), way, high: old[2] === '1', pull: PULLS[old[4] ?? ''] ?? null, job: way === 'busy' ? old[3]! : null, by: way === 'busy' ? 'chip' : null }
}

/** Reads the last whole round out of what came in. */
export function readPins(text: string): Map<number, PinState> | null {
  const end = text.lastIndexOf('@end')
  const start = text.lastIndexOf('@used', end)
  if (end < 0 || start < 0) return null
  const parts = partsOf(text.slice(start, end))
  const pins = new Map<number, PinState>()
  for (const line of (parts.pins ?? '').split('\n')) {
    const pin = readPin(line)
    if (pin) pins.set(pin.gpio, pin)
  }
  for (const line of (parts.used ?? '').split('\n')) {
    // gpioinfo writes `consumer="x"` since version 2, and `"GPIO4" "x" … [used]` before that.
    const gpio = /GPIO(\d+)/.exec(line)?.[1]
    const by = /consumer="?([^"]+?)"?(?:\s|$)/.exec(line)?.[1] ?? /GPIO\d+"\s+"([^"]+)"/.exec(line)?.[1] ?? 'a program'
    const pin = pins.get(Number(gpio))
    if (pin && pin.way !== 'busy') Object.assign(pin, { job: by, by: 'program' })
  }
  return pins
}

export const isFree = (p: PinState) => p.job === null && p.gpio > 1

/** The short sign for a pin on the picture, and in words what it is for. */
export function meaningOf(at: number | '3V3' | '5V' | 'GND', p: PinState | undefined): { sign: string; tone: string; name: string; text: string } {
  if (at === 'GND') return { sign: '⏚', tone: 'ground', name: 'Ground', text: 'The way back for the current. Every part you connect needs one.' }
  if (at === '3V3') return { sign: '3V3', tone: 'low-volt', name: '3.3 volts', text: 'Power for small parts, such as sensors.' }
  if (at === '5V') return { sign: '5V', tone: 'volt', name: '5 volts', text: 'Straight from the power supply. Never connect it to another pin: 5 volts break the Pi.' }
  const usual = JOBS[at]
  if (p?.job && p.by === 'chip') return { sign: usual?.[0] ?? 'ALT', tone: at < 2 ? 'id' : at < 4 ? 'i2c' : at === 14 || at === 15 ? 'serial' : at >= 7 && at <= 11 ? 'spi' : 'other', name: `GPIO ${at}`, text: `In use: ${usual?.[1] ?? p.job}.` }
  if (p?.job) return { sign: String(at), tone: at === 4 && /onewire|w1/.test(p.job) ? 'onewire' : at >= 7 && at <= 11 && /spi/i.test(p.job) ? 'spi' : 'other', name: `GPIO ${at}`, text: `In use by ${p.job}.` }
  if (at < 2) return { sign: 'ID', tone: 'id', name: `GPIO ${at}`, text: 'Kept for boards on top of the Pi, which tell here what they are.' }
  return { sign: String(at), tone: 'free', name: `GPIO ${at}`, text: usual ? `Free. ${usual[1]} would use it.` : 'Free for anything.' }
}
