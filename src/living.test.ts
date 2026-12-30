import { expect, test } from 'vitest'

for (const name of ['localStorage', 'sessionStorage']) Object.assign(globalThis, { [name]: { getItem: () => null, setItem: () => {} } })
const { covers, levelsOf } = await import('./living')
const { observe } = await import('./probe/monitor')

/** What pulse.sh says. Counters of the processor, sectors, bytes and KB. */
const pulse = (at: number, { busy = 0, idle = 0, read = 0, write = 0, down = 0, up = 0, available = 600, swapFree = 400, temp = '65000 cpu-thermal\n' }) =>
  `@time\n${at}.00 1\n@temp\n${temp}@cpu\ncpu  ${busy} 0 0 ${idle} 0 0 0 0 0 0\n@mem\nMemTotal: 1000 kB\nMemFree: 100 kB\nMemAvailable: ${available} kB\nSwapTotal: 400 kB\nSwapFree: ${swapFree} kB\n` +
  `@net\nInter-|   Receive\nface |bytes\nlo: 999 0 0 0 0 0 0 0 999 0 0 0 0 0 0 0\nwlan0: ${down} 0 0 0 0 0 0 0 ${up} 0 0 0 0 0 0 0\n@disk\n0 0 mmcblk0 10 0 ${read} 0 10 0 ${write} 0 0 0 0\n`

test('shows the device from two readings on', () => {
  const first = observe(null, pulse(100, {}))
  expect(levelsOf(first)).toBeNull()
  const calm = levelsOf(observe(first, pulse(101, { busy: 25, idle: 75 })))!
  expect(calm).toMatchObject({ cpu: 0.25, heat: 0.5, lava: 0, read: 0, write: 0, down: 0, up: 0, mem: 0.4, swap: 0 })
  // Writing and downloading, and nothing the other way.
  const busy = levelsOf(observe(first, pulse(101, { busy: 1, write: 20_000, down: 1_000_000, temp: '' })))!
  expect(busy.write).toBeGreaterThan(0.6)
  expect(busy.down).toBeGreaterThan(0.4)
  expect(busy).toMatchObject({ heat: 0, read: 0, up: 0 })
})

test('never goes beyond full', () => {
  const now = levelsOf(observe(observe(null, pulse(100, {})), pulse(101, { busy: 100, read: 9e8, write: 9e8, down: 9e10, up: 9e10, available: 0, swapFree: 0, temp: '120000 cpu-thermal\n' })))!
  for (const level of Object.values(now)) { expect(level).toBeGreaterThanOrEqual(0); expect(level).toBeLessThanOrEqual(1) }
})

test('runs over only when memory is full', () => {
  const swapOf = (available: number, swapFree: number) => levelsOf(observe(observe(null, pulse(100, {})), pulse(101, { idle: 1, available, swapFree })))!.swap
  expect(swapOf(600, 100)).toBe(0) // old things in swap, with much memory free
  expect(swapOf(50, 400)).toBe(0)
  expect(swapOf(50, 200)).toBeGreaterThan(0.6)
})

test('lava waits for load that lasts', () => {
  let now = observe(null, pulse(100, {}))
  const lava: number[] = []
  let [busy, idle] = [0, 0]
  const go = (seconds: number, load: number) => {
    for (let i = 0; i < seconds; i += 5) {
      busy += load * 5; idle += (100 - load) * 5
      now = observe(now, pulse(now.uptime + 5, { busy, idle }))
      lava.push(levelsOf(now)!.lava)
    }
  }
  go(30, 95)
  expect(lava).not.toContain(1)
  go(10, 95)
  expect(lava.at(-1)).toBe(1)
  go(5, 10)
  expect(lava.at(-1)).toBe(0)
  go(20, 95)
  expect(lava.at(-1)).toBe(0) // it starts to count again
})

test('knows when windows hide the desktop', () => {
  const win = (w: object) => ({ minimized: false, zoomed: false, half: null, ...w })
  expect(covers([win({}), win({ half: 'left' }), win({ zoomed: true, minimized: true })])).toBe(false)
  expect(covers([win({ zoomed: true }), win({})])).toBe(true)
  expect(covers([win({ half: 'left' }), win({ half: 'right' })])).toBe(true)
})

test('shows the work of the graphics chip, where the device counts it', () => {
  const gpu = (at: number, busy: number) => `@time\n${at}.00 1\n@gpustats\nqueue\ttimestamp\tjobs\truntime\nbin\t${at * 1e9}\t1\t0\nrender\t${at * 1e9}\t1\t${busy * 1e9}\n@cpu\ncpu ${at} 0 0 1 0 0 0 0 0 0\n`
  expect(levelsOf(observe(observe(null, gpu(100, 0)), gpu(110, 7)))!.gpu).toBeCloseTo(0.7)
  expect(levelsOf(observe(observe(null, pulse(100, {})), pulse(101, { busy: 1 })))!.gpu).toBe(0)
})
