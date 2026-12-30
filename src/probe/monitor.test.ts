import { describe, expect, test } from 'vitest'
import { logSources, nameOf, observe, readDetails, readPower, serviceOf, type Observed, type Process } from './monitor'
import { arrange, branch, type Order } from './processes'

const stat = (pid: number, name: string, parent: number, ticks: number, start: number, pages = 1000) =>
  `${pid} (${name}) S ${parent} 1 1 0 -1 4194560 100 0 0 0 ${ticks} 0 0 0 20 0 3 0 ${start} 1000000 ${pages} 184467 0 0`

const first = `@start 900 100 4096
@time
1000.00 3000.00
@load
0.50 0.40 0.30 1/200 901
@temp
48300 cpu-thermal
51000 rp1_adc
@clock
1 600000
0 1000000
@cpu
cpu  1000 0 500 8000 500 0 0 0 0 0
cpu0 600 0 200 4000 200 0 0 0 0 0
cpu1 400 0 300 4000 300 0 0 0 0 0
@mem
MemTotal:         1000 kB
MemFree:           200 kB
MemAvailable:      600 kB
SwapTotal:         500 kB
SwapFree:          400 kB
@net
Inter-|   Receive
 face |bytes
    lo: 999 0 0 0 0 0 0 0 999 0 0 0 0 0 0 0
 wlan0: 10000 0 0 0 0 0 0 0 5000 0 0 0 0 0 0 0
docker0: 10000 0 0 0 0 0 0 0 5000 0 0 0 0 0 0 0
@disk
 179 0 mmcblk0 10 0 1000 0 10 0 2000 0 0 0 0
 179 1 mmcblk0p1 10 0 1000 0 10 0 2000 0 0 0 0
@procs
${stat(1, 'systemd', 0, 10, 5)}
${stat(2, 'kthreadd', 0, 0, 5)}
${stat(30, 'kworker/0:1', 2, 0, 5)}
${stat(50, 'nginx', 1, 100, 1000)}
${stat(51, 'nginx', 50, 100, 1000)}
${stat(60, 'my (odd) app', 1, 5, 2000)}
${stat(80, 'sshd', 1, 5, 2000)}
${stat(900, 'sh', 80, 1, 99000)}
${stat(901, 'cat', 900, 1, 99999)}
@io
/proc/50/io:read_bytes: 0
/proc/50/io:write_bytes: 1000
@sockets
ESTAB 0 0 192.168.1.42:22 192.168.1.5:50000 users:(("sshd",pid=80,fd=4),("sshd",pid=81,fd=4))
\t cubic bytes_sent:1000 bytes_acked:1000 bytes_received:500 segs_out:5
ESTAB 0 0 127.0.0.1:80 127.0.0.1:50001 users:(("nginx",pid=51,fd=4))
\t cubic bytes_sent:1000 bytes_received:500
@names
    1 root     /sbin/init
   30 root     [kworker/0:1]
   50 root     nginx: master process /usr/sbin/nginx
   51 www-data nginx: worker process
   60 anna     /usr/bin/python3 /home/anna/server.py --port 9000
@ports
tcp LISTEN 0 511 0.0.0.0:80 0.0.0.0:* users:(("nginx",pid=51,fd=6),("nginx",pid=50,fd=6))
tcp LISTEN 0 511 [::]:80 [::]:* users:(("nginx",pid=51,fd=7),("nginx",pid=50,fd=7))
tcp LISTEN 0 5 127.0.0.1:9000 0.0.0.0:* users:(("python3",pid=60,fd=3))
udp UNCONN 0 0 0.0.0.0%wlan0:68 0.0.0.0:* users:(("dhcp",pid=60,fd=3))
@places
/proc/60 /home/anna/my work
@df
Filesystem Type 1024-blocks Used Available Capacity Mounted on
/dev/mmcblk0p2 ext4 30000 6000 22000 22% /
@power
throttled=0x50000
@units
/proc/50/cgroup:0::/system.slice/nginx.service
/proc/60/cgroup:0::/user.slice/user-1001.slice/user@1001.service/app.slice/mine.service
@end
`
const second = `@time
1002.00 3000.00
@cpu
cpu  1100 0 500 8200 600 0 0 0 0 0
cpu0 700 0 200 4000 200 0 0 0 0 0
cpu1 400 0 300 4200 400 0 0 0 0 0
@net
 wlan0: 30000 0 0 0 0 0 0 0 6000 0 0 0 0 0 0 0
docker0: 30000 0 0 0 0 0 0 0 6000 0 0 0 0 0 0 0
@disk
 179 0 mmcblk0 10 0 1000 0 10 0 2008 0 0 0 0
@procs
${stat(1, 'systemd', 0, 10, 5)}
${stat(50, 'nginx', 1, 100, 1000)}
${stat(51, 'nginx', 50, 300, 1000)}
${stat(60, 'other', 1, 500, 100100)}
@io
/proc/50/io:read_bytes: 0
/proc/50/io:write_bytes: 5000
@sockets
ESTAB 0 0 192.168.1.42:22 192.168.1.5:50000 users:(("nginx",pid=50,fd=4),("nginx",pid=51,fd=4))
\t cubic bytes_sent:3000 bytes_received:500
ESTAB 0 0 192.168.1.42:22 [::ffff:192.168.1.6]:50000 users:(("nginx",pid=51,fd=4))
\t cubic bytes_sent:0 bytes_received:200
@end
`
const one = observe(null, first)
const two = observe(one, second)
const pick = (o: Observed, pid: number) => o.processes.find((p) => p.pid === pid)!

