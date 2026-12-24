import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { describeSchedule, nextRun, parseCrontab, parseSchedule } from './cron'
import { jobsAt, readDevice } from './read'
import { splitSections } from './sections'

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}.txt`, import.meta.url), 'utf8')

describe('schedules in plain words', () => {
  test.each([
    ['30 2 * * *', 'At 02:30 every day'],
    ['0 8,20 * * *', 'At 08:00 and 20:00 every day'],
    ['*/15 9-17 * * 1-5', 'Every 15 minutes, from 09:00 to 17:59, on Monday to Friday'],
    ['*/5 * * * *', 'Every 5 minutes'],
    ['* * * * *', 'Every minute'],
    ['17 * * * *', 'Every hour, 17 minutes past'],
    ['0 */2 * * *', 'Every 2 hours, on the hour'],
    ['15 4 * * 0', 'At 04:15 on Sunday'],
    ['15 4 * * 7', 'At 04:15 on Sunday'],
    ['0 0 1 * *', 'At 00:00 on day 1 of the month'],
    ['0 0 1 jan *', 'At 00:00 on day 1 of the month in January'],
    ['0 9 13 * fri', 'At 09:00 on day 13 of the month and on Friday'],
    ['0 9 * * sat,sun', 'At 09:00 on Saturday and Sunday'],
    ['@daily', 'At 00:00 every day'],
    ['@reboot', 'Every time the device starts'],
    ['61 * * * *', "Can't read this schedule"],
  ])('%s', (cron, words) => expect(describeSchedule(cron)).toBe(words))
})

describe('next run', () => {
  const now = Date.parse('2026-12-24T09:37:40Z') // a Thursday
  test.each([
    ['30 2 * * *', '2026-12-25T02:30:00Z'],
    ['*/15 9-17 * * 1-5', '2026-12-24T09:45:00Z'],
    ['37 9 * * *', '2026-12-25T09:37:00Z'],
    ['0 0 1 * *', '2027-01-01T00:00:00Z'],
    ['0 0 29 2 *', '2028-02-29T00:00:00Z'],
    ['0 9 13 * fri', '2026-12-25T09:00:00Z'], // either day counts
    ['0 9 */2 * fri', '2026-12-25T09:00:00Z'], // both must fit
    ['0 9 2-30/2 * fri', '2026-12-25T09:00:00Z'],
  ])('%s', (cron, at) => expect(new Date(nextRun(cron, now)!).toISOString()).toBe(at.replace('Z', '.000Z')))

  test('gives none for a date that never comes, or no time at all', () => {
    expect(nextRun('0 0 30 2 *', now)).toBeNull()
    expect(nextRun('@reboot', now)).toBeNull()
  })
})

test('refuses what cron refuses', () => {
  for (const bad of ['* * * *', '5-1 * * * *', '*/0 * * * *', 'a * * * *', '* * 0 * *', '1/2/3 * * * *']) {
    expect(parseSchedule(bad), bad).toBeNull()
  }
})

test('a crontab skips comments and settings, and keeps the command as written', () => {
  const text = '# note\nMAILTO=""\nPATH = /bin\n\n5 4 * * *  root   echo "a  b" # c\n@hourly bob x=1 run'
  expect(parseCrontab(text, true)).toMatchObject([
    { schedule: '5 4 * * *', user: 'root', command: 'echo "a  b" # c' },
    { schedule: '@hourly', user: 'bob', command: 'x=1 run' },
  ])
})

test('text that looks like a marker stays in its section', () => {
  const parts = splitSections('==pi:1== start\n\n==pi:1== os\n==pi:2== fake\n\n==pi:1== end\n')
  expect(parts.map((p) => p.name)).toEqual(['start', 'os', 'end'])
  expect(parts[1]!.body).toBe('==pi:2== fake')
})

test('reads the Debian 13 mock that claims to be a Zero 2 W, with admin rights', () => {
  const d = readDevice(fixture('fake-pi'))
  expect(d).toMatchObject({ host: 'fake-pi', user: 'pi', model: 'Raspberry Pi Zero 2 W Rev 1.0', cores: 4, temperature: 43.4, sawOtherUsers: true, sawTimers: true })
  expect(d.os).toContain('trixie')
  expect(d.network!.cards.map((c) => c.name)).toEqual(['eth0'])
  expect(d.network).toMatchObject({ router: '172.17.0.1', wifi: { name: 'Home:Net 5G', signal: 72 } })
  expect(d.volumes.map((v) => v.mount)).toEqual(['/', '/boot/firmware', '/mnt/photos'])
  expect(d.disks).toMatchObject([{ label: 'Memory card', model: 'SanDisk SC08G', made: '03/2023' }, { label: 'Solid state drive', model: 'Samsung Portable SSD T7', parts: [{ mount: '/mnt/photos' }, { mount: '[SWAP]' }, { mount: null, label: 'BACKUP' }] }])
  const count = (g: string) => d.jobs.filter((j) => j.group === g).length
  expect({ mine: count('mine'), others: count('others'), system: count('system') }).toEqual({ mine: 3, others: 2, system: 2 })
  expect(d.jobs.find((j) => j.title === 'Daily system scripts')!.scripts).toContain('/etc/cron.daily/logrotate')
})

test('reads the Debian 12 mock, without admin rights', () => {
  const d = readDevice(fixture('fake-pi-old'))
  expect(d).toMatchObject({ host: 'fake-pi-old', model: null, sawOtherUsers: false, sawTimers: true })
  expect(d.os).toContain('bookworm')
  expect(d.jobs.some((j) => j.group === 'others')).toBe(false)
})

test('reads Pi values, and works out runs in the time zone of the Pi', () => {
  const d = readDevice(fixture('made-up-zero2'))
  expect(d).toMatchObject({ model: 'Raspberry Pi Zero 2 W Rev 1.0', cores: 4, temperature: 44.546 })
  expect(d.volumes.map((v) => v.mount)).toEqual(['/', '/boot/firmware'])
  expect(d.disks).toMatchObject([{ label: 'Memory card', parts: [{ mount: '/boot/firmware' }, { mount: '/' }] }])
  // 02:30 in Berlin is 01:30 UTC in winter
  expect(new Date(d.jobs.find((j) => j.title.includes('backup.sh'))!.next!).toISOString()).toBe('2026-12-25T01:30:00.000Z')
})

describe('physical disks', () => {
  const disks = (devices: object[], cards = '') => readDevice(`==pi:1== lsblk\n${JSON.stringify({ blockdevices: devices })}\n\n==pi:1== cards\n${cards}\n\n==pi:1== end\n`).disks

  test('a memory card tells its maker and age', () => {
    const card = { name: 'mmcblk0', size: 32e9, type: 'disk', ro: false, children: [{ name: 'mmcblk0p1', size: 5e8, fstype: 'vfat', mountpoint: '/boot/firmware', label: 'bootfs' }] }
    expect(disks([card], 'mmcblk0 SD 03/2023 0x000003 SR32G')).toMatchObject([{ kind: 'card', label: 'Memory card', model: 'SanDisk SR32G', made: '03/2023', parts: [{ label: 'bootfs', type: 'vfat', mount: '/boot/firmware' }] }])
    expect(disks([card], 'mmcblk0 MMC 01/2024 0x0000ff DG4016')).toMatchObject([{ label: 'Built-in memory', model: 'DG4016' }])
    expect(disks([card])).toMatchObject([{ label: 'Memory card', model: null, made: null }])
  })

  test.each([
    ['USB drive', { tran: 'usb', rm: true, rota: true }], ['Solid state drive', { tran: 'usb', rm: false, rota: false }],
    ['Solid state drive', { tran: 'usb', rm: '0', rota: '1', model: 'Portable SSD T7' }], ['USB disk', { tran: 'usb', rm: '0', rota: '1' }],
    ['Hard disk', { tran: 'sata', rm: false, rota: true }], ['Solid state drive', { tran: 'sata', rm: false, rota: false }],
    ['Disk', { tran: null, rota: true }], ['Disk', {}],
  ])('%s', (label, says) => expect(disks([{ name: 'sda', size: 1e9, type: 'disk', ...says }])[0]!.label).toBe(label))

  test('finds what is mounted inside a locked part, and leaves out what is no disk', () => {
    const locked = { name: 'nvme0n1p1', size: 9e8, fstype: 'crypto_LUKS', mountpoint: null, children: [{ name: 'vault', type: 'crypt', mountpoint: '/srv' }] }
    const found = disks([{ name: 'nvme0n1', size: 1e9, type: 'disk', children: [locked] }, { name: 'nbd0', size: 0, type: 'disk' }, { name: 'zram0', size: 2e8, type: 'disk' }, { name: 'loop0', size: 5, type: 'loop' }, { name: 'mmcblk0boot0', size: 4e6, type: 'disk' }])
    expect(found).toMatchObject([{ name: 'nvme0n1', kind: 'nvme', parts: [{ mount: '/srv' }] }])
  })
})

test('a cron job moves on to its next run while the window stays open', () => {
  const d = readDevice(fixture('made-up-zero2'))
  const next = (at: string) => new Date(jobsAt(d, Date.parse(at)).find((j) => j.title.includes('check-temp'))!.next!).toISOString()
  expect(next('2026-12-24T09:38:00Z')).toBe('2026-12-24T09:40:00.000Z')
  expect(next('2026-12-24T11:02:00Z')).toBe('2026-12-24T11:05:00.000Z')
})

test('copes with a device that answers almost nothing', () => {
  const d = readDevice('==pi:1== start\n\n==pi:1== addr\nnot json\n\n==pi:1== end\n')
  expect(d).toMatchObject({ host: 'device', network: null, memory: null, volumes: [], jobs: [], sawTimers: false })
})
