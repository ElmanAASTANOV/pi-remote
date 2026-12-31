import { say } from '../language'
/** Reads what the FACTS script in src-tauri/src/bluetooth.rs prints: a few lines "name:value", and all that BlueZ knows, as busctl writes it. */

export type Kind = 'headphones' | 'speaker' | 'keyboard' | 'mouse' | 'gamepad' | 'phone' | 'computer' | 'tablet' | 'camera' | 'printer' | 'tv' | 'watch' | 'other'

export interface BtDevice {
  address: string
  /** The name somebody gave it here, or its own. */
  name: string
  /** What it calls itself. Null if it did not say. */
  ownName: string | null
  kind: Kind
  /** The device keeps a key for it, so it can connect again without a question. */
  paired: boolean
  /** It may connect by itself. */
  trusted: boolean
  connected: boolean
  /** How full its battery is, in percent. Most tell only while connected. */
  battery: number | null
  /** How strongly it was heard, in dBm: -40 is right beside it, -95 almost gone. Only while searching. */
  signal: number | null
  /** What it can do, in words. */
  offers: string[]
  lowEnergy: boolean
}

export interface Adapter {
  /** Such as "hci0". */
  card: string
  address: string
  /** The name others see. */
  name: string
  /** The name of the device, which others see if nobody chose another. */
  ownName: string
  on: boolean
  /** New devices can see it. */
  visible: boolean
  searching: boolean
  /** Such as "5.0". Older systems don't say. */
  version: string | null
}

/** Why there is no Bluetooth to show. */
export type Lack = 'program' | 'disabled' | 'stopped' | 'radio' | 'silent'

export interface Bluetooth {
  adapter: Adapter | null
  lack: Lack | null
  /** A switch on the device itself keeps the radio off. */
  hardBlocked: boolean
  /** A program on the device plays sound over Bluetooth. */
  sound: boolean
  /** Those paired with the device first, then what it hears around it, the strongest first. */
  devices: BtDevice[]
}

type Props = Record<string, unknown>
type Objects = Record<string, Record<string, Props>>

const ESCAPES: Record<string, number> = { n: 10, t: 9, r: 13, a: 7, b: 8, f: 12, v: 11, s: 32 }
/** Everything but plain letters comes as bytes: "Zo\303\253" is "Zoë". */
function unquote(token: string): string {
  const bytes = [...token.slice(1, -1).matchAll(/\\([0-7]{3})|\\x([0-9a-f]{2})|\\(.)|([^\\]+)/gs)].flatMap(([, octal, hex, sign, plain]) =>
    octal ? [parseInt(octal, 8)] : hex ? [parseInt(hex, 16)] : sign ? [ESCAPES[sign] ?? sign.charCodeAt(0)] : [...new TextEncoder().encode(plain)])
  return new TextDecoder().decode(new Uint8Array(bytes))
}

/** Where the first whole type in a D-Bus signature ends: 1 for "sv", 5 for "a{sv}s". */
function firstType(types: string): number {
  if (types[0] === 'a') return 1 + firstType(types.slice(1))
  if (types[0] !== '(' && types[0] !== '{') return 1
  let depth = 0
  for (let i = 0; i < types.length; i++) if ('({'.includes(types[i]!)) depth++; else if (')}'.includes(types[i]!) && --depth === 0) return i + 1
  throw new Error('a type without an end')
}

