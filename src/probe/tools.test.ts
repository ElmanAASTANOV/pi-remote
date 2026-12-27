import { expect, test } from 'vitest'
import { parseCrontab } from './cron'
import { heights, journalArgs, readJournal, readJournalFacts, ALL_LOGS } from './journal'
import { fromCalendar, fromCron, idFor, readBoot, readTasks, runsWithin, sayWhen, secondsOf, toCalendar, toCron, type When } from './tasks'
import { dangerOf, readUnits } from './units'

const NOW = Date.parse('2026-12-27T09:00:00Z')
const UNITS = `@up 1000.50
@units
Type=notify
MainPID=812
Result=success
NRestarts=0
MemoryCurrent=7340032
Id=ssh.service
Description=OpenBSD Secure Shell server
LoadState=loaded
ActiveState=active
SubState=running
FragmentPath=/usr/lib/systemd/system/ssh.service
UnitFileState=enabled
ActiveEnterTimestampMonotonic=500000

Id=rc-local.service
LoadState=not-found
ActiveState=inactive

Id=weather.service
Description=weather.service
LoadState=loaded
ActiveState=failed
SubState=failed
Result=exit-code
ExecMainStatus=3
MemoryCurrent=[not set]
FragmentPath=/etc/systemd/system/weather.service
UnitFileState=disabled
User=pi

Id=keyboard.service
Description=Set the keyboard
LoadState=loaded
ActiveState=active
SubState=exited
MemoryCurrent=18446744073709551615
UnitFileState=static

@files
ssh.service                                  enabled         enabled
nfs-server.service                           disabled        enabled
autovt@.service                              alias           -
`

test('services', () => {
  const all = readUnits(UNITS, NOW)
  expect(all.map((u) => [u.name, u.title, u.state, u.boot])).toEqual([
    ['keyboard', 'Set the keyboard', 'done', 'fixed'],
    ['nfs-server', 'nfs-server', 'stopped', 'off'],
    ['ssh', 'OpenBSD Secure Shell server', 'running', 'on'],
    ['weather', 'weather', 'failed', 'off'],
  ])
  const [keyboard, , ssh, weather] = all
  expect(ssh).toMatchObject({ pid: 812, memory: 7340032, since: NOW - 1_000_000, added: false })
  expect(keyboard!.memory).toBeNull()
  expect(weather).toMatchObject({ why: 'It ended with error 3', user: 'pi', added: true, since: null })
  expect(dangerOf(ssh!, 'stop')!.points.join(' ')).toContain('takes the change back after 30 seconds')
  expect(dangerOf(ssh!, 'off')!.points.join(' ')).toContain('Nothing takes this back')
  expect([dangerOf(ssh!, 'start'), dangerOf(weather!, 'restart')]).toEqual([null, null])
  expect(dangerOf(weather!, 'kill')).not.toBeNull()
})

test.each<[When, string, string, string]>([
  [{ every: 'minutes', n: 15 }, '*-*-* *:00/15:00', '*/15 * * * *', 'Every 15 minutes'],
  [{ every: 'hours', n: 2, minute: 5 }, '*-*-* 00/2:05:00', '5 */2 * * *', 'Every 2 hours, 5 minutes past'],
  [{ every: 'day', at: '03:00' }, '*-*-* 03:00:00', '0 3 * * *', 'At 03:00 every day'],
  [{ every: 'week', days: [1, 3, 0], at: '18:30' }, 'Mon,Wed,Sun *-*-* 18:30:00', '30 18 * * 0,1,3', 'At 18:30 on Monday, Wednesday and Sunday'],
  [{ every: 'month', day: 1, at: '03:00' }, '*-*-01 03:00:00', '0 3 1 * *', 'At 03:00 on day 1 of the month'],
])('time %j', (when, calendar, cron, words) => {
  expect([toCalendar(when), toCron(when), sayWhen(when)]).toEqual([calendar, cron, words])
  expect(fromCalendar(calendar)).toEqual(when)
})

