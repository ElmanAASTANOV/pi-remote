/**
 * Made-up answers for `pnpm dev:demo`, to work on the screens in a browser without a device.
 * ?fail=<kind> makes reading fail, ?saved starts with a saved copy, ?slow takes 3 seconds,
 * ?open=<device> connects at once, as the website does,
 * ?ping=<ms> makes each answer take that long, as on a slow line,
 * ?stoker starts with Stoker on the device (?stoker=old with an older one),
 * ?bluetooth=off starts with Bluetooth off, =none, =disabled, =program or =stopped without it,
 * ?speed=hangs gives a processor that does not take a new speed, =fails one that miscounts then, =hot or =hand one that must not get one,
 * ?firewall=on starts with the firewall on, =home without Tailscale, =ufw with another one in charge, =fails refuses new rules,
 * ?apps=none has no app from the Store yet, =old an older Tasks, ?store=offline can't reach the Store,
 * ?vpn=none has no VPN, =on starts connected, =cut cuts the Mac off, =via comes in over Tailscale, =signin has to sign in there, =silent gets no answer,
 * ?tunnel=on has apps on the internet through Cloudflare, =lost has no internet, and more in demoTunnel.ts,
 * ?macbuttons leaves room for the Mac's window buttons, which the website draws,
 * ?clock=wrong gives the device a clock that is late and set by hand,
 * ?wallpaper=<id> starts with that wallpaper on an empty desktop,
 * ?busy=<how> is what a living wallpaper shows: =rest, =download, =backup, =cpu (lava, waves or an alarm come after 30 seconds), =gpu, =memory or =all,
 * ?disk=nvme, =ssd or =hdd has another kind of disk than a memory card, and ?cable a cable instead of Wi-Fi,
 * ?login makes the device want a password to sign in, ?password one for sudo (both are "raspberry"), ?model=<name> gives it another model (empty for a PC).
 */
import type { Backend, Device, DragEvent, Entry, Look, Snapshot, SshError, Target, TrashItem } from './backend'
import { demoBluetooth } from './demoBluetooth'
import { demoFirewall } from './demoFirewall'
import { demoNames } from './demoNames'
import { demoMonitor } from './demoMonitor'
import { demoPeople } from './demoPeople'
import { demoBackups } from './demoBackup'
import { demoServices } from './demoServices'
import { demoPulse } from './demoPulse'
import { demoSpeed } from './demoSpeed'
import { demoStore } from './demoStore'
import { demoTools } from './demoTools'
import { demoTime } from './demoTime'
import { NAMED } from './probe/cron'
import made from './probe/fixtures/made-up-zero2.txt?raw'

const query = new URLSearchParams(location.search)
const more = made
  .replace('30015896 6114320  22607016      22% /', '30015896 11114320 17607016 39% /') // the same as in demoMonitor.ts
  .replace('"mountpoint": "[SWAP]", "model": null, "ro": false}]}', '"mountpoint": "[SWAP]", "model": null, "ro": false}, {"name": "sda", "size": 512110190592, "type": "disk", "model": "Portable SSD T7", "vendor": "Samsung", "tran": "usb", "rota": false, "rm": false, "ro": false, "children": [{"name": "sda1", "size": 400000000000, "type": "part", "fstype": "ext4", "label": "photos", "mountpoint": "/mnt/disk"}, {"name": "sda2", "size": 60000000000, "type": "part", "fstype": "exfat", "label": "BACKUP", "mountpoint": null}]}, {"name": "sdb", "size": 4000787030016, "type": "disk", "model": "Elements 4TB", "vendor": "WD", "tran": "usb", "rota": true, "rm": false, "ro": false}]}\n\n==pi:demo== cards\nmmcblk0 SD 03/2023 0x000003 SR32G')
  .replace('16% /boot/firmware', '16% /boot/firmware\n/dev/sda1 ext4 384000000 291000000 73400000 80% /mnt/disk')
let text = query.has('model') ? more.replace('Raspberry Pi Zero 2 W Rev 1.0', query.get('model')!) : more
const DISKS: Record<string, string> = { nvme: '"name": "nvme0n1",', ssd: '"name": "sdb", "tran": "sata", "rota": false,', hdd: '"name": "sdb", "tran": "sata", "rota": true,' }
if (query.has('disk')) text = text.replace('"name": "mmcblk0",', DISKS[query.get('disk')!] ?? '$&')
if (query.has('cable')) text = text.replaceAll('wlan0', 'eth0')
let fail = query.get('fail')
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
/** What the demo says about a newer version of the app: ?update has one, =fails can't install it, =offline can't ask. */
const update = query.get('update')
const ping = Number(query.get('ping') ?? 0)
const snapshot = (age: number): Snapshot => ({ text: time.fresh(text), takenAt: Date.now() - age, elapsedMs: 640 })
const devices: Device[] = [
  { id: 'saved:1', name: 'Pi Zero 2', target: 'pi-zero.local', user: 'pi', port: null, source: 'saved' },
  { id: 'config:attic', name: 'attic', target: 'attic', user: null, port: null, source: 'config' },
]

