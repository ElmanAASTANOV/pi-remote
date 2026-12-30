import { expect, test } from 'vitest'
import { holderIn, inOf, placesOf, portsText, readPorts, rulesOf, spareDoors, toggled, whereTo, whoIn, type Door, type Firewall, type NetApp, type Rule } from './firewall'

const door = (port: number, part: Partial<Door> = {}): Door => ({ port, to: null, open: ['home'], fixed: [], ...part })
const app = (doors: Door[], part: Partial<NetApp> = {}): NetApp => ({ title: 'App', service: 'app', group: 'stoker/app', runner: 'node', out: ['home', 'internet'], why: null, doors, ...part })
const wall = (apps: NetApp[], part: Partial<Firewall> = {}): Firewall => ({ on: true, broken: false, noLimits: null, other: null, tailscale: true, home: '', own: [], apps, fresh: { in: [], out: [] }, inside: [], sentAway: 0, ...part })
const all = placesOf({ tailscale: true })

test('says who gets in', () => {
  expect(whoIn([], all)).toBe('Only the device itself can reach it')
  expect(whoIn(['home'], all)).toBe('Your home network can reach it')
  expect(whoIn(['tailscale', 'home'], all)).toBe('Your home network and Tailscale can reach it')
  expect(whoIn(['home', 'internet'], placesOf({ tailscale: false }))).toBe('Everybody can reach it')
})

test('says where an app may go', () => {
  expect(whereTo([], all)).toBe('It only answers, and never calls anybody')
  expect(whereTo(['home'], all)).toBe('It can go to your home network')
  expect(whereTo(null, all)).toBe('It can go anywhere')
})

test('opens and closes for one place', () => {
  expect(toggled(['internet'], 'home', true)).toEqual(['home', 'internet'])
  expect(toggled(['home', 'internet'], 'home', false)).toEqual(['internet'])
  expect(inOf(app([door(80), door(81, { open: ['tailscale'] })]))).toEqual(['home', 'tailscale'])
})

test('finds the port that visitors do not need', () => {
  expect(spareDoors(wall([app([door(80, { to: 3000 }), door(3000)]), app([door(9001)])])).map((s) => [s.spare.port, s.front.port])).toEqual([[3000, 80]])
  const closed = [app([door(80, { to: 3000 }), door(3000, { open: [] })])]
  expect(spareDoors(wall(closed))).toEqual([])
  expect(spareDoors(wall(closed, { on: false }))).toHaveLength(1)
})

test('sends no rule for traffic the device can not tell apart', () => {
  const rules = rulesOf(wall([app([door(80)]), app([door(22)], { title: 'SSH', service: null, group: 'ssh.service', out: [] }), app([door(5000)], { service: null, group: null, out: null })]))
  expect(rules.ports.map((r) => r.port)).toEqual([80, 22, 5000])
  expect(rules.out).toEqual([{ group: 'stoker/app', open: ['home', 'internet'] }, { group: 'ssh.service', open: [] }])
})

test('reads ports typed by hand', () => {
  expect(readPorts(' 8123 ')).toEqual({ from: 8123, to: 8123 })
  expect(readPorts('5000 - 5010')).toEqual({ from: 5000, to: 5010 })
  expect(readPorts('5010-5000')).toBe('The range starts with the smaller number.')
  expect(readPorts('70000')).toBe('A port is a number from 1 to 65535.')
  expect(readPorts('web')).toMatch(/^Type a number/)
  expect(readPorts('')).toBe('Type the port.')
  expect(portsText({ from: 5000, to: 5010 })).toBe('5000–5010')
})

test('finds who has a port already', () => {
  const rule: Rule = { id: 'r1', title: 'Game', from: 5000, to: 5010, kind: 'udp', in: ['home'], out: [] }
  const f = wall([app([door(80)], { title: 'Web' })], { own: [rule] })
  expect(holderIn(f, { from: 1, to: 100, kind: 'tcp' }, '')).toMatchObject({ title: 'Web', port: 80 })
  expect(holderIn(f, { from: 80, to: 80, kind: 'udp' }, '')).toBeNull()
  expect(holderIn(f, { from: 5010, to: 5020, kind: 'both' }, '')).toMatchObject({ title: 'Game', port: 5010 })
  expect(holderIn(f, { from: 5000, to: 5010, kind: 'udp' }, 'r1')).toBeNull()
  expect(holderIn(f, { from: 5000, to: 5000, kind: 'tcp' }, '')).toBeNull()
})
