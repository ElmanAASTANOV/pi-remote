/** Made-up Bluetooth for the demo. ?bluetooth=off starts with it off, =none, =disabled, =program or =stopped without it. */
import type { Backend, PairStep, SshError, Target } from './backend'

interface Fake { name: string | null; alias?: string; icon?: string; rssi?: number; paired?: boolean; trusted?: boolean; connected?: boolean; battery?: number; uuids: string[]; le?: boolean; how?: 'type' | 'same' | 'pin' | 'far' | 'allow'; silent?: boolean }

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** Writes values the way busctl does. */
const quoted = (s: string) => `"${[...new TextEncoder().encode(s)].map((b) => (b === 34 || b === 92 ? '\\' : '') + (b < 32 || b > 126 ? `\\${b.toString(8).padStart(3, '0')}` : String.fromCharCode(b))).join('')}"`
const typed = (v: unknown): string => (typeof v === 'string' ? `s ${quoted(v)}` : typeof v === 'boolean' ? `b ${v}` : typeof v === 'number' ? `n ${v}` : Array.isArray(v) ? ['as', v.length, ...v.map(quoted)].join(' ') : `a{qv} ${pairs(v as object, (bytes: number[]) => ['ay', bytes.length, ...bytes].join(' '), String)}`)
const pairs = <T>(o: object, value: (v: T) => string, key = quoted): string => [Object.keys(o).length, ...Object.entries(o).map(([k, v]) => `${key(k)} ${value(v as T)}`)].join(' ')
export const asBusctl = (objects: object) => `a{oa{sa{sv}}} ${pairs(objects, (o: object) => pairs(o, (props: object) => pairs(props, typed)))}`