describe('one reading', () => {
  test('reads the device', () => {
    expect(one.samples).toEqual([]) // no rates yet, so no point in a chart
    expect(one.memory).toEqual({ total: 1024_000, used: 409_600, cache: 409_600, free: 204_800 })
    expect(one.swap).toEqual({ total: 512_000, used: 102_400 })
    expect(one.clocks).toEqual([1000, 600])
    expect(one.sensors).toEqual([{ name: 'cpu', degrees: 48.3 }, { name: 'rp1_adc', degrees: 51 }])
    expect(one.volumes).toHaveLength(1)
    expect(one.power).toEqual({ weakNow: false, slowNow: false, weakBefore: true, slowBefore: true })
  })

  test('reads processes, their ports, folders and services', () => {
    expect(pick(one, 60)).toMatchObject({
      name: 'python3 server.py', user: 'anna', folder: '/home/anna/my work', service: { name: 'mine.service', ofUser: true }, threads: 3, memory: 4096_000, age: 980,
      ports: [{ number: 68, protocol: 'udp', open: true }, { number: 9000, protocol: 'tcp', open: false }],
    })
    expect(pick(one, 50)).toMatchObject({ name: 'nginx: master process', ports: [{ number: 80, open: true }], service: { name: 'nginx.service', ofUser: false } })
    expect(pick(one, 50).ports).toHaveLength(1)
  })

  test('marks what must not be ended and leaves out its own helpers', () => {
    expect([1, 2, 30, 80, 900, 50].map((pid) => pick(one, pid).kind)).toEqual(['init', 'kernel', 'kernel', 'link', 'link', 'normal'])
    expect(pick(one, 901)).toBeUndefined()
  })
})

describe('two readings', () => {
  test('makes rates', () => {
    expect(two.samples).toHaveLength(1)
    expect(two.samples[0]).toMatchObject({ at: 1002, cpu: 25, cores: [100, 0], down: 10_000, up: 500, read: 0, write: 2048 })
    expect(two.split).toMatchObject({ programs: 25, waiting: 25 })
    expect(two.volumes).toHaveLength(1) // kept from the last time
  })

  test('gives each process its share', () => {
    expect(pick(two, 51)).toMatchObject({ cpu: 100, name: 'nginx: worker process', down: 100, up: 1000 })
    expect(pick(two, 51).past.cpu).toEqual([0, 100])
    expect(pick(two, 50)).toMatchObject({ cpu: 0, write: 2000, up: 0 })
    expect(two.connections.map((c) => [c.peer, c.pid])).toEqual([['192.168.1.5', 51], ['192.168.1.6', 51]])
  })

  test('does not mix up two processes with the same number', () => {
    expect(pick(two, 60)).toMatchObject({ name: 'other', folder: null, service: null, cpu: 250, ports: [] })
  })

  test('starts anew after a break or a restart', () => {
    for (const time of ['5000.00', '3.00']) {
      const later = observe(two, second.replace('1002.00', time))
      expect(later.samples).toEqual([])
      expect(pick(later, 51).cpu).toBe(0)
    }
  })
})