/** Reads what busctl prints: the type, then the values, such as `a{sv} 1 "Name" s "Pixel"`. */
export function readBusctl(out: string): unknown {
  const tokens = out.match(/"(?:[^"\\]|\\.)*"|[^\s"]+/gs) ?? []
  let at = 0
  const next = () => { if (at >= tokens.length) throw new Error('cut off'); return tokens[at++]! }
  const list = <T>(one: () => T) => Array.from({ length: Number(next()) }, one)
  const value = (type: string): unknown => {
    if (type === 'v') return value(next())
    if (type.startsWith('a{')) return Object.fromEntries(list(() => [String(value(type[2]!)), value(type.slice(3, -1))]))
    if (type[0] === 'a') return list(() => value(type.slice(1)))
    if (type[0] === '(') {
      const values = []
      for (let rest = type.slice(1, -1); rest; rest = rest.slice(firstType(rest))) values.push(value(rest.slice(0, firstType(rest))))
      return values
    }
    return type === 'b' ? next() === 'true' : 'sog'.includes(type) ? unquote(next()) : Number(next())
  }
  return value(next())
}

const ICONS: Record<string, Kind> = {
  'audio-card': 'speaker', 'audio-headset': 'headphones', 'audio-headphones': 'headphones', 'multimedia-player': 'speaker',
  'input-keyboard': 'keyboard', 'input-mouse': 'mouse', 'input-gaming': 'gamepad', 'input-tablet': 'tablet',
  phone: 'phone', computer: 'computer', 'camera-photo': 'camera', 'camera-video': 'camera', printer: 'printer', 'video-display': 'tv',
}
/** The upper part of the "appearance" that low energy devices send. */
const LOOKS: Record<number, Kind> = { 1: 'phone', 2: 'computer', 3: 'watch', 5: 'tv' }

/** By the number of the service, https://www.bluetooth.com/specifications/assigned-numbers/. */
const SERVICES: Record<string, string> = {
  '1105': say('bluetooth.takesFiles'), '1106': say('bluetooth.fileAccess'), '1108': say('bluetooth.headset'), '110a': say('bluetooth.sendsSound'), '110b': say('bluetooth.playsSound'), '110c': say('bluetooth.remoteControl'), '110e': say('bluetooth.remoteControl'),
  '1112': say('bluetooth.headset'), '1115': say('bluetooth.network'), '1116': say('bluetooth.sharesInternet'), '111e': say('bluetooth.handsFree'), '111f': say('bluetooth.phoneCalls'), '1124': say('bluetooth.keyboardOrMouse'), '1132': say('bluetooth.messages'), '112f': say('bluetooth.contacts'), '1101': say('bluetooth.serialPort'),
  '180d': say('bluetooth.heartRate'), '180f': say('bluetooth.batteryLevel'), '1812': say('bluetooth.keyboardOrMouse'), '1809': say('bluetooth.thermometer'), '181a': say('bluetooth.climateSensor'), '1816': say('bluetooth.cyclingSpeed'), '1818': say('bluetooth.cyclingPower'), '184e': say('bluetooth.playsSound'), '1826': say('bluetooth.fitnessMachine'),
}
const VERSIONS: Record<number, string> = { 6: '4.0', 7: '4.1', 8: '4.2', 9: '5.0', 10: '5.1', 11: '5.2', 12: '5.3', 13: '5.4', 14: '6.0' }

const text = (p: Props, name: string) => (typeof p[name] === 'string' && p[name] !== '' ? p[name] : null)
const number = (p: Props, name: string) => (typeof p[name] === 'number' ? p[name] : null)
const yes = (p: Props, name: string) => p[name] === true
const services = (p: Props) => (Array.isArray(p.UUIDs) ? (p.UUIDs as string[]) : []).flatMap((u) => /^0000(....)-0000-1000-8000-00805f9b34fb$/i.exec(u)?.[1]?.toLowerCase() ?? [])
const looksLikeAddress = (name: string, address: string) => name.replace(/[-:]/g, '').toUpperCase() === address.replace(/:/g, '')