interface Node extends Omit<Entry, 'name' | 'usable' | 'size' | 'filled'> { text: string; /** For files that only pretend to be large. */ size?: number }
const node = (kind: Entry['kind'], text = '', mode = kind === 'folder' ? '755' : '644', owner = 'pi', target: string | null = null): Node => ({
  kind, text, mode, owner, group: owner, target, targetKind: target ? 'folder' : null, modified: Date.now() - text.length * 3600_000,
})
const TASKS = `# Tasks

## To do

- [ ] Put a fan on the Pi @lena
  It reaches 71 °C when Motorhaus is busy. A 30 mm fan on 5 V is enough.
- [ ] Back up the photos
- [ ] Try the new camera @pi
  The cable has to face the board.
  Then look at the picture in Files.

## In progress

- [ ] Move File Sync to the USB disk @pi
  Stop the app first, then move the folder and start it again.
- [ ] Weather station in the garden @lena
  Sensor on pin 4.

## Done

- [x] Give door-bell its own name @pi
- [x] Turn on the firewall @pi
  SSH only from home and Tailscale.
`
/** More to look at: every kind of file, on two disks and with many dates. */
function madeUp(): [string, Node][] {
  const file = (path: string, size: number, days: number, text = '\0', mode = '644', owner = 'pi'): [string, Node] => [path, { ...node('file', text, mode, owner), size, modified: Date.now() - days * 86_400_000 - 3_000_000 }]
  const folder = (path: string, days: number, owner = 'pi'): [string, Node] => [path, { ...node('folder', '', '755', owner), modified: Date.now() - days * 86_400_000 }]
  return [
    ...(query.get('tasks') === 'none' ? [] : [file('/home/pi/Tasks.md', TASKS.length, 0, TASKS)]),
    folder('/home/pi/Desktop', 0), folder('/home/pi/Documents', 3), folder('/home/pi/Downloads', 0), folder('/home/pi/Music', 40), folder('/home/pi/weather', 1), folder('/home/pi/.config', 60), folder('/home/pi/empty folder', 12),
    folder('/home/pi/Desktop/Holiday', 6), file('/home/pi/Desktop/Holiday/beach.jpg', 2_840_000, 6), file('/home/pi/Desktop/shopping.txt', 41, 0, 'Milk\nBread\nA longer cable for the camera\n'), folder('/home/pi/Desktop/To sort', 2),
    file('/home/pi/.config/user-dirs.dirs', 633, 60, 'XDG_DESKTOP_DIR="$HOME/Desktop"\n'),
    file('/home/pi/Documents/manual.pdf', 1_930_000, 3), file('/home/pi/Documents/budget.csv', 212, 9, 'month,power,rent\nOctober,41,700\nNovember,47,700\nDecember,52,700\n'), file('/home/pi/Documents/letter.odt', 28_400, 34),
    file('/home/pi/Downloads/raspios-lite.img.xz', 432_000_000, 1), file('/home/pi/Downloads/node-v24.tar.gz', 48_300_000, 0), file('/home/pi/Downloads/film.mp4', 1_240_000_000, 20),
    file('/home/pi/Music/morning.mp3', 5_900_000, 40), file('/home/pi/Music/rain.flac', 31_000_000, 300),
    file('/home/pi/photos/garden.jpg', 3_120_000, 2), file('/home/pi/photos/sunset.jpg', 2_610_000, 15), file('/home/pi/photos/snow.png', 5_300_000, 400), file('/home/pi/photos/lake.webp', 910_000, 90),
    file('/home/pi/weather/app.py', 1_940, 1, 'import json, time\nfrom sensor import read\n\n\ndef main():\n    while True:\n        print(json.dumps(read()))\n        time.sleep(60)\n\n\nmain()\n'), file('/home/pi/weather/config.yaml', 96, 1, 'port: 8080\nplace: garden\nevery: 60\n'), file('/home/pi/weather/readings.db', 8_200_000, 0),
    folder('/home/pi/Projects', 2), folder('/home/pi/Projects/blog', 2), file('/home/pi/Projects/blog/index.html', 1_420, 2, '<h1>My blog</h1>'), folder('/home/pi/Projects/blog/pics', 2), folder('/home/pi/Projects/private-notes', 4), file('/home/pi/Projects/private-notes/index.html', 820, 4, '<h1>Notes</h1>'),
    folder('/mnt', 500, 'root'), folder('/mnt/disk', 5), folder('/mnt/disk/Backups', 1), folder('/mnt/disk/Films', 30), folder('/mnt/disk/photos', 1),
    file('/mnt/disk/Backups/home-2026-12.tar.gz', 6_200_000_000, 1), file('/mnt/disk/Films/holiday.mkv', 3_400_000_000, 30), file('/mnt/disk/photos/cat.jpg', 48_213, 1),
    folder('/boot', 300, 'root'), folder('/boot/firmware', 300, 'root'), file('/boot/firmware/config.txt', 1_480, 60, '# For more options see http://rptl.io/configtxt\ndtparam=audio=on\n', '755', 'root'),
    file('/var/log/syslog', 341_000, 0, 'Dec 27 10:12:01 pi-zero systemd[1]: Started cron.service\n', '640', 'root'), file('/etc/fstab', 310, 200, 'proc /proc proc defaults 0 0\n', '644', 'root'), folder('/etc/ssh', 200, 'root'), file('/etc/ssh/sshd_config', 3_200, 200, 'Include /etc/ssh/sshd_config.d/*.conf\n', '644', 'root'),
  ]
}
/** A made-up picture, painted anew for each name. */
async function paint(name: string): Promise<ArrayBuffer> {
  const canvas = new OffscreenCanvas(960, 640)
  const c = canvas.getContext('2d')!
  let seed = [...name].reduce((a, l) => (a * 31 + l.charCodeAt(0)) >>> 0, 7)
  const some = () => (seed = (seed * 1_103_515_245 + 12_345) >>> 0) / 2 ** 32
  const hue = some() * 360
  const sky = c.createLinearGradient(0, 0, 0, 640)
  sky.addColorStop(0, `hsl(${hue} 60% 38%)`); sky.addColorStop(1, `hsl(${hue + 50} 80% 78%)`)
  c.fillStyle = sky; c.fillRect(0, 0, 960, 640)
  c.fillStyle = '#fff6d8'; c.beginPath(); c.arc(200 + some() * 560, 150 + some() * 90, 46, 0, 7); c.fill()
  for (let i = 0; i < 4; i++) {
    c.fillStyle = `hsl(${hue + 20 + i * 12} 42% ${52 - i * 11}%)`; c.beginPath(); c.moveTo(0, 640)
    const [a, b] = [some() * 6, 90 - i * 12]
    for (let x = 0; x <= 960; x += 12) c.lineTo(x, 330 + i * 72 + Math.sin(x / (120 - i * 16) + a) * b * 0.6 + Math.sin(x / 47 + a) * 9)
    c.lineTo(960, 640); c.fill()
  }
  return (await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.8 })).arrayBuffer()
}

