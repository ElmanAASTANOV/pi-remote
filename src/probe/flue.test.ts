import { expect, test } from 'vitest'
import { addPaces, alone, answersTo, balanceOf, countsFor, dropApp, fullHost, holderIn, hostTrouble, leadTo, moveApp, nextVisitor, OPENING, paceText, portsOf, setPorts, setSite, shortHost, shownBy, urlOf, visitorsOf, waysTo, websiteName, type Balance, type FlueSettings, type FlueStatus } from './flue'

const empty: FlueSettings = { threads: 1, max_connections: 128, cache_mb: 6, http: 80, https: 443, names: true, log_requests: false }
const one = (to: number) => [to]
const ok = (f: FlueSettings | string) => {
  if (typeof f === 'string') throw new Error(f)
  return f
}

test('ports of Stoker move over and come back the same', () => {
  const wanted = [{ from: 80, to: 3000 }, { from: 443, to: 3443 }, { from: 8081, to: 3000 }]
  const f = ok(setPorts(empty, 'web', [3000, 3443], wanted, one, 'turns'))
  expect(f.site).toEqual([{ host: '*', app: 'web', route: [{ path: '/', to: ['127.0.0.1:3000'] }] }])
  expect(f.forward).toEqual([{ port: 443, to: ['127.0.0.1:3443'], app: 'web' }, { port: 8081, to: ['127.0.0.1:3000'], app: 'web' }])
  expect(f.https).toBe(0)
  expect(portsOf(f, [3000, 3443])).toEqual(wanted)
  const back = ok(setPorts(f, 'web', [3000, 3443], [], one, 'turns'))
  expect(back).toEqual({ ...empty, site: [], forward: [] })
})

test('a port belongs to one app', () => {
  const f = ok(setPorts(empty, 'web', [3000], [{ from: 80, to: 3000 }, { from: 5000, to: 3000 }], one, 'turns'))
  expect(setPorts(f, 'shop', [4000], [{ from: 80, to: 4000 }], one, 'turns')).toBe('Port 80 is used by web.')
  expect(holderIn(f, 80, 'web')).toBeNull()
  expect(holderIn(f, 5000, 'shop')).toBe('web')
  expect(holderIn(f, 5001, 'shop')).toBeUndefined()
  expect(holderIn(f, 443, 'shop')).toBeNull()
  const safe = ok(setSite(f, null, { host: 'web.local', certificate: 'home', app: 'web', route: [{ path: '/', to: ['127.0.0.1:3000'] }] }))
  expect(holderIn(safe, 443, 'shop')).toContain('https')
})

test('what somebody set for a page stays when the port is saved again', () => {
  const f: FlueSettings = { ...empty, site: [{ host: '*', app: 'web', compress: false, route: [{ path: '/api', to: ['127.0.0.1:9'] }, { path: '/', to: ['127.0.0.1:3000'], cache: true }] }] }
  const next = ok(setPorts(f, 'web', [3000], [{ from: 80, to: 3000 }], () => [3000, 3001], 'fewest'))
  expect(next.site).toEqual([{ host: '*', app: 'web', compress: false, route: [{ path: '/api', to: ['127.0.0.1:9'] }, { path: '/', to: ['127.0.0.1:3000', '127.0.0.1:3001'], cache: true, balance: 'fewest' }] }])
  const gone = ok(setPorts(next, 'web', [3000, 3001], [], one, 'turns'))
  expect(gone.site).toEqual([{ host: '*', compress: false, route: [{ path: '/api', to: ['127.0.0.1:9'] }] }])
})

test('copies follow in every place that leads to the app', () => {
  const f: FlueSettings = { ...empty, forward: [{ port: 81, to: ['127.0.0.1:3000'], app: 'web' }], site: [{ host: 'a.local', app: 'web', route: [{ path: '/', to: ['127.0.0.1:3000'], health: '/ok' }, { path: '/x', to: ['127.0.0.1:4000'] }] }] }
  const more = moveApp(f, [3000], [3000, 3001], 'visitor')
  expect(more.forward![0]).toEqual({ port: 81, to: ['127.0.0.1:3000', '127.0.0.1:3001'], app: 'web', balance: 'visitor' })
  expect(more.site![0]!.route).toEqual([{ path: '/', to: ['127.0.0.1:3000', '127.0.0.1:3001'], health: '/ok', balance: 'visitor' }, { path: '/x', to: ['127.0.0.1:4000'] }])
  expect([balanceOf(more, [3000]), balanceOf(more, [4000]), waysTo(more, [3001]).length]).toEqual(['visitor', 'turns', 2])
  expect(moveApp(more, [3000, 3001], [3000], 'turns')).toEqual(f)
  expect(dropApp(more, [3000, 3001])).toEqual({ ...f, forward: [], site: [{ ...f.site![0]!, route: [f.site![0]!.route![1]] }] })
  expect(dropApp(ok(setSite(empty, null, { host: 'b.local', route: [{ path: '/', to: ['127.0.0.1:1'] }] })), [1]).site).toEqual([])
})