describe('readings for one page', () => {
  /** What the CPU page gets: the files in the words of `head -v`, and nothing about connections, ports and folders. */
  const cpuPage = second.replace('1002.00', '1004.00')
    .replace(/@(io|sockets|names|ports|places|units|df|power)\n(?:(?!@).*\n)*/g, '')
    .replace('@cpu\n', '==> /proc/stat <==\n').replace('@mem\n', 'intr 5 0 0\n\n==> /proc/meminfo <==\n').replace('@net\n', '\n==> /proc/net/dev <==\n').replace('@disk\n', '\n==> /proc/diskstats <==\n')
    .replace(/@procs\n((?:(?!@).*\n)*)/, (_, all: string) => all.trimEnd().split('\n').map((l) => `\n==> /proc/${parseInt(l)}/stat <==\n${l}\n`).join(''))
  const three = observe(two, cpuPage)

  test('reads files that come with their names', () => {
    expect(cpuPage).not.toMatch(/@(cpu|mem|net|disk|procs|sockets)/)
    expect([three.memory, three.cards.map((c) => c.name), three.disks.map((d) => d.name)]).toEqual([two.memory, two.cards.map((c) => c.name), two.disks.map((d) => d.name)])
    expect(three.processes.map((p) => p.pid)).toEqual(two.processes.map((p) => p.pid))
    expect(three.samples).toHaveLength(2)
    expect(three.samples[1]!.cores).toHaveLength(2)
  })

  test('keeps what this page does not get', () => {
    expect(pick(three, 51)).toMatchObject({ name: 'nginx: worker process', down: 100, up: 1000, ports: pick(two, 51).ports })
    expect(pick(three, 50).write).toBe(2000)
    expect([three.connections, three.volumes, three.power]).toEqual([two.connections, two.volumes, two.power])
  })

  test('counts from the last time it read them', () => {
    // Four seconds after the second reading, with 8000 bytes more.
    const four = observe(three, second.replace('1002.00', '1006.00').replace('bytes_sent:3000', 'bytes_sent:11000').replace('write_bytes: 5000', 'write_bytes: 9000'))
    expect(pick(four, 51).up).toBe(2000)
    expect(pick(four, 50).write).toBe(1000)
  })

  test('has no rates at the first look', () => {
    const start = observe(observe(null, first.replace(/@(io|sockets)\n(?:(?!@).*\n)*/g, '')), second)
    expect(pick(start, 51)).toMatchObject({ down: 0, up: 0 })
    expect(pick(start, 50).write).toBe(0)
  })
})

test('finds short names', () => {
  expect(nameOf('/usr/lib/systemd/systemd-journald', 'systemd-journal')).toBe('systemd-journald')
  expect(nameOf('-bash', 'bash')).toBe('bash')
  expect(nameOf('node /srv/app/index.js', 'node')).toBe('node index.js')
  expect(nameOf('sh -c sleep 5', 'sh')).toBe('sh')
  expect(nameOf('', 'kworker')).toBe('kworker')
  expect(nameOf('sshd: /usr/sbin/sshd -D [listener] 0 of 10-100 startups', 'sshd')).toBe('sshd')
  expect(nameOf('nginx: master process /usr/sbin/nginx -g daemon off;', 'nginx')).toBe('nginx: master process')
  expect(nameOf('php-fpm: master process (/etc/php/8.2/fpm/php-fpm.conf)', 'php-fpm')).toBe('php-fpm: master process')
  expect(serviceOf(`/system.slice/docker-${'ab12'.repeat(16)}.scope`)).toEqual({ service: null, container: 'ab12'.repeat(16) })
  expect(serviceOf('/user.slice/user-1000.slice/session-3.scope')).toEqual({ service: null, container: null })
  expect(readPower('')).toBeNull()
  expect(readPower('throttled=0x5')).toEqual({ weakNow: true, slowNow: true, weakBefore: false, slowBefore: false })
})