const disk = new Map<string, Node>([
  ['/', node('folder', '', '755', 'root')],
  ['/root', node('folder', '', '700', 'root')],
  ['/etc', node('folder', '', '755', 'root')],
  ['/etc/hostname', node('file', 'pi-zero\n', '644', 'root')],
  ['/home', node('folder', '', '755', 'root')],
  ['/home/anna', node('folder', '', '700', 'anna')],
  ['/home/anna/diary.txt', node('file', 'Dear diary\n', '600', 'anna')],
  ['/home/pi', node('folder')],
  ['/home/pi/.bashrc', node('file', '# settings\n')],
  ['/home/pi/backup.sh', node('file', '#!/bin/sh\n# Copies the photos every night\nrsync -a ~/photos/ /mnt/disk/photos/\n', '755')],
  ['/home/pi/logs', node('link', '', '777', 'pi', '/var/log')],
  ['/home/pi/notes.txt', node('file', 'Water the plants\r\nBuy a memory card\r\n')],
  ['/home/pi/photos', node('folder')],
  ['/home/pi/photos/cat.jpg', node('file', '\0'.repeat(48_213))],
  ['/var/log', node('folder', '', '755', 'root')],
  ...madeUp(),
])
const failWith = (kind: SshError['kind'], message: string) => Promise.reject({ kind, message } satisfies SshError)
const join = (folder: string, name: string) => (folder === '/' ? `/${name}` : `${folder}/${name}`)
const taken = () => failWith('exists', 'Something with this name is already there')
const denied = (helper = 'root') => Promise.reject({ kind: 'denied', message: 'Your user on the device is not allowed to do this', helper } satisfies SshError)

