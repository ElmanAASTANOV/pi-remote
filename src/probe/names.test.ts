import { expect, test } from 'vitest'
import { adaptersOf, isAddress, isInner, kindOfDevice, nameTrouble, readDomain, readNames, readNear, recordOf, wholeName } from './names'

test('reads the names the device gives out', () => {
  const facts = readNames('@own Pi-Zero\n@avahi on\n@called pi-zero-2.local\n@way 192.168.1.20 192.168.1.1\n@web no\n@more yes\n@name 192.168.1.8 Attic.local\n@name fe80::1 old.local other.local\n@up 192.168.1.8\n')
  expect(facts).toEqual({
    own: 'pi-zero', called: 'pi-zero-2.local', avahi: 'on', address: '192.168.1.20', router: '192.168.1.1', web: false, more: true,
    hand: [{ name: 'attic.local', address: '192.168.1.8', up: true }, { name: 'old.local', address: 'fe80::1', up: null }, { name: 'other.local', address: 'fe80::1', up: null }],
  })
  expect(readNames('')).toMatchObject({ avahi: 'missing', called: null, address: null, web: null, more: null, hand: [] })
})

test('lists devices with a name first, then by address', () => {
  expect(readNear('@near 192.168.1.30 aa:bb\n@near 192.168.1.9 cc:dd Printer.local\n@near 192.168.1.4 ee:ff\nnoise\n').map((n) => [n.address, n.name])).toEqual([['192.168.1.9', 'printer.local'], ['192.168.1.4', null], ['192.168.1.30', null]])
})

test('offers the ways the device is connected, not those of containers', () => {
  const card = (name: string, kind: string, ipv4: string[], up = true) => ({ name, kind, ipv4, up }) as Parameters<typeof adaptersOf>[0][number]
  expect(adaptersOf([card('lo', 'other', ['127.0.0.1']), card('wlan0', 'wifi', ['192.168.1.20']), card('eth0', 'cable', ['192.168.1.21'], false), card('docker0', 'other', ['172.17.0.1']), card('tailscale0', 'other', ['100.64.0.3'])]).map((a) => `${a.title} ${a.address}`)).toEqual(['Wi-Fi 192.168.1.20', 'Tailscale 100.64.0.3'])
})

test('knows a good name for a device', () => {
  expect(wholeName(' Printer ')).toBe('printer.local')
  expect(wholeName('printer.local')).toBe('printer.local')
  expect(wholeName(' ')).toBe('')
  expect(nameTrouble('printer-2.local')).toBeNull()
  for (const bad of ['', 'a.b.local', 'my printer.local', '-a.local', 'a-.local', 'ä.local', `${'a'.repeat(64)}.local`]) expect(nameTrouble(bad), bad).toBeTruthy()
})

test('tells addresses apart', () => {
  expect(['192.168.1.8', '10.0.0.255', '1.1.1.1'].every(isAddress)).toBe(true)
  expect(['192.168.1', '256.1.1.1', '1.1.1.1.1', 'a.b.c.d', ' 1.1.1.1', '1.1.1.1; reboot'].some(isAddress)).toBe(false)
  expect(['100.64.0.1', '100.127.9.9', '172.16.0.1', '10.1.1.1', '192.168.0.1'].every(isInner)).toBe(true)
  expect(['100.128.0.1', '172.32.0.1', '84.12.7.9'].some(isInner)).toBe(false)
})

test('guesses what a device is', () => {
  expect(['annas-iphone.local', 'hp3c4a92.local', 'macbook-pro.local', 'raspberrypi.local', 'thing.local', null].map(kindOfDevice)).toEqual(['phone', 'printer', 'mac', 'board', 'network', null].map((k) => k ?? 'network'))
})

test('reads where a domain leads', () => {
  expect(readDomain('@leads 84.12.7.9\n@leads 84.12.7.9\n@home 84.12.7.9\n@back yes\n')).toEqual({ leads: ['84.12.7.9'], home: '84.12.7.9', back: true })
  expect(readDomain('@home \n@back no\n')).toEqual({ leads: [], home: null, back: false })
})

test('says what to type for a domain', () => {
  expect(recordOf('photos.example.com')).toEqual({ name: 'photos', domain: 'example.com' })
  expect(recordOf('example.com')).toEqual({ name: '@', domain: 'example.com' })
  expect(recordOf('a.photos.example.co.uk')).toEqual({ name: 'a.photos', domain: 'example.co.uk' })
  expect(recordOf('*.example.com')).toEqual({ name: '*', domain: 'example.com' })
})
