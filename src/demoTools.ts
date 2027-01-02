/** A made-up system for the pages of Service Manager. It keeps what you change until the page loads again. */
import type { Backend, SshError, Target } from './backend'
import { demoTunnel } from './demoTunnel'
import { demoVpn } from './demoVpn'

const failWith = (kind: SshError['kind'], message: string) => Promise.reject({ kind, message } satisfies SshError)
const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))
const START = Date.now() - 3 * 86_400_000

interface Fake { title: string; state: 'active' | 'inactive' | 'failed'; sub: string; boot: string; pid: number; memory: number; file: string; by?: string; user?: string }
const LIB = '/usr/lib/systemd/system/'
const service = (title: string, memory: number, more: Partial<Fake> = {}): Fake => ({ title, state: 'active', sub: 'running', boot: 'enabled', pid: 300 + memory, memory, file: LIB, ...more })
const off: Partial<Fake> = { state: 'inactive', sub: 'dead', pid: 0, memory: 0, boot: 'disabled' }

interface FakeTask { title: string; user: string; script: string; when: string; net: boolean; on: boolean; ranAt: number | null; ok: boolean; running: boolean }

export function demoTools(passwordGiven: () => boolean, opened: (folder: string) => void = () => {}): Pick<Backend, 'tool' | 'watchTool' | 'saveText' | 'macKeys'> & { stop(watch: number): boolean } {
  const units = new Map<string, Fake>(Object.entries({
    'avahi-daemon': service('Avahi mDNS/DNS-SD Stack', 3),
    bluetooth: service('Bluetooth service', 4),
    cron: service('Regular background program processing daemon', 2),
    'cups-browsed': service('Make remote CUPS printers available locally', 0, { state: 'failed', sub: 'failed', pid: 0 }),
    dbus: service('D-Bus System Message Bus', 4, { boot: 'static' }),
    'getty@tty1': service('Getty on tty1', 1),
    'garden-camera': service('Garden camera', 38, { file: '/etc/systemd/system/', user: 'pi' }),
    'keyboard-setup': service('Set the console keyboard layout', 0, { sub: 'exited', pid: 0 }),
    logrotate: service('Rotate log files', 0, { ...off, boot: 'static', by: 'logrotate.timer' }),
    NetworkManager: service('Network Manager', 17),
    'nfs-server': service('NFS server and services', 0, off),
    ssh: service('OpenBSD Secure Shell server', 7),
    stoker: service('Stoker, runs apps', 1, { file: '/etc/systemd/system/' }),
    'systemd-journald': service('Journal Service', 14, { boot: 'static' }),
    'systemd-logind': service('User Login Management', 6, { boot: 'static' }),
    'systemd-timesyncd': service('Network Time Synchronization', 5),
    'systemd-udevd': service('Rule-based Manager for Device Events and Files', 9, { boot: 'static' }),
    triggerhappy: service('Triggerhappy global hotkey daemon', 1),
    'unattended-upgrades': service('Unattended Upgrades Shutdown', 11),
    wpa_supplicant: service('WPA supplicant', 6),
  }))
  const tasks = new Map<string, FakeTask>([
    ['job-photo-copy', { title: 'Copy the photos', user: 'pi', script: '#!/bin/sh\nrsync -a ~/photos/ /mnt/disk/photos/\n', when: '*-*-* 03:30:00', net: false, on: true, ranAt: Date.now() - 7 * 3_600_000, ok: true, running: false }],
    ['job-check-heat', { title: 'Check the temperature', user: 'pi', script: '#!/bin/sh\nvcgencmd measure_temp >> ~/heat.txt\n', when: '*-*-* 00/2:15:00', net: false, on: true, ranAt: Date.now() - 1_500_000, ok: true, running: false }],
    ['job-water', { title: 'Water the garden', user: 'pi', script: '#!/bin/sh\n~/garden/water 90\n', when: 'Mon,Wed,Sat *-*-* 19:00:00', net: false, on: true, ranAt: Date.now() - 16 * 3_600_000, ok: false, running: false }],
    ['startup-lights', { title: 'Turn the lights on', user: 'pi', script: '#!/bin/sh\n~/lights on\n', when: '', net: false, on: true, ranAt: START, ok: true, running: false }],
    ['startup-report', { title: 'Send my address', user: 'pi', script: '#!/bin/sh\nhostname -I | mail -s "I am up" me@example.com\n', when: '', net: true, on: true, ranAt: START, ok: false, running: false }],
  ])
  const timers = new Map([
    ['apt-daily.timer', { title: 'Daily apt download activities', when: 'OnCalendar=*-*-* 06,18:00:00', next: 5, on: true, starts: 'apt-daily.service' }],
    ['logrotate.timer', { title: 'Daily rotation of log files', when: 'OnCalendar=*-*-* 00:00:00', next: 11, on: true, starts: 'logrotate.service' }],
    ['fstrim.timer', { title: 'Discard unused filesystem blocks once a week', when: 'OnCalendar=Mon *-*-* 00:00:00', next: 60, on: true, starts: 'fstrim.service' }],
    ['systemd-tmpfiles-clean.timer', { title: 'Daily Cleanup of Temporary Directories', when: 'OnUnitActiveUSec=1d', next: 9, on: true, starts: 'systemd-tmpfiles-clean.service' }],
  ])
  // ?https=none leaves Tailscale out, =ask has a network that does not allow https yet.
  const how = new URLSearchParams(location.search).get('https')
  const safe = new Map([[443, 3000]])
  const certs: Record<string, number> = { 'garden.example.org': 12, 'photos.example.org': 71 }
  const safeText = (root: boolean) => {
    const day = (n: number) => new Date(Date.now() + n * 86_400_000 + 3_600_000).toUTCString()
    const cert = (path: string, name: string, by: string, left: number, whole: number) => `@cert ${path}\nsubject=CN = ${name}\nissuer=${by}\nnotAfter=${day(left)}\nnotBefore=${day(left - whole)}\n    DNS:${name}`
    const web = Object.fromEntries([...safe].map(([port, to]) => [`pi-zero-2.tail1234.ts.net:${port}`, { Handlers: { '/': { Proxy: `http://127.0.0.1:${to}` } } }]))
    return [
      '@tailscale', ...(how === 'none' ? [] : [JSON.stringify({ BackendState: 'Running', Self: { DNSName: 'pi-zero-2.tail1234.ts.net.' } }), '@serve', JSON.stringify({ Web: web })]),
      '@ports', 22, 80, 3000, 9001, '@tools', 'certbot', 'openssl',
      ...(root ? Object.entries(certs).map(([name, left]) => cert(`/etc/letsencrypt/live/${name}/fullchain.pem`, name, "C = US, O = Let's Encrypt, CN = R11", left, 90)) : ['@hidden', '/etc/letsencrypt']),
      cert('/etc/nginx/attic.pem', 'attic.home', 'CN = attic.home', 610, 730),
    ].join('\n')
  }
  let kept = true
  let size = 131.3
  const since = () => (Date.now() - START) / 1000
  const mono = (at: number) => Math.round((at - START) * 1000)
  const isRoot = (on: Target) => on.as === 'root'
  const needsRoot = (on: Target): [SshError['kind'], string] | null => (!isRoot(on) ? ['denied', 'Only an administrator may do this'] : !passwordGiven() ? ['needsPassword', 'The device asks for your password first'] : null)

  /** Rough, but enough to look right: the next time a calendar text comes up. */
  const nextOf = (when: string) => {
    const now = new Date()
    const at = new Date(now)
    const every = / 00\/(\d+):(\d\d):00$/.exec(when)
    if (every) {
      at.setMinutes(Number(every[2]), 0, 0)
      while (at <= now || at.getHours() % Number(every[1])) at.setHours(at.getHours() + 1)
      return at.getTime()
    }
    const minutes = /\*:00\/(\d+):00$/.exec(when)
    if (minutes) return Math.ceil(now.getTime() / 60_000 / Number(minutes[1])) * Number(minutes[1]) * 60_000
    const [h = 0, m = 0] = (/ (\d\d):(\d\d):00$/.exec(when)?.slice(1) ?? []).map(Number)
    at.setHours(h, m, 0, 0)
    const days = /^([A-Z][A-Za-z,.]+) /.exec(when)?.[1]?.split(',')
    const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
    for (let i = 0; i < 40 && (at <= now || (days && !days.includes(names[at.getDay()]!))); i++) at.setDate(at.getDate() + 1)
    return at.getTime()
  }

  const block = (o: Record<string, string | number>) => Object.entries(o).map(([k, v]) => `${k}=${v}`).join('\n')
  const unitText = () => `@up ${since()}\n@units\n${[...units].map(([name, u], i) => block({
    Type: 'simple', MainPID: u.pid, Result: u.state === 'failed' ? 'exit-code' : 'success', ExecMainStatus: u.state === 'failed' ? 1 : 0, NRestarts: 0,
    MemoryCurrent: u.memory ? u.memory * 1024 * 1024 + i * 40_000 : '[not set]', User: u.user ?? '', Id: `${name}.service`, TriggeredBy: u.by ?? '', Description: u.title, LoadState: 'loaded',
    ActiveState: u.state, SubState: u.sub, FragmentPath: `${u.file}${name}.service`, UnitFileState: u.boot, ActiveEnterTimestampMonotonic: u.state === 'active' ? 4_000_000 + i * 700_000 : 0,
  })).join('\n\n')}\n\n@files\n`
  const taskText = () => {
    const own = [...tasks].filter(([, t]) => t.when)
    const next = [...own.map(([id, t]) => ({ unit: `pi-remote-${id}.timer`, next: t.on ? nextOf(t.when) * 1000 : null, last: t.ranAt ? t.ranAt * 1000 : 0 })), ...[...timers].map(([unit, t]) => ({ unit, next: t.on ? (Date.now() + t.next * 3_600_000) * 1000 : null, last: (Date.now() - 5 * 3_600_000) * 1000 }))]
    const all = [
      ...own.map(([id, t]) => block({ Id: `pi-remote-${id}.timer`, UnitFileState: t.on ? 'enabled' : 'disabled', TimersCalendar: `{ OnCalendar=${t.when} ; next_elapse=x }` })),
      ...[...timers].map(([Id, t]) => block({ Id, Description: t.title, Unit: t.starts, ActiveState: t.on ? 'active' : 'inactive', [t.when.startsWith('OnC') ? 'TimersCalendar' : 'TimersMonotonic']: `{ ${t.when} ; next_elapse=x }` })),
    ]
    const mine = [...tasks].map(([id, t]) => block({
      Id: `pi-remote-${id}.service`, Description: t.title, UnitFileState: t.on ? 'enabled' : 'disabled', ActiveState: t.running ? 'active' : 'inactive', Result: t.ok ? 'success' : 'exit-code', ExecMainStatus: t.ok ? 0 : 1,
      ExecMainStartTimestampMonotonic: t.ranAt ? Math.max(1, mono(t.ranAt)) : 0, User: t.user, After: t.net ? 'network-online.target basic.target' : 'basic.target',
    }))
    return `@up ${since()}\n@next\n${JSON.stringify(next)}\n@timers\n${all.join('\n\n')}\n\n@tasks\n${mine.join('\n\n')}\n`
  }

  // ---- logs
  const SAYS: [string, number, string[]][] = [
    ['ssh', 6, ['Accepted publickey for pi from 192.168.1.5 port 50212', 'Connection closed by 192.168.1.5 port 50212']],
    ['garden-camera', 6, ['Picture 2841 saved', 'Motion at the gate', 'Sent the picture to the phone']],
    ['garden-camera', 4, ['The light is low, using a longer exposure']],
    ['NetworkManager', 6, ['<info> device (wlan0): signal 71%', '<info> dhcp4 (wlan0): lease renewed']],
    ['kernel', 4, ['Under-voltage detected! (0x00050005)', 'usb 1-1.2: reset high-speed USB device number 4']],
    ['kernel', 6, ['Voltage normalised (0x00000000)', 'brcmfmac: power management disabled']],
    ['cups-browsed', 3, ['Failed to connect to the printer: No route to host']],
    ['CRON', 6, ['(pi) CMD (/home/pi/check-temp.sh)']],
    ['systemd', 6, ['Started logrotate.service - Rotate log files.', 'logrotate.service: Deactivated successfully.']],
    ['ssh', 3, ['error: maximum authentication attempts exceeded for root from 45.12.7.9 port 41022']],
    ['stoker', 7, ['tick']],
  ]
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  let count = 0
  const said = (at: number) => {
    const [from, level, texts] = SAYS[Math.floor(random() ** 1.3 * SAYS.length)]!
    return { at, from, level, text: texts[Math.floor(random() * texts.length)]!, id: `c${count++}` }
  }
  const past = Array.from({ length: 700 }, (_, i) => said(Date.now() - (700 - i) * 97_000 - Math.floor(random() * 80_000))).sort((a, b) => a.at - b.at)
  const pick = (a: string[]) => {
    const [n, unit, level, from, , , kernel, words] = a as [string, string, string, string, string, string, string, string]
    const find = words.replaceAll('\\', '').toLowerCase()
    const hours = /^-(\d+)h$/.exec(from)
    const after = hours ? Date.now() - Number(hours[1]) * 3_600_000 : from ? Date.parse(from.replace(' ', 'T')) || 0 : 0
    const fits = (l: ReturnType<typeof said>) => (!unit || `${l.from === 'CRON' ? 'cron' : l.from}.service` === unit) && (!level || l.level <= Number(level)) && (kernel !== 'yes' || l.from === 'kernel') && l.text.toLowerCase().includes(find) && l.at >= after
    return { n: Number(n), fits }
  }
  const lines = (all: ReturnType<typeof said>[]) => all.map((l) => JSON.stringify({ __CURSOR: l.id, __REALTIME_TIMESTAMP: String(Math.round(l.at * 1000)), PRIORITY: String(l.level), _SYSTEMD_UNIT: l.from === 'kernel' ? undefined : `${l.from}.service`, SYSLOG_IDENTIFIER: l.from, _PID: l.from === 'kernel' ? undefined : '812', MESSAGE: l.text })).join('\n') + '\n'
  const watches = new Map<number, () => void>()

  // ---- disks, in sectors of 512 bytes
  const G = 2_000_000
  interface FakePart { n: number; start: number; length: number; type: string | null; label: string; mount: string | null; always: boolean; used: number }
  const stick: FakePart[] = [
    { n: 1, start: 2048, length: 390_625 * 2048, type: 'ext4', label: 'photos', mount: '/mnt/disk', always: true, used: 298e9 },
    { n: 2, start: 2048 + 390_625 * 2048, length: 29_297 * 2048, type: 'exfat', label: 'BACKUP', mount: null, always: false, used: 0 },
  ]
  /** Fresh from the shop. */
  const fresh: FakePart[] = []
  const DRIVES: Record<string, { parts: FakePart[]; length: number; more: object }> = {
    sda: { parts: stick, length: 1_000_215_216, more: { pttype: 'gpt', tran: 'usb', rm: false, rota: false, vendor: 'Samsung', model: 'Portable SSD T7' } },
    sdb: { parts: fresh, length: 7_814_037_168, more: { pttype: null, tran: 'usb', rm: false, rota: true, vendor: 'WD', model: 'Elements 4TB' } },
  }
  const plugged = new Set(Object.keys(DRIVES))
  const card = { root: 15 * G }
  const kidsOf = (disk: string, parts: FakePart[], cut: string) => parts.map((p) => ({ name: `${disk}${cut}${p.n}`, size: p.length * 512, type: 'part', fstype: p.type, mountpoint: p.mount, label: p.label, uuid: `${disk}-${p.n}-${p.label}` }))
  const diskText = () => {
    const own: FakePart[] = [
      { n: 1, start: 8192, length: 1_048_576, type: 'vfat', label: 'bootfs', mount: '/boot/firmware', always: true, used: 78e6 },
      { n: 2, start: 1_056_768, length: card.root, type: 'ext4', label: 'rootfs', mount: '/', always: true, used: 11.4e9 },
    ]
    const all: [string, FakePart[], number, object][] = [['mmcblk0', own, 62_333_952, { pttype: 'dos', tran: null, rm: false }], ...[...plugged].map((name): [string, FakePart[], number, object] => [name, DRIVES[name]!.parts, DRIVES[name]!.length, { ...DRIVES[name]!.more, ...(DRIVES[name]!.parts.length ? { pttype: 'gpt' } : {}) }])]
    const cut = (d: string) => (d.startsWith('sd') ? '' : 'p')
    return `@disks\n${JSON.stringify({ blockdevices: all.map(([name, parts, length, more]) => ({ name, size: length * 512, type: 'disk', ro: false, ...more, children: kidsOf(name, parts, cut(name)) })) })}\n@places\n${all.flatMap(([name, parts, length]) => [`${name} 0 ${length} 0 1`, ...parts.map((p) => `${name}${cut(name)}${p.n} ${p.start} ${p.length} ${p.n} 1`)]).join('\n')}\n@system\nmmcblk0\n@always\n${all.flatMap(([name, parts]) => parts.filter((p) => p.always).map((p) => `UUID=${name}-${p.n}-${p.label} ${p.mount} x`)).join('\n')}\n@df\n${all.flatMap(([name, parts]) => parts.filter((p) => p.mount).map((p) => `/dev/${name}${cut(name)}${p.n} ${p.length * 512} ${p.used} 0 1% ${p.mount}`)).join('\n')}\n@tools\nmkfs.ext4\nmkfs.exfat\nmkfs.vfat\nsfdisk\nwipefs\nresize2fs\napt-get\n${smart ? 'smartctl\n' : ''}@worn\nmmcblk0 0x02 0x01 0x01\n`
  }
  let smart = !new URLSearchParams(location.search).has('nosmart')
  const healthText = () => [...plugged].map((name) => `@disk ${name} 1\n${JSON.stringify(name === 'sda'
    ? { smart_status: { passed: true }, temperature: { current: 41 }, power_on_time: { hours: 5210 }, nvme_smart_health_information_log: { critical_warning: 0, percentage_used: 6, media_errors: 0 } }
    : { smart_status: { passed: true }, temperature: { current: 33 }, power_on_time: { hours: 3 }, ata_smart_attributes: { table: [] } })}\n`).join('')

  // ---- folders that others at home can open
  let samba: 'on' | 'missing' = new URLSearchParams(location.search).has('nosamba') ? 'missing' : 'on'
  const shared: { name: string; folder: string; change: boolean; guests: boolean; people: string }[] = samba === 'on' ? [{ name: 'Photos', folder: '/mnt/disk', change: true, guests: false, people: 'pi anna' }] : []
  const signins = new Set(samba === 'on' ? ['pi', 'anna'] : [])
  const shareText = () => `@own pi-zero\n@way 192.168.1.20\n@local yes\n@samba ${samba}\n@ours\n${shared.map((s) => `[${s.name}]\npath = ${s.folder}\n${s.guests ? 'guest ok = yes' : `guest ok = no\nvalid users = ${s.people}`}\nread only = ${s.change ? 'no' : 'yes'}\n`).join('')}@away\n@all\n[global]\n@end\n`

  // ---- hardware
  const ways: Record<string, [string, string]> = { i2c: ['on', 'on'], spi: ['off', 'off'], onewire: ['on', 'on'], serial: ['on', 'on'], console: ['off', 'off'], camera: ['on', 'on'] }
  const board = new Map(Array.from({ length: 28 }, (_, n) => [n, { f: n === 17 || n === 27 ? 'op' : 'ip', pull: n < 9 ? 'pu' : 'pd', high: n < 9 || n === 17 }] as [number, { f: string; pull: string; high: boolean }]))
  const pinText = () => `@used\n${ways.onewire![1] === 'on' ? 'line 4: "GPIO4" input consumer="onewire@0"' : ''}\n@pins\n${[...board].map(([n, p]) => {
    const job = ways.i2c![1] === 'on' && (n === 2 || n === 3) ? ['a0', n === 2 ? 'SDA1' : 'SCL1'] : ways.serial![1] === 'on' && (n === 14 || n === 15) ? ['a5', n === 14 ? 'TXD1' : 'RXD1'] : ways.spi![1] === 'on' && n >= 7 && n <= 11 ? ['a0', 'SPI0'] : null
    return `${n}: ${job?.[0] ?? p.f} ${p.f === 'op' && !job ? (p.high ? 'dh' : 'dl') : '  '} ${p.pull} | ${p.high || job ? 'hi' : 'lo'} // GPIO${n} = ${job?.[1] ?? 'x'}`
  }).join('\n')}\n@end\n`

  // ---- SSH
  const MAC = { line: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl MacBook', print: 'SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU' }
  const ssh = {
    active: 'active', boot: 'enabled', port: '22', passwords: 'yes', root: 'without-password', marks: 'ef cs1',
    keys: [['SHA256:HGJV2K3wd9YSPd5JFxwvBEBrtGs4oZX7z3NBc7b7Cvk', 'phone', 'ED25519', '256'], ['SHA256:nThbg6kXUpJWGl7E1IGOCspRomTxdCARLviKw6E5SY8', 'backup@attic', 'RSA', '3072']],
    others: { anna: [], root: [] } as Record<string, string[][]>,
    out: new Set<string>(),
  }
  const knocks = Array.from({ length: 46 }, (_, i) => [Date.now() / 1000 - 5000 * i - 700, i % 3 ? '45.12.7.9' : i % 2 ? '193.32.162.40' : '80.94.95.112', ['root', 'admin', 'oracle', 'test', 'ubuntu'][i % 5]!] as const)
  const sshKeys = (all: string[][]) => all.map(([print, name, kind, bits]) => `\n${bits} ${print} ${name} (${kind})`).join('')
  const sshText = (root: boolean) => `@state\nme=pi\nfrom=192.168.1.5\nactive=${ssh.active}\nboot=${ssh.boot}\nsocket=inactive\n@effective\nport ${ssh.port}\npermitrootlogin ${ssh.root}\npasswordauthentication ${ssh.passwords}\nipqos ${ssh.marks}${[...ssh.out].map((n) => `\ndenyusers ${n}`).join('')}\n@people\nuser pi yes P${sshKeys(ssh.keys)}${Object.entries(ssh.others).map(([n, keys]) => `\nuser ${n} ${root ? `yes ${n === 'root' ? 'L' : 'P'}${sshKeys(keys)}` : 'no '}`).join('')}\n@signins\n${[
    ...knocks.toReversed().map(([at, from, user]) => `${at.toFixed(6)} pi sshd[1]: Failed password for ${user === 'root' ? '' : 'invalid user '}${user} from ${from} port 41022 ssh2`),
    `${(Date.now() / 1000 - 7400).toFixed(6)} pi sshd[1]: Accepted publickey for pi from 192.168.1.23 port 50100 ssh2: ED25519 ${ssh.keys[0]?.[0]}`,
    `${(Date.now() / 1000 - 180).toFixed(6)} pi sshd[1]: Accepted ${ssh.keys.some((k) => k[0] === MAC.print) ? `publickey for pi from 192.168.1.5 port 50212 ssh2: ED25519 ${MAC.print}` : 'password for pi from 192.168.1.5 port 50212 ssh2'}`,
  ].join('\n')}\n`

  const vpn = demoVpn(needsRoot)
  const tunnel = demoTunnel(needsRoot)

  const tool: Backend['tool'] = async (on, name, args, input) => {
    await wait(140)
    const no = needsRoot(on)
    const [a = '', b = '', c = '', d = '', e = '', f = ''] = args
    switch (name) {
      case 'port-holder': case 'pulse': case 'names-facts': case 'names-near': case 'name-ask': case 'name-set': case 'host-name': case 'domain-look': return '' // demo.ts answers these
      case 'units': return unitText()
      case 'tasks': return taskText()
      case 'boot': return '@time\nStartup finished in 3.512s (kernel) + 21.480s (userspace) \n@blame\n8.120s NetworkManager-wait-online.service\n4.302s apt-daily.service\n2.950s dev-mmcblk0p2.device\n1.733s stoker.service\n1.204s bluetooth.service\n 912ms ssh.service\n@rc\n'
      case 'unit-file': return `# ${units.get(a.slice(0, -8))?.file ?? LIB}${a}\n[Unit]\nDescription=${units.get(a.slice(0, -8))?.title}\n\n[Service]\nExecStart=/usr/bin/${a.slice(0, -8)}\nRestart=on-failure\n\n[Install]\nWantedBy=multi-user.target\n`
      case 'unit': {
        if (no) return failWith(...no)
        const u = units.get(b.slice(0, -8))!
        await wait(500)
        if (['ssh', 'NetworkManager', 'wpa_supplicant', 'dbus'].includes(b.slice(0, -8)) && (a === 'stop' || a === 'kill')) {
          await wait(1500)
          return failWith('unreachable', 'This Mac could no longer reach the Pi, so the Pi took the change back.')
        }
        if (a === 'on' || a === 'off') u.boot = a === 'on' ? 'enabled' : 'disabled'
        else if (a === 'stop' || a === 'kill') Object.assign(u, { state: 'inactive', sub: 'dead', pid: 0, memory: 0 })
        else if (b.startsWith('cups')) return failWith('other', 'Job for cups-browsed.service failed. Its log ends with: Failed to connect to the printer: No route to host')
        else Object.assign(u, { state: 'active', sub: 'running', pid: 4000 + count++, memory: u.memory || 6 })
        return ''
      }
      case 'task-text': return tasks.get(a)?.script ?? failWith('other', 'It is no longer on the device')
      case 'task-save': {
        if (no) return failWith(...no)
        const old = tasks.get(a)
        tasks.set(a, { title: b, user: c, when: d, net: e === 'yes', script: input?.startsWith('#!') ? input : `#!/bin/sh\n${input}`, on: f === 'yes' || !!old?.on, ranAt: old?.ranAt ?? null, ok: old?.ok ?? true, running: false })
        return ''
      }
      case 'task': {
        if (no) return failWith(...no)
        const t = tasks.get(b)!
        if (a === 'delete') tasks.delete(b)
        else if (a === 'on' || a === 'off') t.on = a === 'on'
        else if (a === 'stop') t.running = false
        else {
          Object.assign(t, { running: true, ranAt: Date.now(), ok: true })
          setTimeout(() => (t.running = false), 6000)
        }
        return ''
      }
      case 'timer':
        if (no) return failWith(...no)
        if (a !== 'run') timers.get(b)!.on = a === 'on'
        return ''
      case 'cron': case 'cron-check': return failWith('other', 'demo.ts answers this')
      case 'journal': {
        const { n, fits } = pick(args)
        return lines(past.filter(fits).slice(-n))
      }
      case 'journal-facts':
        return `@all\nyes\n@boots\n-1 ${'a'.repeat(32)} Mon 2026-12-21 08:12:10 UTC—Thu 2026-12-24 07:55:01 UTC\n 0 ${'b'.repeat(32)} Thu 2026-12-24 07:55:40 UTC—Sun 2026-12-27 09:00:00 UTC\n@usage\nArchived and active journals take up ${size}M in the file system.\n@kept\n${kept ? 'yes' : ''}\n@units\n${[...units.keys()].map((u) => `${u}.service`).join('\n')}\n`
      case 'disk-facts': return diskText()
      case 'disk': {
        if (no) return failWith(...no)
        const drive = DRIVES[b.slice(0, 3)] ?? DRIVES.sda!
        const parts = drive.parts
        const p = parts.find((x) => b === `${b.slice(0, 3)}${x.n}`)
        await wait(['format', 'erase', 'setup', 'grow', 'add'].includes(a) ? 1700 : 500)
        const made = (n: number, start: number, length: number): FakePart => {
          opened(`/mnt/${e}`)
          return { n, start, length, type: d, label: e, mount: `/mnt/${e}`, always: a === 'setup', used: 3e7 }
        }
        if (a === 'erase' || a === 'setup') parts.splice(0, parts.length, made(1, 2048, drive.length - 4096))
        else if (a === 'add') parts.push(made(Math.max(0, ...parts.map((x) => x.n)) + 1, Number(args[6]), Number(args[7])))
        else if (a === 'eject') plugged.delete(b)
        else if (a === 'grow' && !p) card.root = 62_333_952 - 1_056_768
        else if (p && a === 'delete') parts.splice(parts.indexOf(p), 1)
        else if (p && a === 'format') parts[parts.indexOf(p)] = made(p.n, p.start, p.length)
        else if (p && a === 'grow') p.length = (parts.filter((x) => x.start > p.start).sort((x, y) => x.start - y.start)[0]?.start ?? drive.length - 34) - p.start
        else if (p) Object.assign(p, a === 'mount' ? { mount: `/mnt/${p.label}` } : a === 'unmount' ? { mount: null } : a === 'rename' ? { label: e } : { always: a === 'auto' })
        return ''
      }
      case 'disk-health':
        if (no) return failWith(...no)
        await wait(a === 'install' ? 1800 : 500)
        if (a === 'install') smart = true
        return healthText()
      case 'share-facts': return shareText()
      case 'share':
        if (no) return failWith(...no)
        await wait(2500)
        samba = 'on'
        return ''
      case 'share-people': return no ? failWith(...no) : [...signins].join('\n')
      case 'share-person':
        if (no) return failWith(...no)
        signins.add(b)
        return ''
      case 'share-set': {
        if (no) return failWith(...no)
        await wait(700)
        const now = { name: c, folder: d, change: e === 'yes', guests: f === 'yes', people: args[6] ?? '' }
        const at = shared.findIndex((s) => s.name === b)
        if (shared.some((s, i) => i !== at && s.name.toLowerCase() === c.toLowerCase())) return failWith('other', '\u000esaid.shareNameTaken\u001fname=' + c + '\u000f')
        shared.splice(at < 0 ? shared.length : at, at < 0 ? 0 : 1, now)
        return ''
      }
      case 'share-remove':
        if (no) return failWith(...no)
        shared.splice(shared.findIndex((s) => s.name === b), 1)
        return ''
      case 'hw-facts': return `@state\ntool=yes\npins=yes\n@ways\n${Object.entries(ways).map(([k, v]) => `${k} ${v.join(' ')}`).join('\n')}\n@found\nonewire 28-3c01d607a1b2\nonewire 28-3c01d6075f10\n`
      case 'hw-set':
        if (no) return failWith(...no)
        await wait(700)
        ways[a] = [b, a === 'i2c' || a === 'spi' ? b : ways[a]![1]]
        return ''
      case 'pins': return pinText()
      case 'pin-set': {
        const p = board.get(Number(a))!
        if (b === 'out') Object.assign(p, { f: 'op', high: c === 'high' })
        else Object.assign(p, { f: 'ip', pull: c === 'up' ? 'pu' : c === 'down' ? 'pd' : 'pn', high: c === 'up' })
        return ''
      }
      case 'ssh-facts': return sshText(isRoot(on))
      case 'ssh-user':
        if (no) return failWith(...no)
        await wait(1500)
        if (a === 'deny') ssh.out.add(b)
        else ssh.out.delete(b)
        return ''
      case 'ssh-set':
      case 'ssh-marks':
      case 'ssh-port':
        if (no) return failWith(...no)
        await wait(1800)
        if (a === 'port') ssh.port = b
        else if (a === 'marks') ssh.marks = b === 'off' ? 'cs0 cs0' : 'ef cs1'
        else if (a === 'root') ssh.root = b === 'key' ? 'without-password' : b
        else ssh.passwords = b
        return ''
      case 'ssh-power':
        if (no) return failWith(...no)
        await wait(600)
        ssh.active = a === 'on' ? 'active' : 'inactive'
        if (a !== 'pause') ssh.boot = a === 'on' ? 'enabled' : 'disabled'
        return ''
      case 'ssh-key': {
        const [kind = '', data = '', ...name] = (input ?? '').trim().split(' ')
        if (!/^(ssh|ecdsa|sk)-/.test(kind)) return failWith('other', 'This is not a public key. It starts with ssh-ed25519 or ssh-rsa')
        if (data.length < 60) return failWith('other', 'This key is not complete. Copy the whole line')
        const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data)))
        const print = (input ?? '').trim() === MAC.line ? MAC.print : `SHA256:${btoa(String.fromCharCode(...hash)).replace(/=+$/, '')}`
        const mine = on.as ? (ssh.others[on.as] ??= []) : ssh.keys
        if (mine.some((k) => k[0] === print)) return failWith('other', 'This key is on the list already')
        mine.push([print, name.join(' ') || 'no comment', kind.includes('rsa') ? 'RSA' : 'ED25519', kind.includes('rsa') ? '3072' : '256'])
        return ''
      }
      case 'ssh-key-remove':
        if (on.as) ssh.others[on.as] = (ssh.others[on.as] ?? []).filter((k) => k[0] !== b)
        else ssh.keys = ssh.keys.filter((k) => k[0] !== b)
        return ''
      case 'vpn-facts': case 'vpn': case 'vpn-add': case 'vpn-remove': case 'vpn-signin': return vpn(on, name, args, input)
      case 'tunnel-facts': case 'tunnel-install': case 'tunnel-signin': case 'tunnel-look': case 'tunnel-add': case 'tunnel': case 'tunnel-remove': case 'tunnel-check': case 'tunnel-count': case 'tunnel-traffic': case 'tunnel-speed': return tunnel(on, name, args, input)
      case 'wifi-off': return '' // see demoPeople.ts
      case 'https-facts': return safeText(isRoot(on))
      case 'https':
        if (no) return failWith(...no)
        await wait(1100)
        if (a === 'on' && how === 'ask') return failWith('other', 'Your Tailscale network has to allow HTTPS first. Open https://login.tailscale.com/f/serve?node=demo and try again')
        if (a === 'on') safe.set(Number(b), Number(c))
        else safe.delete(Number(b))
        return ''
      case 'cert-renew':
        if (no) return failWith(...no)
        await wait(1800)
        certs[a] = 90
        return ''
      case 'journal-do':
        if (no) return failWith(...no)
        if (a === 'shrink') size = Math.min(size, parseInt(b))
        else kept = a === 'keep'
        return ''
    }
  }

  return {
    tool,
    watchTool: (_on, watch, name, args, onText) => new Promise((_, fail) => {
      if (name === 'pins') {
        let last = ''
        let round = 0
        const look = () => {
          // A sensor for motion on one of them.
          if (round++ % 4 === 3) board.get(22)!.high = !board.get(22)!.high
          const text = pinText()
          if (text !== last) onText((last = text))
        }
        look()
        const timer = setInterval(look, 1000)
        watches.set(watch, () => {
          clearInterval(timer)
          fail({ kind: 'stopped', message: '' })
        })
        return
      }
      const { n, fits } = pick(args)
      setTimeout(() => onText(lines(past.filter(fits).slice(-n))), 150)
      const timer = setInterval(() => {
        const l = said(Date.now())
        past.push(l)
        if (fits(l)) onText(lines([l]))
      }, 1400)
      watches.set(watch, () => {
        clearInterval(timer)
        fail({ kind: 'stopped', message: '' })
      })
    }),
    macKeys: async () => {
      await wait(500)
      return { keys: [MAC], works: ssh.keys.some((k) => k[0] === MAC.print) }
    },
    saveText: async (name) => `/Users/me/Downloads/${name}`,
    stop: (watch) => {
      const end = watches.get(watch)
      end?.()
      return watches.delete(watch)
    },
  }
}
