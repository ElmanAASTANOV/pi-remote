import { sayToday } from '../tunnelWords'
import { readTraffic } from './traffic'
import { expect, test } from 'vitest'
import { fullName, isDomain, isLabel, labelFrom, mayBePublic, readLook, readTunnel, readVisit } from './tunnel'

const FACTS = `@program 2026.12.2
@domain example.com
@state active enabled
@lines 4
@addresses
music.example.com http 4533 on
nas.example.com https 8443 off
@left
old.example.com
@signed example.com
@other cloudflared.service active
blog.example.org
@other - active
@ports
4533 navidrome
22 sshd
8443 my app
5432 postgres
20241 cloudflared
`

test('reads the tunnel, its addresses and those of others', () => {
  const t = readTunnel(FACTS)
  expect(t).toMatchObject({ fits: true, program: '2026.12.2', state: 'on', domain: 'example.com', left: ['old.example.com'], signed: true, signedFor: 'example.com', signing: false, hidden: false })
  expect(t.names).toEqual([{ name: 'music.example.com', scheme: 'http', port: 4533, on: true }, { name: 'nas.example.com', scheme: 'https', port: 8443, on: false }])
  expect(t.others).toEqual([{ unit: 'cloudflared.service', on: true, names: ['blog.example.org'] }, { unit: null, on: true, names: [] }])
  expect(mayBePublic(t)).toEqual([{ port: 4533, program: 'navidrome' }, { port: 8443, program: 'my app' }])
})

test('knows that "active" does not mean connected', () => {
  const state = (from: string, to: string) => readTunnel(FACTS.replace(from, to)).state
  expect(state('@lines 4', '@lines 0')).toBe('lost')
  expect(state('@lines 4', '@lines ')).toBe('lost')
  expect(state('active enabled\n@lines 4', 'activating enabled\n@lines ')).toBe('starting')
  expect(state('active enabled\n@lines 4', 'activating enabled\n@lines 0\n@gone')).toBe('gone')
  expect(state('active enabled\n@lines 4', 'inactive disabled\n@lines ')).toBe('off')
  expect(readTunnel('@hidden\n@ports\n80 \n')).toMatchObject({ state: null, program: null, signed: false, hidden: true, ports: [{ port: 80, program: '' }] })
  expect(readTunnel('@board no\n').fits).toBe(false)
  expect(readTunnel('@signed \n@ports\n')).toMatchObject({ signed: true, signedFor: null })
})

test('makes names that Cloudflare takes', () => {
  expect(fullName(' Music ', 'https://www.Example.com/')).toBe('music.example.com')
  expect(fullName('', 'example.com')).toBe('example.com')
  expect(['music', '', 'a-1'].every(isLabel)).toBe(true)
  expect(['a.b', '-a', 'a_b', 'a b', 'müsik'].some(isLabel)).toBe(false)
  expect(['example.com', 'my.example.co.uk', 'https://example.com/'].every(isDomain)).toBe(true)
  expect(['example', '', 'exa mple.com', 'pi.local'].some(isDomain)).toBe(false)
  expect(['My Music!', 'Fotos für Əli', '---', 'Café'].map(labelFrom)).toEqual(['my-music', 'fotos-fur-eli', '', 'cafe'])
})

test('reads what answers on the device and from outside', () => {
  expect(readLook('scheme https\nlogin yes\ntitle My page\n')).toEqual({ scheme: 'https', login: true, title: 'My page' })
  expect(readLook('scheme http\nlogin no\ntitle \n')).toEqual({ scheme: 'http', login: false, title: '' })
  expect(['yes 200\n', 'yes 401', 'yes 503', 'no name', 'no lock', 'no tunnel', 'no app', 'no answer', ''].map(readVisit)).toEqual(['works', 'works', 'error', 'name', 'lock', 'tunnel', 'app', 'answer', 'answer'])
})

test('of two addresses with one port, only the first says how much came', () => {
  const traffic = readTraffic('now 1798891200\nd 20820 a.example.com 3 10 2000\n', 0)
  const names = ['a', 'b'].map((n) => ({ name: `${n}.example.com`, scheme: 'http' as const, port: 80, on: true }))
  expect(names.map((n) => sayToday(traffic, n, names))).toEqual(['3 requests today, 2.0 KB', ''])
  expect(sayToday(traffic, { ...names[1]!, port: 81 }, names.slice(0, 1).concat({ ...names[1]!, port: 81 }))).toBe('Nobody today yet')
})