test('names of sites', () => {
  expect(['a.local', '*', '*.pi.lan', 'my-app.example.com'].map(hostTrouble)).toEqual([null, null, null, null])
  expect(hostTrouble('weather')).toContain('weather.local')
  for (const bad of ['', 'A.local', 'a b.local', 'http://a.local', '-a.local', 'a..b']) expect(hostTrouble(bad)).not.toBeNull()
  const site = { host: 'a.local', certificate: 'home' }
  expect(urlOf(empty, site, 'pi.local')).toBe('https://a.local')
  expect(urlOf({ http: 8080, https: 8443 }, site, 'pi.local', '/api')).toBe('https://a.local:8443/api')
  expect(urlOf({ http: 8080, https: 8443 }, { host: '*' }, 'pi.local')).toBe('http://pi.local:8080')
  expect(setSite(empty, null, { host: 'a.com', certificate: 'home' })).toContain('at home')
  expect(setSite({ ...empty, https: 0 }, null, site)).toContain('443')
  const f = ok(setSite(empty, null, site))
  expect(setSite(f, null, site)).toContain('already')
  expect(ok(setSite(f, 'a.local', { host: 'b.local' })).site).toEqual([{ host: 'b.local' }])
})

test('paces come from two readings', () => {
  const count = (requests: number, cached = 0) => ({ requests, errors: 0, refused: 0, cached, bytes: requests * 100 })
  const status = (uptime_s: number, a: number, port: number): FlueStatus => ({ version: '1', uptime_s, threads: 1, memory: 1, connections: 0, max_connections: 128, turned_away: 0, cache_bytes: 0, cache_answers: 0, sites: [{ host: 'a.local', count: count(a, 2) }], forwards: [{ port: 81, count: count(port) }], targets: [], problems: [] })
  const before = { status: status(10, 4, 0), at: 1000 }
  const paces = addPaces({}, before, status(12, 10, 2), 3000)
  expect(paces['a.local']).toEqual([{ at: 3, requests: 3, errors: 0, cached: 0, bytes: 300 }])
  expect([paces[':81']![0]!.requests, paces['']![0]!.requests]).toEqual([1, 4])
  expect(addPaces(paces, before, status(1, 0, 0), 5000)).toBe(paces)
  expect([0, 0.02, 0.5, 2.345, 41.6].map(paceText)).toEqual(['0', '1 a minute', '30 a minute', '2.3 a second', '42 a second'])
})

test('the picture sends visitors the way Flue does', () => {
  const run = (balance: Balance, up: boolean[], times = 60) => {
    let flow = OPENING
    return Array.from({ length: times }, () => {
      const [next, visitor] = nextVisitor(flow, balance, up)
      const before = flow.load
      flow = next
      return { ...visitor, before }
    })
  }
  expect(run('turns', [true, false, true], 4).map((v) => v.to)).toEqual([0, 2, 0, 2])
  for (const v of run('fewest', [true, true, true])) expect(v.before[v.to]).toBe(Math.min(...v.before.slice(0, 3)))
  for (const up of [[true, true], [true, true, false, true], Array<boolean>(8).fill(true)]) {
    const all = run('visitor', up)
    for (const v of all) expect(visitorsOf(v.to, up)).toContain(v.who)
    expect(new Set(all.map((v) => v.to)).size).toBe(up.filter(Boolean).length)
  }
})

test('names at home need no ending', () => {
  expect(['weather', ' My.Site ', 'a.local', '*', ''].map(fullHost)).toEqual(['weather.local', 'my.site', 'a.local', '*', ''])
  expect(['weather.local', 'a.b.local', '*', '*.local', 'example.com'].map(shortHost)).toEqual(['weather', 'a.b.local', '*', '*.local', 'example.com'])
  for (const host of ['weather.local', 'a.b.local', 'example.com', '*']) expect(fullHost(shortHost(host))).toBe(host)
})