const bin: (TrashItem & { items: [string, Node][] })[] = []
let wallpaper: ArrayBuffer | null = null
let look: Look = 'auto'
/** For a made-up restart. */
let starts = 1
let backAt = 0
let trusted = false // only asked for by files with "no key" in their name
const stopped = new Set<number>()
let passwordGiven = !query.has('password')
const time = demoTime(() => passwordGiven)
const restart = () => {
  backAt = Date.now() + 7000
  speed.started()
  return String(starts++)
}
const speed = demoSpeed(() => passwordGiven, restart)
const { stop: stopBluetooth, ...bluetooth } = demoBluetooth(() => passwordGiven)
let login: string | null = null
/** Stands in for the keychain. */
const kept = new Map([['saved:1', 'raspberry']])
const me = (on: Target) => on.as ?? 'pi'
/** Fails the way the device does if this user may not do it. */
function check(on: Target, path: string, right: 'open' | 'change') {
  if (on.as && !passwordGiven) return failWith('needsPassword', 'The device asks for your password first')
  if (me(on) === 'root') return
  for (let p = path; p; p = p.slice(0, p.lastIndexOf('/'))) {
    const item = disk.get(p)
    if (item && item.owner !== me(on) && !Number(item.mode.at(-1))) return denied(item.owner)
  }
  if (right === 'change' && disk.has(path) && disk.get(path)!.owner !== me(on)) return denied(disk.get(path)!.owner)
}
const mine = (on: Target, path: string) => me(on) === 'root' || disk.get(path)?.owner === me(on)
/** Who could do it instead. */
const helper = (on: Target, path: string) => {
  const owner = disk.get(path)?.owner ?? 'root'
  return owner === me(on) ? 'root' : owner
}
const under = (path: string) => [...disk].filter(([p]) => p === path || p.startsWith(`${path}/`))

if (query.has('wallpaper')) {
  localStorage.setItem('wallpaper', query.get('wallpaper')!)
  sessionStorage.setItem('open-device', JSON.stringify({ device: 'saved:1', windows: [], as: null, settingsPage: 'about' }))
}
const monitor = demoMonitor(() => passwordGiven, query.has('busy') ? demoPulse(query.get('busy')!) : undefined)
const services = demoServices(() => passwordGiven, (path, owner) => {
  for (let at = path.indexOf('/', 1); at > 0; at = path.indexOf('/', at + 1)) if (!disk.has(path.slice(0, at))) disk.set(path.slice(0, at), node('folder', '', '755', 'root'))
  if (!disk.has(path)) disk.set(path, node('folder', '', '750', owner))
}, (upload) => stopped.has(upload))

const store = demoStore({
  mayBeRoot: async (as) => { if (as && query.has('password') && !passwordGiven) throw { kind: 'needsPassword', message: 'The device wants your password' } },
  stopped: (upload) => stopped.has(upload),
  programs: async () => ({ stoker: (await services.stokerState('')).version, flue: (await services.flueState('')).version }),
  take: services.take,
  stoker: (request) => services.stokerCall({ id: '', as: 'root' }, request),
})
/** The device tells of its apps in the same breath as of all else. */
const withApps = async (s: Snapshot): Promise<Snapshot> => ({ ...s, text: `${s.text}\n${s.text.slice(0, s.text.indexOf(' '))} apps\n${await store.storeThere('')}` })

/** What the made-up backups hold: all as it was at the start. */
const before = new Map(disk)
const backups = demoBackups(
  () => [...before].map(([path, n]) => [path, { kind: n.kind, size: n.size ?? n.text.length, owner: n.owner }]),
  (path) => {
    under(path).forEach(([p]) => disk.delete(p))
    for (const [p, n] of before) if (p === path || p.startsWith(`${path}/`)) disk.set(p, n)
  },
  (on) => check(on, '/', 'open'), (id) => stopped.has(id), query.has('slow'), query.has('nobackup'),
)

const { stop: stopTool, ...tools } = demoTools(() => passwordGiven, (path) => disk.set(path, node('folder', '', '755')))
const names = demoNames((on) => (on.as !== 'root' ? ['denied', 'Only an administrator may do this'] : passwordGiven ? null : ['needsPassword', 'The device asks for your password first']), () => services.names(), (name) => {
  text = text.replace(/(==pi:demo== hostname\n)\S+/, (_, head) => head + name)
}, () => services.apps().some((a) => a.doors.some((d) => d.port === 80)))

/** Changes a crontab in the made-up device, as cron.sh does on a real one. */
function editCron([who, file, old, line, oldName, name]: string[]) {
  if ((who || file) && !passwordGiven) return failWith('needsPassword', 'The device asks for your password first')
  const head = file === '/etc/crontab' ? 'cron-system' : file ? `cron-file ${file}` : who && who !== 'pi' ? `cron-of ${who}` : 'cron-user'
  const mark = `==pi:demo== ${head}\n`
  if (!text.includes(mark)) text = text.replace('==pi:demo== timers\n', () => `${mark}\n==pi:demo== timers\n`)
  const from = text.indexOf(mark) + mark.length
  const to = text.indexOf('\n==pi:demo==', from - 1)
  const lines = text.slice(from, to).split('\n').filter(Boolean)
  const fresh = line ? [...(name ? [NAMED + name] : []), line] : []
  const nameAt = (i: number) => (lines[i - 1]?.startsWith(NAMED) ? lines[i - 1]!.slice(NAMED.length) : '')
  const at = lines.findIndex((l, i) => l.trim() === old && nameAt(i) === oldName)
  if (!old) lines.push(...fresh)
  else lines.splice(oldName ? at - 1 : at, oldName ? 2 : 1, ...fresh)
  text = `${text.slice(0, from)}${lines.join('\n')}\n${text.slice(to)}`
  return Promise.resolve('')
}

