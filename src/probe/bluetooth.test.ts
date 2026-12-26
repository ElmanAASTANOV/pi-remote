import { expect, test } from 'vitest'
import { asBusctl } from '../demoBluetooth'
import { bars, isNamed, nearness, readBluetooth, readBusctl } from './bluetooth'

const uuid = (short: string) => `0000${short}-0000-1000-8000-00805f9b34fb`
const adapter = (o: object = {}) => ({ '/org/bluez/hci0': { 'org.bluez.Adapter1': ({ Address: 'B8:27:EB:00:00:01', Name: 'pi-zero', Alias: 'Kitchen', Powered: true, Discovering: false, Version: 9, UUIDs: [uuid('110a')], ...o }) } })
const device = (address: string, o: object = {}, battery?: number, card = 'hci0') => ({
  [`/org/bluez/${card}/dev_${address.replace(/:/g, '_')}`]: {
    'org.bluez.Device1': ({ Address: address, AddressType: 'public', Alias: address.replace(/:/g, '-'), Paired: false, Trusted: false, Connected: false, ...o }),
    ...(battery !== undefined && { 'org.bluez.Battery1': ({ Percentage: battery }) }),
  },
})
const answer = (...objects: object[]) => `programs:yes\nradio:yes\nhard:0\nservice:active\nconfig:\nobjects:${asBusctl(Object.assign({}, ...objects))}\n`

test('reads the radio and a device', () => {
  const b = readBluetooth(answer(adapter(), device('AA:BB:CC:00:00:01', { Name: 'WH-1000XM4', Alias: 'Headphones', Icon: 'audio-headset', Class: 1, Paired: true, Trusted: true, Connected: true, UUIDs: [uuid('110b'), uuid('110c'), uuid('110e'), 'f000ffff-1111-2222-3333-444455556666'] }, 80)))
  expect(b).toMatchObject({ lack: null, hardBlocked: false, sound: true })
  expect(b.adapter).toEqual({ card: 'hci0', address: 'B8:27:EB:00:00:01', name: 'Kitchen', ownName: 'pi-zero', on: true, visible: false, searching: false, version: '5.0' })
  expect(b.devices).toEqual([{ address: 'AA:BB:CC:00:00:01', name: 'Headphones', ownName: 'WH-1000XM4', kind: 'headphones', paired: true, trusted: true, connected: true, battery: 80, signal: null, offers: ['Plays sound', 'Remote control'], lowEnergy: false }])
})

test('paired ones come first, the connected before the others, then the strongest', () => {
  const b = readBluetooth(answer(adapter(),
    device('AA:00:00:00:00:01', { RSSI: -90 }), device('AA:00:00:00:00:02', { RSSI: -40 }), device('AA:00:00:00:00:03'),
    device('AA:00:00:00:00:04', { Alias: 'Zebra', Paired: true }), device('AA:00:00:00:00:05', { Alias: 'Apple', Paired: true }), device('AA:00:00:00:00:06', { Alias: 'Mouse', Paired: true, Connected: true })))
  expect(b.devices.map((d) => d.address.at(-1))).toEqual(['6', '5', '4', '2', '1', '3'])
})

test('a device without a name shows its address, whatever stands in for the name', () => {
  const [d] = readBluetooth(answer(adapter(), device('AA:BB:CC:DD:EE:FF', { Name: 'AA-BB-CC-DD-EE-FF' }))).devices
  expect(d!.ownName).toBeNull()
  expect(readBluetooth(answer(adapter(), device('AA:BB:CC:DD:EE:FF'))).devices.map((x) => [x.name, isNamed(x)])).toEqual([['AA:BB:CC:DD:EE:FF', false]])
})

test('knows the kind without an icon', () => {
  const kind = (o: object) => readBluetooth(answer(adapter(), device('AA:BB:CC:DD:EE:FF', o))).devices[0]!.kind
  expect(kind({ Appearance: 193 })).toBe('watch')
  expect(kind({ UUIDs: [uuid('110b')] })).toBe('speaker')
  expect(kind({})).toBe('other')
})

test('leaves out what a second radio hears', () => {
  expect(readBluetooth(answer(adapter(), device('AA:BB:CC:DD:EE:FF', {}, undefined, 'hci1'))).devices).toEqual([])
})

test('says why there is no Bluetooth', () => {
  const lack = (text: string) => readBluetooth(text).lack
  expect(lack('programs:no\nradio:yes')).toBe('program')
  expect(lack('programs:yes\nradio:no\nconfig:disabled')).toBe('disabled')
  expect(lack('programs:yes\nradio:no\nservice:active')).toBe('radio')
  expect(lack('programs:yes\nradio:yes\nservice:inactive')).toBe('stopped')
  expect(readBluetooth('programs:yes\nradio:yes\nhard:1\nservice:active\nobjects:a{oa{sa{sv}}} 2 "/org')).toMatchObject({ adapter: null, devices: [], hardBlocked: true, lack: 'silent' })
  expect(lack('programs:yes\nradio:yes\nservice:active')).toBe('silent')
})

test('reads every kind of value that busctl prints', () => {
  const out = String.raw`a{oa{sa{sv}}} 1 "/a/b" 2 "i.x" 11 "Name" s "Zo\303\253\'s \"big\" \\ \360\237\216\247\n\tx\a" "RSSI" n -51 "P" y 80 "D" d 1.5 "On" b true "U" as 0 "V" as 2 "a b" "c" "At" o "/a/b" "M" a{qv} 1 76 ay 2 1 200 "S" (ia{sv}s) 1 1 "k" b false "z" "Z" s "end" "i.empty" 0`
  expect(readBusctl(out)).toEqual({ '/a/b': { 'i.empty': {}, 'i.x': {
    Name: 'Zoë\'s "big" \\ 🎧\n\tx\x07', RSSI: -51, P: 80, D: 1.5, On: true, U: [], V: ['a b', 'c'], At: '/a/b', M: { 76: [1, 200] }, S: [1, { k: false }, 'z'], Z: 'end' } } })
  expect(() => readBusctl('as 3 "a" "b"')).toThrow()
})

test('data of the maker does not hide the rest', () => {
  const b = readBluetooth(answer(adapter(), device('AA:BB:CC:DD:EE:FF', { ManufacturerData: { 76: [16, 5] }, RSSI: -60 })))
  expect(b).toMatchObject({ lack: null, adapter: { on: true }, devices: [{ signal: -60 }] })
})

test('puts the signal in words', () => {
  expect([-40, -60, -80, -95].map((s) => [bars(s), nearness(s)])).toEqual([[4, 'very near'], [3, 'near'], [2, 'some way off'], [1, 'far away']])
})