test('times as systemd shortens them', () => {
  expect(fromCalendar('Mon..Wed,Sat *-*-* 03:00:00')).toEqual({ every: 'week', days: [1, 2, 3, 6], at: '03:00' })
  expect(fromCalendar('Sat..Mon *-*-* 03:00:00')).toEqual({ every: 'week', days: [6, 0, 1], at: '03:00' })
  expect(fromCalendar('*-*-* *:00:00')).toEqual({ every: 'hours', n: 1, minute: 0 })
  for (const text of ['*-*-* 06,18:00:00', '2026-01-01 00:00:00', 'Mon *-*-01 03:00:00', '*-01,07-01 00:00:00']) expect(fromCalendar(text)).toEqual({ every: 'own', text })
  expect(runsWithin('0 */6 * * *', NOW, 24)).toHaveLength(4)
  expect(runsWithin('* * * * *', NOW, 24, 50)).toHaveLength(50)
})

test('names for jobs', () => {
  expect(idFor('job', 'Nächtliche Kopie!', new Set())).toBe('job-nachtliche-kopie')
  expect(idFor('startup', '???', new Set(['startup-task']))).toBe('startup-task-2')
})

test('jobs, scripts and timers', () => {
  const { tasks, timers } = readTasks(`@up 1000
@next
[{"next":1798412041804330,"left":1,"last":1798358230780699,"unit":"apt-daily.timer"},{"next":1798416000000000,"last":0,"unit":"pi-remote-job-copy.timer"}]
@timers
Unit=apt-daily.service
TimersCalendar={ OnCalendar=*-*-* 06,18:00:00 ; next_elapse=Sun 2026-12-27 18:00:00 UTC }
Id=apt-daily.timer
Description=Daily apt download activities
ActiveState=active

Id=clean.timer
TimersMonotonic={ OnUnitActiveUSec=1d ; next_elapse=1d }
TimersMonotonic={ OnBootUSec=15min ; next_elapse=15min }
ActiveState=inactive

Id=pi-remote-job-copy.timer
TimersCalendar={ OnCalendar=*-*-* 03:00:00 ; next_elapse=Mon 2026-12-28 03:00:00 UTC }
UnitFileState=enabled

@tasks
Id=pi-remote-job-copy.service
Description=Night copy
ActiveState=inactive
Result=exit-code
ExecMainStatus=2
ExecMainStartTimestampMonotonic=400000000
User=pi

Id=pi-remote-startup-light.service
Description=Light
UnitFileState=enabled
ActiveState=active
Result=success
ExecMainStartTimestampMonotonic=0
User=root
After=basic.target network-online.target system.slice
`, NOW)
  expect(tasks[0]).toMatchObject({ id: 'job-copy', title: 'Night copy', on: true, when: { every: 'day', at: '03:00' }, next: 1798416000000, last: { ok: false, code: 2, at: NOW - 600_000 } })
  expect(tasks[1]).toMatchObject({ id: 'startup-light', on: true, running: true, net: true, when: null, last: null })
  expect(timers.map((t) => [t.title, t.when, t.on])).toEqual([['Daily apt download activities', '*-*-* 06,18:00:00', true], ['clean', 'Every 1d, 15min after a start', false]])
  expect(readTasks('@up 5\n@next\nno json', NOW)).toEqual({ tasks: [], timers: [] })
})

test('the last start', () => {
  const b = readBoot('@time\nStartup finished in 3.512s (kernel) + 1min 2.5s (userspace) \ngraphical.target reached\n@blame\n1min 1.200s NetworkManager-wait-online.service\n  490ms apt-daily.service\n@rc\n/usr/bin/led on\n')
  expect(b.parts).toEqual([{ name: 'Linux', seconds: 3.512 }, { name: 'Services', seconds: 62.5 }])
  expect(b.slowest.map((s) => s.seconds)).toEqual([61.2, 0.49])
  expect(b.rc).toEqual(['/usr/bin/led on'])
  expect(secondsOf('1h 2min')).toBe(3720)
})