test('takes the temperature from vcgencmd when the kernel has no sensor file', () => {
  const now = observe(null, first.replace(/48300 cpu-thermal\n51000 rp1_adc/, "temp=44.5'C"))
  expect(now.sensors).toEqual([{ name: 'cpu', degrees: 44.5 }])
})

test('reads the details of a process and where it logs', () => {
  const d = readDetails(`@exe
/usr/bin/perl
@cwd
/home/pi
@args
/usr/bin/perl
/srv/my app.pl

@status
VmHWM:	   2048 kB
VmSwap:	      0 kB
@io
read_bytes: 10
write_bytes: 20
@files
1 /home/pi/out put.txt
2 /home/pi/out put.txt
5 /var/log/app.log
6 /home/pi/data.db
7 /tmp/old.log (deleted)
@links
tcp LISTEN 0 5 0.0.0.0:8080 0.0.0.0:* users:(("perl",pid=5,fd=3))
tcp ESTAB 0 0 10.0.0.2:8080 10.0.0.9:4000 users:(("perl",pid=5,fd=4))
`)
  expect(d).toMatchObject({ program: '/usr/bin/perl', args: ['/usr/bin/perl', '/srv/my app.pl'], memoryPeak: 2048 * 1024, swap: 0, written: 20 })
  expect(d.logs).toEqual(['/home/pi/out put.txt', '/var/log/app.log'])
  expect(d.files).toHaveLength(3)
  expect(d.connections).toEqual(['10.0.0.2:8080 to 10.0.0.9:4000'])
  expect(logSources(pick(one, 50), d).map((s) => s.kind)).toEqual(['file', 'file', 'unit', 'process'])
})

describe('the list', () => {
  const make = (pid: number, parent: number, name: string, cpu: number, more: Partial<Process> = {}): Process => ({ ...pick(one, 50), pid, parent, name, command: name, cpu, memory: 10, ports: [], service: null, folder: null, ...more })
  const list = [make(1, 0, 'init', 0), make(10, 1, 'quiet', 1), make(11, 1, 'web', 2, { ports: [{ number: 80, protocol: 'tcp', address: '', open: true }] }), make(12, 11, 'worker', 30), make(13, 1, 'mid', 20)]
  const order: Order = { column: 'cpu', down: true, tree: false, words: '', closed: new Set() }
  const show = (o: Partial<Order>) => arrange(list, { ...order, ...o }).map((r) => `${'-'.repeat(r.depth)}${r.process.name}`)

  test('sorts', () => {
    expect(show({})).toEqual(['worker', 'mid', 'web', 'quiet', 'init'])
    expect(show({ column: 'name', down: false })).toEqual(['init', 'mid', 'quiet', 'web', 'worker'])
    expect(show({ column: 'ports', down: false })[0]).toBe('web')
    expect(show({ column: 'ports', down: true })[0]).toBe('web') // those without a port stay last
    expect(show({ hold: new Map([[10, 0], [12, 1]]) }).slice(0, 2)).toEqual(['quiet', 'worker'])
  })

  test('nests, and a busy child pulls its branch up', () => {
    expect(show({ tree: true })).toEqual(['init', '-web', '--worker', '-mid', '-quiet'])
    const rows = arrange(list, { ...order, tree: true, closed: new Set([11]) })
    expect(rows.map((r) => r.process.name)).toEqual(['init', 'web', 'mid', 'quiet'])
    expect(rows[1]).toMatchObject({ below: 1, open: false, use: { cpu: 32, memory: 20 } })
  })

  test('searches by name and port, and keeps the way up to a match', () => {
    expect(show({ words: ':80' })).toEqual(['web'])
    const rows = arrange(list, { ...order, tree: true, words: 'WORK', closed: new Set([11]) })
    expect(rows.map((r) => [r.process.name, r.faint])).toEqual([['init', true], ['web', true], ['worker', false]])
  })

  test('takes a branch from the bottom up', () => {
    expect(branch(list, 11).map((p) => p.pid)).toEqual([12, 11])
  })
})