export function demoBluetooth(allowed: () => boolean): Pick<Backend, 'bluetooth' | 'searchBluetooth' | 'changeBluetooth' | 'pairBluetooth' | 'showBluetooth' | 'tellWatch'> & { stop: (watch: number) => boolean } {
  const start = new URLSearchParams(location.search).get('bluetooth')
  let lack = start && start !== 'off' ? start : null
  let on = start !== 'off'
  let radioName = 'pi-zero'
  let visible = false
  const mine = new Map<string, Fake>([
    ['DC:2C:26:21:43:65', { name: 'MX Master 3', icon: 'input-mouse', paired: true, trusted: true, connected: true, battery: 62, uuids: ['1812', '180f'], le: true }],
    ['34:88:5D:77:12:0A', { name: 'Logitech K380', alias: 'Desk keyboard', icon: 'input-keyboard', paired: true, trusted: true, connected: true, battery: 17, uuids: ['1124'] }],
    ['00:1B:66:98:76:54', { name: 'WH-1000XM4', alias: 'Headphones', icon: 'audio-headset', paired: true, trusted: false, uuids: ['1108', '110b', '110e', '111e'], battery: 90 }],
  ])
  const around: [string, Fake][] = [
    ['AC:3E:B1:44:55:66', { name: 'Pixel 9', icon: 'phone', rssi: -51, uuids: ['110a', '111f', '1116'], how: 'same' }],
    ['34:88:5D:11:22:33', { name: 'Keychron K3', icon: 'input-keyboard', rssi: -62, uuids: ['1812', '180f'], le: true, how: 'type', battery: 85 }],
    ['5B:0C:9A:01:02:03', { name: null, rssi: -80, uuids: [], le: true }],
    ['78:44:05:AA:BB:CC', { name: 'JBL Flip 6', icon: 'audio-card', rssi: -66, uuids: ['110b', '110e'], silent: true }],
    ['E4:17:D8:0C:0D:0E', { name: '8BitDo Pro 2', icon: 'input-gaming', rssi: -73, uuids: ['1124'], how: 'allow' }],
    ['6F:21:7E:0A:0B:0C', { name: null, rssi: -90, uuids: [], le: true }],
    ['00:1D:DF:77:88:99', { name: 'Old car radio', icon: 'audio-card', rssi: -84, uuids: ['110b'], how: 'pin' }],
    ['D4:5E:EC:12:34:56', { name: 'Mijia Thermometer', rssi: -93, uuids: ['181a', '180f'], le: true, how: 'far' }],
  ]
  let heard = new Map<string, Fake>()
  const jobs = new Map<number, { stop: () => void; tell?: (text: string) => void }>()
  const stopped = { kind: 'stopped', message: 'You stopped it' } satisfies SshError
  const fail = (message: string): never => { throw { kind: 'other', message } satisfies SshError }
  const text = () => {
    if (lack) return `programs:${lack === 'program' ? 'no' : 'yes'}\nradio:${lack === 'stopped' ? 'yes' : 'no'}\nservice:${lack === 'stopped' ? 'inactive' : 'active'}\nconfig:${lack === 'disabled' ? 'disabled' : ''}\n`
    const devices = [...mine, ...heard].map(([address, d]) => [`/org/bluez/hci0/dev_${address.replace(/:/g, '_')}`, {
      'org.bluez.Device1': {
        Address: address, AddressType: d.le ? 'random' : 'public', ...(d.name && { Name: d.name }), Alias: d.alias ?? d.name ?? address.replace(/:/g, '-'), ...(d.icon && { Icon: d.icon }),
        Paired: !!d.paired, Trusted: !!d.trusted, Connected: !!d.connected && on, UUIDs: d.uuids.map((u) => `0000${u}-0000-1000-8000-00805f9b34fb`), ...(!d.paired && { RSSI: d.rssi! + Math.round(Math.random() * 6 - 3) }), ...(!d.le && { Class: 1 }), ...(d.le && { ManufacturerData: { 76: [16, 5] } }),
      },
      ...(d.connected && on && d.battery && { 'org.bluez.Battery1': { Percentage: d.battery } }),
    }])
    const adapter = { 'org.bluez.Adapter1': { Address: 'B8:27:EB:0D:0E:0F', Name: 'pi-zero', Alias: radioName, Powered: on, Discovering: false, Discoverable: visible, Version: 8, UUIDs: [] } }
    return `programs:yes\nradio:yes\nservice:active\nobjects:${asBusctl({ '/org/bluez/hci0': adapter, ...Object.fromEntries(devices) })}\n`
  }
  return {
    stop: (watch) => { const job = jobs.get(watch); job?.stop(); return !!job },
    tellWatch: async (watch, answer) => jobs.get(watch)?.tell?.(answer),
    bluetooth: async () => { await wait(350); return text() },
    async searchBluetooth(_on, watch, onText) {
      heard = new Map()
      let over = false
      jobs.set(watch, { stop: () => (over = true) })
      for (let round = 0; round < 12 && !over; round++) {
        await wait(round ? 900 : 1300)
        if (around[round] && !mine.has(around[round]![0])) heard.set(...around[round]!)
        if (!over) onText(text())
      }
      jobs.delete(watch)
      if (over) throw stopped
    },
    async changeBluetooth(target: Target, what, address, name) {
      if (target.as && !allowed()) throw { kind: 'needsPassword', message: 'The device asks for your password first' } satisfies SshError
      await wait(what === 'connect' ? 1800 : 600)
      const d = mine.get(address)
      if (what === 'on') on = true
      else if (what === 'start') { lack = null; on = true }
      else if (what === 'off') { on = false; heard = new Map() }
      else if (what === 'rename' && !address) radioName = name || 'pi-zero'
      else if (!d) fail('The device no longer knows it. Search again.')
      else if (what === 'connect') { if (d.silent) fail(NO_SOUND); d.connected = true }
      else if (what === 'disconnect') d.connected = false
      else if (what === 'trust' || what === 'distrust') d.trusted = what === 'trust'
      else if (what === 'forget') mine.delete(address)
      else d.alias = name || undefined
    },
    async showBluetooth(_on, watch, onStep) {
      const address = 'A4:50:46:0A:0B:0C'
      const phone: Fake = { name: 'Redmi Note 9', icon: 'phone', rssi: -48, uuids: ['110a', '111f', '1116'] }
      let answer: ((text: string | null) => void) | null = null
      let over = false
      jobs.set(watch, { stop: () => { over = true; answer?.(null) }, tell: (t) => answer?.(t) })
      try {
        await wait(700)
        visible = true
        onStep({ step: 'visible' })
        for (;;) {
          for (let i = 0; i < 40 && !over; i++) await wait(100)
          if (over) throw stopped
          if (mine.has(address)) continue
          heard.set(address, phone)
          onStep({ step: 'guest', address, name: phone.name })
          const said = await new Promise<string | null>((done) => { answer = done; onStep({ step: 'same', code: '482913' }) })
          answer = null
          heard.delete(address)
          if (said === 'yes') break
          if (!over) onStep({ step: 'visible' })
        }
        await wait(900)
        mine.set(address, { ...phone, paired: true, trusted: true })
        onStep({ step: 'done', connected: false, why: null })
      } finally {
        visible = false
        jobs.delete(watch)
      }
    },
    async pairBluetooth(_on, watch, address, onStep) {
      const d = around.find(([a]) => a === address)![1]
      let answer: ((text: string | null) => void) | null = null
      let over = false
      jobs.set(watch, { stop: () => { over = true; answer?.(null) }, tell: (t) => answer?.(t) })
      const asks = (step: PairStep) => new Promise<string | null>((done) => { answer = done; onStep(step) })
      const pause = async (ms: number) => { await wait(ms); if (over) throw stopped }
      try {
        onStep({ step: 'looking' })
        await pause(900)
        onStep({ step: 'pairing' })
        await pause(1200)
        if (d.how === 'far') { await pause(1500); fail('It does not answer. Bring it closer and put it in pairing mode again.') }
        if (d.how === 'type') for (let typed = 0; typed <= 6; typed++) { onStep({ step: 'type', code: '048213', typed }); await pause(typed ? 500 : 3500) }
        const said = d.how === 'same' ? await asks({ step: 'same', code: '007391' }) : d.how === 'allow' ? await asks({ step: 'allow' }) : d.how === 'pin' ? await asks({ step: 'pin', onlyDigits: false }) : 'yes'
        if (over || said === null || said === 'no') throw stopped
        if (d.how === 'pin' && said !== '1234') { await pause(700); fail('It did not take the code.') }
        await pause(700)
        heard.delete(address)
        mine.set(address, { ...d, paired: true, trusted: true })
        onStep({ step: 'connecting' })
        await pause(1300)
        if (!d.silent) mine.get(address)!.connected = true
        onStep({ step: 'done', connected: !d.silent, why: d.silent ? NO_SOUND : null })
      } finally {
        jobs.delete(watch)
      }
    },
  }
}
const NO_SOUND = 'No program on the device plays sound over Bluetooth. On Raspberry Pi OS Lite, install one: sudo apt install pipewire wireplumber libspa-0.2-bluetooth'