test('the system log', () => {
  const line = (more: object) => JSON.stringify({ __CURSOR: 'c1', __REALTIME_TIMESTAMP: '1798361556491338', PRIORITY: '6', _SYSTEMD_UNIT: 'weather.service', SYSLOG_IDENTIFIER: 'weather', _PID: '205', MESSAGE: 'hello', ...more })
  const all = readJournal([line({}), line({ PRIORITY: '3', MESSAGE: [103, 114, 195, 188, 110] }), line({ MESSAGE: null, PRIORITY: '4' }), '{"cut'].join('\n'))
  expect(all.map((l) => [l.text, l.severity])).toEqual([['hello', 'info'], ['grün', 'bad'], ['', 'warn']])
  expect(all[0]).toMatchObject({ at: 1798361556491.338, unit: 'weather.service', pid: 205 })
  expect(heights(all, 3).at(-1)).toEqual({ all: 3, bad: 1 })
  expect(journalArgs({ ...ALL_LOGS, words: ' a.b ' }, 50, true)).toEqual(['50', '', '', '', '', '0', 'no', 'a\\.b', 'yes'])
  const facts = readJournalFacts('@all\nyes\n@boots\n-1 b910f0a0999f456189e0b76975cf4808 Thu 2026-12-24 13:10:36 UTC—Sat 2026-12-26 08:52:39 UTC\n 0 b910f0a0999f456189e0b76975cf4808 Thu 2026-12-24 13:10:36 UTC Sun 2026-12-27 08:52:39 UTC\n@usage\nArchived and active journals take up 131.3M in the file system.\n@kept\n@units\ncron.service\nsession-1.scope\n')
  expect(facts).toMatchObject({ all: true, kept: false, units: ['cron.service'], bytes: 131.3 * 1024 ** 2 })
  expect(facts.boots).toEqual([{ number: '0', from: '2026-12-24 13:10:36', to: '2026-12-27 08:52:39' }, { number: '-1', from: '2026-12-24 13:10:36', to: '2026-12-26 08:52:39' }])
})

test('the name of a job stands above its line', () => {
  const text = '#pi-remote-name# Night copy\n0 1 * * * a\n0 1 * * * a\n#pi-remote-name# Paused one\n#pi-remote-paused# 0 1 * * * b\n#pi-remote-name# Lost\n\n0 2 * * * c'
  expect(parseCrontab(text, false).map((c) => [c.name, c.command])).toEqual([['Night copy', 'a'], [null, 'a'], ['Paused one', 'b'], [null, 'c']])
})

test('a paused line of cron', () => {
  expect(parseCrontab('#pi-remote-paused# 0 1 * * * a\n# 0 1 * * * b\n0 2 * * * c', false).map((c) => [c.command, c.paused, c.line])).toEqual([['a', true, '#pi-remote-paused# 0 1 * * * a'], ['c', false, '0 2 * * * c']])
})

test.each<[string, When]>([
  ['* * * * *', { every: 'minutes', n: 1 }],
  ['*/15 * * * *', { every: 'minutes', n: 15 }],
  ['5 */2 * * *', { every: 'hours', n: 2, minute: 5 }],
  ['30 2 * * *', { every: 'day', at: '02:30' }],
  ['@daily', { every: 'day', at: '00:00' }],
  ['0 8 * * 1-5', { every: 'week', days: [1, 2, 3, 4, 5], at: '08:00' }],
  ['0 8 1 * *', { every: 'month', day: 1, at: '08:00' }],
  ['*/15 9-17 * * 1-5', { every: 'own', text: '*/15 9-17 * * 1-5' }],
  ['0 8 1 * 1', { every: 'own', text: '0 8 1 * 1' }],
  ['0 0 1 1 *', { every: 'own', text: '0 0 1 1 *' }],
  ['@reboot', { every: 'own', text: '@reboot' }],
])('the picker shows %s', (cron, when) => expect(fromCron(cron)).toEqual(when))
