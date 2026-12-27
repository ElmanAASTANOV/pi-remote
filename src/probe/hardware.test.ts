import { expect, test } from 'vitest'
import { HEADER, isFree, meaningOf, pinCount, readHardware, readPins } from './hardware'

const NEW = `@used
	line   4:	"GPIO4"         	input consumer="onewire@0"
@pins
 2: a0    pu | hi // GPIO2 = SDA1
 4: ip    pn | hi // GPIO4 = input
14: a5    pn | hi // GPIO14 = TXD1
17: op dh pn | hi // GPIO17 = output
22: ip    pd | lo // GPIO22 = input
23: no    pd | -- // GPIO23 = none
@end
`
const OLD = `@used
	line   8:      "GPIO8" "spi0 CS0" output active-low [used]
@pins
GPIO 2: level=1 fsel=4 alt=0 func=SDA1 pull=UP
GPIO 8: level=1 fsel=1 func=OUTPUT pull=UP
GPIO 22: level=0 func=INPUT pull=DOWN
@end
`

test('reads the pins of a new and an old system', () => {
  const pins = readPins(`rest of an old round\n@end\n${NEW}@used\n@pins\n 2: ip`)!
  expect(pins.get(2)).toEqual({ gpio: 2, way: 'busy', high: true, pull: 'up', job: 'SDA1', by: 'chip' })
  expect(pins.get(17)).toEqual({ gpio: 17, way: 'out', high: true, pull: 'none', job: null, by: null })
  expect(pins.get(23)).toMatchObject({ way: 'off', high: null })
  expect(pins.get(4)).toMatchObject({ way: 'in', job: 'onewire@0', by: 'program' })
  expect([...pins.values()].filter(isFree).map((p) => p.gpio)).toEqual([17, 22, 23])
  const old = readPins(OLD)!
  expect(old.get(2)).toMatchObject({ way: 'busy', job: 'SDA1', pull: 'up' })
  expect(old.get(8)).toMatchObject({ way: 'out', job: 'spi0 CS0' })
  expect(old.get(22)).toEqual({ gpio: 22, way: 'in', high: false, pull: 'down', job: null, by: null })
  expect(readPins('@used\n@pins\n')).toBeNull()
})

test('says what each pin is for', () => {
  const pins = readPins(NEW)!
  expect(HEADER).toHaveLength(40)
  expect(HEADER.filter((p) => typeof p === 'number').toSorted((a, b) => a - b)).toEqual(Array.from({ length: 28 }, (_, i) => i))
  expect(HEADER.filter((p) => p === 'GND')).toHaveLength(8)
  expect(meaningOf(2, pins.get(2))).toMatchObject({ sign: 'SDA', tone: 'i2c', text: 'In use: I²C data.' })
  expect(meaningOf(4, pins.get(4))).toMatchObject({ sign: '4', tone: 'onewire' })
  expect(meaningOf(22, pins.get(22))).toMatchObject({ sign: '22', tone: 'free', text: 'Free for anything.' })
  expect(['Raspberry Pi Model B Rev 2', 'Raspberry Pi Model B Plus Rev 1.2', 'Raspberry Pi Zero W Rev 1.1', 'Raspberry Pi 3 Model B Rev 1.2'].map(pinCount)).toEqual([26, 40, 40, 40])
})

test('reads the interfaces', () => {
  const h = readHardware('@state\ntool=yes\npins=yes\n@ways\ni2c on on\nconsole on off\n@found\nonewire 28-3c01d607\n')
  expect(h).toEqual({ canSet: true, hasPins: true, ways: { i2c: { set: true, live: true }, console: { set: true, live: false } }, oneWire: ['28-3c01d607'] })
  expect(readHardware('@state\n@ways\n@found\n')).toEqual({ canSet: false, hasPins: false, ways: {}, oneWire: [] })
})