/** What cron-check.sh finds on a real device. */
function checkFiles(on: Target, input = '') {
  if (on.as && !passwordGiven) return failWith('needsPassword', 'The device asks for your password first')
  const user = me(on)
  const home = user === 'root' ? '/root' : `/home/${user}`
  const may = (n: Node, bit: number) => user === 'root' ? bit === 4 || [...n.mode].some((d) => Number(d) & 1) : !!(Number(n.mode[n.owner === user ? 0 : 2]) & bit)
  const look = (how: string, file: string) => {
    if (how === 'run' && !file.includes('/')) return ['python3', 'bash', 'sh', 'curl', 'rsync', 'date', 'echo', 'cd', 'grep', 'node'].includes(file) ? `ok\t/usr/bin/${file}` : 'missing'
    const path = file.replace(/^(~|\$HOME)\//, `${home}/`).replace(/^(?!\/)(\.\/)?/, `${home}/`)
    for (let at = path.indexOf('/', 1); at > 0; at = path.indexOf('/', at + 1)) {
      const folder = disk.get(path.slice(0, at))
      if (folder && user !== 'root' && !may(folder, 1)) return `closed\t${path.slice(0, at)}`
    }
    const n = disk.get(path)
    if (!n) return PROGRAMS.has(path) ? `ok\t${path}` : 'missing'
    if (n.kind === 'folder') return 'folder'
    return !may(n, how === 'run' ? 1 : 4) ? (how === 'run' ? 'noexec' : 'noread') : `ok\t${path}`
  }
  return Promise.resolve(input.split('\n').filter(Boolean).map((l) => look(...(l.split('\t') as [string, string]))).join('\n'))
}
const PROGRAMS = new Set(['/usr/bin/python3', '/bin/sh', '/bin/bash', '/usr/bin/curl', '/usr/local/bin/check-temp'])

const people = demoPeople(query.has('password'), () => passwordGiven)
const answers: Backend = {
  ...tools,
  ...backups,
  tool: (on, name, args, input) => (name === 'cron-check' ? wait(450).then(() => checkFiles(on, input)) : name === 'cron' ? wait(400).then(() => editCron(args)) : name === 'wifi-off' ? people.wifiOff() : name === 'port-holder' ? services.portHolder(args[0]!) : names.tool(on, name, args, input).then((t) => t ?? tools.tool(on, name, args, input))),
  findName: names.findName,
  async trash(on, folder, names) {
    await check(on, folder, 'change')
    const moved = [], failed = []
    for (const name of names) {
      const from = join(folder, name)
      if (name.startsWith('usb')) {
        failed.push({ name, kind: 'noTrash' as const, message: "It can't go to the Trash, because it is on another disk or the disk is full" })
        continue
      }
      const items = under(from)
      items.forEach(([p]) => disk.delete(p))
      const trashName = `${name} ${bin.length}`
      bin.unshift({ trashName, from, deleted: '2026-12-24T10:38:00', isFolder: items[0]![1].kind === 'folder', items })
      moved.push({ trashName, from })
    }
    return { moved, failed }
  },
  async deleteForever(_on, folder, names) {
    names.forEach((n) => under(join(folder, n)).forEach(([p]) => disk.delete(p)))
    return []
  },
  listTrash: async (on) => {
    await check(on, '/', 'open')
    return bin.map(({ items: _, ...item }) => item)
  },
  async putBack(_on, items) {
    const failed = []
    for (const { trashName, from } of items) {
      if (disk.has(from)) {
        failed.push({ name: trashName, kind: 'exists' as const, message: 'Something with this name is already there' })
        continue
      }
      const at = bin.findIndex((i) => i.trashName === trashName)
      bin.splice(at, 1)[0]!.items.forEach(([p, n]) => disk.set(p, n))
    }
    return failed
  },
  async emptyTrash(_on, names) {
    for (let i = bin.length - 1; i >= 0; i--) if (!names || names.includes(bin[i]!.trashName)) bin.splice(i, 1)
  },
  async upload(on, { upload, paths, folder, create, replace }, onProgress) {
    await check(on, folder, 'change')
    if (paths[0]!.includes('no key') && !trusted) return failWith('hostKeyUnknown', 'No ED25519 host key is known')
    for (let i = 0; i <= 10; i++) {
      if (stopped.has(upload)) return failWith('stopped', 'You stopped the upload')
      onProgress(i * 6_400_000, 64_000_000)
      await wait(query.has('slow') ? 300 : 40)
    }
    if (create && !disk.has(folder)) disk.set(folder, node('folder'))
    return paths.map((p) => {
      let name = p.slice(p.lastIndexOf('/') + 1)
      if (disk.has(join(folder, name)) && !replace) name += ' 2'
      disk.set(join(folder, name), node(name.includes('.') ? 'file' : 'folder', 'uploaded', undefined, me(on)))
      return name
    })
  },
  async download(on, { download, folder, names, to, exact, size }, onProgress) {
    await check(on, folder, 'open')
    const total = size || 4_200_000
    for (let i = 0; i <= 10; i++) {
      if (stopped.has(download)) return failWith('stopped', 'You stopped the download')
      onProgress((total * i) / 10, total)
      await wait(query.has('slow') ? 300 : 40)
    }
    return { paths: exact ? [to] : names.map((n) => join(to, n)), left_out: [] }
  },
  stopUpload: (upload) => void stopped.add(upload),
  chooseFolder: async () => '/Users/me/Downloads',
  showInFinder: async () => {},
  // A browser can't hand files to the Mac. With ?dragout it says it did, and the screen tests act as macOS.
  dragOut: async () => query.has('dragout'),
  onDragOut: (wanted, over) => void Object.assign(window, { demoWanted: wanted, demoOver: over, demoAnswers: [] }),
  draggedOut: async (key, error) => void (window as unknown as { demoAnswers: unknown[] }).demoAnswers.push([key, error]),
  // Screen tests drag with: demoDrag({ type: 'drop', x, y, paths: ['/Users/me/Downloads/a.txt'] })
  onDrag: (handler) => void Object.assign(window, { demoDrag: (e: DragEvent) => handler(e) }),
  saveWallpaper: async (jpeg) => void (wallpaper = jpeg.slice().buffer),
  loadWallpaper: async () => wallpaper ?? Promise.reject('none'),
  // Only remembered. The browser decides which colours the demo gets.
  look: async () => look,
  setLook: async (to) => void (look = to),
  started: async () => {},
  async listFolder(on, path) {
    path ||= me(on) === 'root' ? '/root' : `/home/${me(on)}`
    if (path === '/home/pi/logs') path = '/var/log'
    await wait(60)
    await check(on, path, 'open')
    if (!disk.has(path)) return failWith('missing', 'It is no longer there')
    const prefix = join(path, '')
    const names = [...disk.keys()].filter((p) => p !== '/' && p.startsWith(prefix) && !p.slice(prefix.length).includes('/'))
    return {
      path,
      writable: mine(on, path),
      helper: mine(on, path) ? null : helper(on, path),
      more: false,
      entries: names.map((p) => {
        const { text, ...rest } = disk.get(p)!
        return { ...rest, name: p.slice(prefix.length), size: rest.size ?? text.length, usable: true, filled: rest.kind === 'folder' && [...disk.keys()].some((q) => q.startsWith(`${p}/`)) }
      }),
    }
  },
  async newFile(on, folder, name) {
    await check(on, folder, 'change')
    if (!disk.has(folder)) return failWith('missing', 'It is no longer there')
    if (disk.has(join(folder, name))) return taken()
    disk.set(join(folder, name), node('file', '', undefined, me(on)))
  },
  async newFolder(on, folder, name) {
    await check(on, folder, 'change')
    if (!disk.has(folder)) return failWith('missing', 'It is no longer there')
    if (disk.has(join(folder, name))) return taken()
    disk.set(join(folder, name), node('folder', '', undefined, me(on)))
  },
  async rename(on, folder, from, to) {
    const [old, next] = [join(folder, from), join(folder, to)]
    await check(on, folder, 'change')
    if (!disk.has(old)) return failWith('missing', 'It is no longer there')
    if (disk.has(next)) return taken()
    for (const [path, item] of [...disk]) {
      if (path !== old && !path.startsWith(`${old}/`)) continue
      disk.delete(path)
      disk.set(next + path.slice(old.length), item)
    }
  },
  async moveItems(on, folder, to, items) {
    await check(on, folder, 'change')
    if (!disk.has(to)) return failWith('missing', 'It is no longer there')
    await check(on, to, 'change')
    await wait(120)
    const failed = []
    for (const [from, name] of items) {
      const [old, next] = [join(folder, from), join(to, name)]
      if (!disk.has(old)) failed.push({ name: from, kind: 'missing' as const, message: 'It is no longer there' })
      else if (disk.has(next)) failed.push({ name: from, kind: 'exists' as const, message: 'Something with this name is already there' })
      else for (const [path, item] of under(old)) {
        disk.delete(path)
        disk.set(next + path.slice(old.length), item)
      }
    }
    return failed
  },
  async copyItems(on, { copy, folder, to, items, move, create }, onProgress) {
    await check(on, folder, 'open')
    if (create && !disk.has(to)) disk.set(to, node('folder'))
    if (!disk.has(to)) return failWith('missing', 'It is no longer there')
    await check(on, to, 'change')
    const all = items.flatMap(([from]) => under(join(folder, from)))
    const total = all.reduce((sum, [, n]) => sum + (n.size ?? n.text.length), 0)
    const steps = Math.min(40, Math.ceil(total / 40_000_000))
    for (let i = 0; i <= steps; i++) {
      if (stopped.has(copy)) return failWith('stopped', 'You stopped it')
      onProgress(steps ? (total * i) / steps : 0, total)
      await wait(110)
    }
    const failed = []
    for (const [from, name] of items) {
      const [old, next] = [join(folder, from), join(to, name)]
      if (!disk.has(old)) failed.push({ name: from, kind: 'missing' as const, message: 'It is no longer there' })
      else if (disk.has(next)) failed.push({ name: from, kind: 'exists' as const, message: 'Something with this name is already there' })
      else for (const [path, item] of under(old)) {
        disk.set(next + path.slice(old.length), { ...item })
        if (move) disk.delete(path)
      }
    }
    return failed
  },
  async peek(on, path, most, whole) {
    await wait(120)
    await check(on, path, 'open')
    const item = disk.get(path)
    if (!item) return failWith('missing', 'It is no longer there')
    if (whole && (item.size ?? 0) > most) return failWith('tooLarge', 'This file is too large to show here')
    return /\.(jpg|png|webp)$/.test(path) ? paint(path.slice(path.lastIndexOf('/') + 1)) : new TextEncoder().encode(item.text.slice(0, most)).buffer
  },
  async setMode(on, path, mode) {
    const item = disk.get(path)!
    if (!mine(on, path)) return denied()
    item.mode = mode
  },
  async readText(on, path) {
    await wait(60)
    await check(on, path, 'open')
    const item = disk.get(path)
    if (!item) return failWith('missing', 'It is no longer there')
    if (item.text.includes('\0')) return failWith('notText', "This is not a text file, so it can't be edited here")
    return { text: item.text, version: item.text, writable: mine(on, path), helper: mine(on, path) ? null : helper(on, path) }
  },
  async writeText(on, path, text, version, force) {
    await wait(60)
    const item = disk.get(path)
    if (!item) return failWith('missing', 'It is no longer there')
    if (!mine(on, path)) return denied()
    if (item.text !== version && !force) return failWith('changed', 'The file changed on the device since you opened it')
    Object.assign(item, { text, size: undefined, modified: Date.now() })
    return { version: text, backup: on.as === 'root' ? `/var/backups/pi-remote/${path.slice(path.lastIndexOf('/') + 1)}.20261224-103800` : null }
  },
  async givePassword(_on, password) {
    await wait(60)
    if (password !== 'raspberry') return failWith('wrongPassword', 'That password is not right')
    passwordGiven = true
  },
  ...monitor,
  // Volcano reads less than the System Monitor, and in the same words.
  watchTool: (on, watch, name, args, onText) => (name === 'pulse' ? monitor.watchPulse(watch, Number(args[0]), onText) : tools.watchTool(on, watch, name, args, onText)),
  ...services,
  ...store,
  stopWatch: (watch) => {
    if (stopTool(watch)) return
    if (stopBluetooth(watch)) return
    monitor.stopWatch(watch)
    services.stopServiceWatch(watch)
  },
  ...people,
  ...time,
  ...bluetooth,
  tellWatch: async (watch, text) => { if (!monitor.tell(watch, text)) await bluetooth.tellWatch(watch, text) },
  ...speed.answers,
  // The app itself can't do this yet, so the demo on the website shows it only when asked to.
  ...demoFirewall(() => passwordGiven, services.apps),
  power: async (on) => {
    await wait(300)
    await check(on, '/', 'open')
    return restart()
  },
  cameBack: async (_id, before) => {
    if (Date.now() < backAt - 5000) return false
    if (Date.now() < backAt) return failWith('unreachable', 'ssh: connect to host raspberrypi.local port 22: Host is down')
    return String(starts) !== before
  },
  setUnsaved: () => {},
  quit: () => {},
  listDevices: async () => [...devices],
  addDevice: async (d) => {
    if (/[^\w.:%-]/.test(d.target) || !d.target) throw 'Enter a host name or address, such as raspberrypi.local'
    const device: Device = { ...d, id: `saved:${d.target}`, name: d.name || d.target, source: 'saved' }
    devices.unshift(device)
    return device
  },
  deviceSettings: async (id) => {
    const d = devices.find((x) => x.id === id)!
    return { address: d.address ?? (d.source === 'config' ? `${d.target}.local` : d.target), user: d.user ?? 'pi', port: d.port ?? 22, password: kept.has(id) }
  },
  savedPassword: async (id) => kept.get(id) ?? null,
  editDevice: async (id, d, password) => {
    if (/[^\w.:%-]/.test(d.target) || !d.target) throw 'Enter a host name or address, such as raspberrypi.local'
    const at = devices.findIndex((x) => x.id === id)
    const old = devices[at]!
    // As on the Mac: a host of the SSH config stays that host.
    const place = id.startsWith('config:') ? { target: old.target, address: d.target } : { target: d.target }
    devices[at] = { ...old, ...d, ...place, name: d.name || place.target, source: 'saved' }
    if (password) kept.set(id, password)
    else if (password === '') kept.delete(id)
  },
  removeDevice: async (id) => void devices.splice(devices.findIndex((d) => d.id === id), 1),
  savedSnapshot: async () => (query.has('saved') ? withApps(snapshot(2 * 3600_000)) : null),
  async readDevice() {
    await wait(query.has('slow') ? 3000 : 400)
    if (fail) throw { kind: fail, message: `ssh: made-up ${fail} error` }
    if (query.has('login') && login !== 'raspberry') throw { kind: login === null ? 'needsLogin' : 'wrongPassword', message: 'pi@raspberrypi.local: Permission denied (publickey,password).' }
    return withApps(snapshot(0))
  },
  signInWith: async (id, password, remember) => {
    login = password
    if (remember) kept.set(id, password)
    else kept.delete(id)
  },
  scanHostKey: async () => ({ host: 'raspberrypi.local', fingerprints: ['ED25519 SHA256:9kQ0b1m2v3x4z5A6s7D8f9G0h1J2k3L4q5W6e7R8t9Y'] }),
  trustHostKey: async () => {
    fail = null
    trusted = true
  },
  disconnect: async () => void (login = null),
  async openShell(on, _cols, _rows, onData, onClosed) {
    const say = (s: string) => onData(new TextEncoder().encode(s))
    const prompt = `\x1b]0;${me(on)}@pi-zero: ~\x07\x1b[1;32m${me(on)}@pi-zero\x1b[0m:\x1b[1;34m~\x1b[0m $ `
    say(`This is the demo with a made-up Pi, so commands do nothing here.\r\nIn the Mac app, this is a real shell on your Pi.\r\n${prompt}`)
    return {
      write: (d) => (d === '\x04' ? onClosed(0) : say(d === '\r' ? `\r\n${prompt}` : d === '\x7f' ? '\b \b' : d)),
      resize: () => {},
      close: () => {},
    }
  },
  nameMenu: async () => {},
  onMenu: () => {},
  onMacButtons: (handler) => handler(query.has('macbuttons')),
  appVersion: async () => '0.26.0',
  async lookForUpdate() {
    await wait(700)
    if (update === 'offline') throw 'GitHub did not answer. Check if this Mac is online, then try again.'
    return update === null ? null : { version: '0.2.0', notes: 'Bluetooth, date and time, and the GPU\nIcons on the desktop stay where you put them\nThe app updates itself' }
  },
  async installUpdate(onPart) {
    for (let i = 1; i <= 20; i++) { await wait(90); onPart(i / 20); if (update === 'fails' && i === 12) throw 'The download is not signed with the key of this app, so it was not installed.' }
  },
  restartApp: async () => location.reload(),
  autoOpen: async () => query.get('open'),
  report: () => {},
}

/** What the device itself answers. All else the Mac does without asking it. */
const FAR = ['readDevice', 'listFolder', 'newFile', 'newFolder', 'rename', 'moveItems', 'copyItems', 'peek', 'tool', 'macKeys', 'setMode', 'readText', 'writeText', 'trash', 'deleteForever', 'listTrash', 'putBack', 'emptyTrash', 'givePassword', 'openShell', 'upload', 'processDetails', 'processLog', 'endProcesses', 'download', 'backUp', 'putBackFromBackup', 'wifi', 'wifiDetails', 'wifiPassword', 'editWifi', 'saveWifi', 'setWifiPassword', 'changeWifi', 'joinWifi', 'users', 'addUser', 'setUserPassword', 'setAdmin', 'deleteUser', 'bluetooth', 'changeBluetooth', 'speed', 'testSpeed', 'settleSpeed', 'timeFacts', 'setTimeZone', 'setAutoTime', 'setClock', 'power', 'space', 'stokerState', 'storeThere', 'storeRemove', 'stokerUninstall', 'stokerCall', 'folderSize'] as const

export const demo: Backend = ping
  ? { ...answers, ...Object.fromEntries(FAR.map((name) => [name, async (...all: unknown[]) => { await wait(ping); return (answers[name] as (...all: unknown[]) => unknown)(...all) }])) }
  : answers

// Lets the screen tests act as somebody else on the device.
Object.assign(window, { demoDisk: disk })