function readDevice(p: Props, battery: Props | undefined): BtDevice | null {
  const address = text(p, 'Address')
  if (!address) return null
  const own = text(p, say('bluetooth.name'))
  const alias = text(p, 'Alias')
  const has = services(p)
  const kind = ICONS[text(p, 'Icon') ?? ''] ?? LOOKS[(number(p, 'Appearance') ?? 0) >> 6] ?? (has.includes('110b') ? 'speaker' : 'other')
  return {
    address, kind,
    ownName: own && !looksLikeAddress(own, address) ? own : null,
    name: alias && !looksLikeAddress(alias, address) ? alias : (own ?? address),
    paired: yes(p, 'Paired') || yes(p, 'Bonded'),
    trusted: yes(p, 'Trusted'),
    connected: yes(p, say('bluetooth.connected')),
    battery: battery ? number(battery, 'Percentage') : null,
    signal: number(p, 'RSSI'),
    offers: [...new Set(has.flatMap((s) => SERVICES[s] ?? []))],
    lowEnergy: text(p, 'AddressType') === 'random' || (has.length > 0 && !number(p, 'Class') && has.every((s) => s.startsWith('18'))),
  }
}

export function readBluetooth(out: string): Bluetooth {
  const facts = new Map(out.split('\n').flatMap((line) => { const at = line.indexOf(':'); return at > 0 ? [[line.slice(0, at), line.slice(at + 1)] as const] : [] }))
  let objects: Objects = {}
  try {
    if (facts.has('objects')) objects = readBusctl(facts.get('objects')!) as Objects
  } catch { /* cut off on the way: the same as no answer */ }
  const [path, found] = Object.entries(objects).find(([, o]) => o['org.bluez.Adapter1']) ?? []
  const a = found?.['org.bluez.Adapter1']
  const devices = Object.entries(objects).flatMap(([at, o]) => (path && at.startsWith(`${path}/`) && o['org.bluez.Device1'] ? (readDevice(o['org.bluez.Device1'], o['org.bluez.Battery1']) ?? []) : []))
  const loud = (d: BtDevice) => d.signal ?? -200
  devices.sort((x, y) => Number(y.paired) - Number(x.paired) || (x.paired ? Number(y.connected) - Number(x.connected) || x.name.localeCompare(y.name) : loud(y) - loud(x)))
  return {
    adapter: a ? { card: path!.split('/').at(-1)!, address: text(a, 'Address') ?? '', name: text(a, 'Alias') ?? '', ownName: text(a, say('bluetooth.name')) ?? '', on: yes(a, 'Powered'), visible: yes(a, 'Discoverable'), searching: yes(a, 'Discovering'), version: VERSIONS[number(a, 'Version') ?? 0] ?? null } : null,
    lack: a ? null : facts.get('programs') !== 'yes' ? 'program' : facts.get('config') === 'disabled' ? 'disabled' : facts.get('radio') !== 'yes' ? 'radio' : facts.get('service') !== 'active' ? 'stopped' : 'silent',
    hardBlocked: facts.get('hard') === '1',
    // A program that plays sound adds this service to the device's own.
    sound: a ? services(a).includes('110a') : false,
    devices,
  }
}

export const KINDS: Record<Kind, string> = {
  headphones: say('bluetooth.headphones'), speaker: say('bluetooth.speaker'), keyboard: say('bluetooth.keyboard'), mouse: say('bluetooth.mouse'), gamepad: say('bluetooth.gameController'), phone: say('bluetooth.phone'), computer: say('bluetooth.computer'),
  tablet: say('bluetooth.drawingTablet'), camera: say('bluetooth.camera'), printer: say('bluetooth.printer'), tv: say('bluetooth.display'), watch: say('bluetooth.watch'), other: say('bluetooth.bluetoothDevice'),
}

export const isNamed = (d: BtDevice) => d.name !== d.address

/** 1 to 4, as many as the bars that show it. */
export const bars = (signal: number) => (signal >= -55 ? 4 : signal >= -68 ? 3 : signal >= -82 ? 2 : 1)
export const nearness = (signal: number) => [say('bluetooth.farAway'), say('bluetooth.someWayOff'), say('bluetooth.near'), say('bluetooth.veryNear')][bars(signal) - 1]!