test('an address can open something else', () => {
  const site = { host: 'a.local', certificate: 'home', app: 'web', route: [{ path: '/', to: ['127.0.0.1:3000'], api_key: true, health: '/health', cache: true }, { path: '/api', to: ['127.0.0.1:4000'] }] }
  // The key stays, or the other app would be open to all. What the first app alone knows goes.
  const moved = leadTo(site, { app: 'bell', ports: [9001, 9002], balance: 'fewest' })
  expect(moved).toEqual({ host: 'a.local', certificate: 'home', app: 'bell', route: [{ api_key: true, path: '/', to: ['127.0.0.1:9001', '127.0.0.1:9002'], balance: 'fewest' }, site.route[1]] })
  expect(leadTo(site, { app: 'web', ports: [3000], balance: 'turns' })).toEqual(site)
  const folder = leadTo(site, { folder: '/srv/flue/a', single: true })
  expect(folder).toEqual({ host: 'a.local', certificate: 'home', files: '/srv/flue/a', single_page: true, route: [site.route[1]] })
  expect(leadTo(folder, { app: 'web', ports: [3000], balance: 'turns' })).toEqual({ host: 'a.local', certificate: 'home', app: 'web', route: [{ path: '/', to: ['127.0.0.1:3000'] }, site.route[1]] })
})

test('only websites from here may be replaced', () => {
  expect(['/srv/flue/my-site', '/srv/flue', '/srv/flue/', '/srv/flue/a/b', '/srv/flue/..', '/home/pi'].map(websiteName)).toEqual(['my-site', null, null, null, null, null])
})

test('a website that lost its address is still there', () => {
  const route = [{ path: '/', to: ['127.0.0.1:3000'] }]
  const f = { http: 80, https: 443, site: [{ host: 'a.local', route }, { host: 'b.local', files: '/srv/flue/b' }, { host: 'c.local', route: [{ path: '/', to: ['10.0.0.9:80'] }] }], forward: [{ port: 8080, to: ['127.0.0.1:3000'] }] } as unknown as FlueSettings
  const by = shownBy(f, ['/srv/flue/b', '/srv/flue/lost'], [[3000], [9001]])
  expect(by.websites.map((w) => [w.folder, w.sites.map((s) => s.host)])).toEqual([['/srv/flue/b', ['b.local']], ['/srv/flue/lost', []]])
  expect(by.apps.map((a) => [a.sites.map((s) => s.host), a.forwards.map((x) => x.port)])).toEqual([[['a.local'], [8080]], [[], []]])
  expect(by.others.sites.map((s) => s.host)).toEqual(['c.local'])
})

test('an address may be there before what it opens', () => {
  const f = ok(setSite(empty, null, { host: 'new.local', certificate: 'home' }))
  const by = shownBy(f, [], [[3000]])
  expect([by.free.map((s) => s.host), by.others.sites, by.apps[0]!.sites]).toEqual([['new.local'], [], []])
  const led = ok(setSite(f, 'new.local', leadTo(by.free[0]!, { app: 'web', ports: [3000], balance: 'turns' })))
  expect([shownBy(led, [], [[3000]]).free, shownBy(led, [], [[3000]]).apps[0]!.sites.length]).toEqual([[], 1])
  expect(alone(led.site![0]!)).toEqual(f.site![0])
  // Another app that goes away takes nothing of it along.
  expect(dropApp(f, [3000]).site).toEqual(f.site)
})

test('a certificate counts for its own names', () => {
  const c = { hosts: ['example.com', '*.example.com'] }
  expect(['example.com', 'www.example.com'].every((h) => countsFor(c, h))).toBe(true)
  expect(['a.b.example.com', 'badexample.com', 'com', 'photos.local'].some((h) => countsFor(c, h))).toBe(false)
})

test('knows at which names something answers', () => {
  const to = ['127.0.0.1:3000']
  const f = { site: [{ host: 'plants.local', route: [{ path: '/', to }] }, { host: 'idle.local' }, { host: '*.home.local', files: '/srv/a' }] } as unknown as FlueSettings
  expect(['plants.local', 'idle.local', 'pi.local', 'x.home.local'].map((n) => answersTo(f, n))).toEqual([true, false, false, true])
  const all = { site: [...f.site!, { host: '*', route: [{ path: '/', to }] }] } as unknown as FlueSettings
  expect(['idle.local', 'pi.local'].map((n) => answersTo(all, n))).toEqual([false, true])
  expect(answersTo(f, 'idle.local', true)).toBeNull()
  expect(answersTo({ forward: [{ port: 80, to }] } as unknown as FlueSettings, 'pi.local')).toBe(true)
})
