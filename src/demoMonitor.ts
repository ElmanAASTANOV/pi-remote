/** Made-up readings for the browser demo, in the same words the device uses. */
import type { Backend, SshError } from './backend'

interface Fake { pid: number; parent: number; name: string; user: string; args: string; load: number; pages: number; port?: string; folder?: string; unit?: string; down?: number; up?: number; write?: number; stubborn?: boolean }
const list: Fake[] = [
  { pid: 1, parent: 0, name: 'systemd', user: 'root', args: '/sbin/init', load: 0, pages: 3100, folder: '/' },
  { pid: 2, parent: 0, name: 'kthreadd', user: 'root', args: '[kthreadd]', load: 0, pages: 0 },
  { pid: 31, parent: 2, name: 'kworker/0:1', user: 'root', args: '[kworker/0:1]', load: 1, pages: 0 },
  { pid: 212, parent: 1, name: 'systemd-journal', user: 'root', args: '/usr/lib/systemd/systemd-journald', load: 0.4, pages: 4200, unit: 'systemd-journald', write: 3000, folder: '/' },
  { pid: 420, parent: 1, name: 'sshd', user: 'root', args: 'sshd: /usr/sbin/sshd -D [listener] 0 of 10-100 startups', load: 0, pages: 1900, port: 'tcp 0.0.0.0:22', unit: 'ssh', folder: '/' },
  { pid: 2201, parent: 420, name: 'sshd-session', user: 'root', args: 'sshd-session: pi [priv]', load: 0, pages: 2300, folder: '/' },
  { pid: 2207, parent: 2201, name: 'sshd-session', user: 'pi', args: 'sshd-session: pi@notty', load: 1.2, pages: 1700, up: 22000, down: 900, folder: '/' },
  { pid: 2210, parent: 2207, name: 'sh', user: 'root', args: 'sh -c readings', load: 0.8, pages: 400, folder: '/home/pi' },
  { pid: 510, parent: 1, name: 'node', user: 'pi', args: 'node /srv/home-hub/server.js', load: 18, pages: 21000, port: 'tcp 0.0.0.0:8123', folder: '/srv/home-hub', unit: 'home-hub', down: 30000, up: 120000, write: 9000 },
  { pid: 522, parent: 510, name: 'node', user: 'pi', args: 'node /srv/home-hub/workers/camera.js', load: 64, pages: 15500, folder: '/srv/home-hub', unit: 'home-hub', down: 840000, up: 4000, write: 260000 },
  { pid: 523, parent: 510, name: 'node', user: 'pi', args: 'node /srv/home-hub/workers/history.js', load: 6, pages: 9800, folder: '/srv/home-hub', unit: 'home-hub', write: 42000 },
  { pid: 611, parent: 1, name: 'nginx', user: 'root', args: 'nginx: master process /usr/sbin/nginx', load: 0, pages: 800, port: 'tcp 0.0.0.0:80', unit: 'nginx', folder: '/' },
  { pid: 612, parent: 611, name: 'nginx', user: 'www-data', args: 'nginx: worker process', load: 3, pages: 1700, port: 'tcp 0.0.0.0:80', unit: 'nginx', down: 9000, up: 52000, folder: '/' },
  { pid: 613, parent: 611, name: 'nginx', user: 'www-data', args: 'nginx: worker process', load: 1, pages: 1700, port: 'tcp 0.0.0.0:80', unit: 'nginx', up: 11000, folder: '/' },
  { pid: 702, parent: 1, name: 'python3', user: 'anna', args: 'python3 /home/anna/bot/bot.py', load: 4, pages: 12500, port: 'tcp 127.0.0.1:9000', folder: '/home/anna/bot', unit: 'bot', stubborn: true },
  { pid: 745, parent: 1, name: 'mosquitto', user: 'mosquitto', args: '/usr/sbin/mosquitto -c /etc/mosquitto/mosquitto.conf', load: 0.6, pages: 1900, port: 'tcp 0.0.0.0:1883', unit: 'mosquitto', folder: '/' },
  { pid: 790, parent: 1, name: 'cron', user: 'root', args: '/usr/sbin/cron -f', load: 0, pages: 700, unit: 'cron', folder: '/var/spool/cron' },
  { pid: 3105, parent: 790, name: 'backup.sh', user: 'pi', args: '/bin/sh /home/pi/backup.sh --all', load: 0.5, pages: 420, folder: '/home/pi' },
  { pid: 3109, parent: 3105, name: 'rsync', user: 'pi', args: 'rsync -a /home/pi/photos/ /mnt/disk/photos/', load: 22, pages: 2100, folder: '/home/pi', write: 900000 },
]
const START = 90000
/** The parts that only some pages get, by their letters. See src-tauri/src/monitor.rs. */
const FOR: Record<string, string> = { io: 'sp', sockets: 'onp', ports: 'np', places: 'p', units: 'p', df: 'so', power: 'oc', pictures: 'g', screens: 'g' }
const only = (page: string, text: string) =>
  `@page ${page}\n${text.split(/^(?=@)/m).filter((part) => (FOR[/^@(\w+)/.exec(part)?.[1] ?? ''] ?? page).includes(page)).join('')}`
const cores = 4
const failWith = (kind: SshError['kind'], message: string) => Promise.reject({ kind, message } satisfies SshError)

export function demoMonitor(mayBeRoot: () => boolean, pulse?: (seconds: number) => string): Pick<Backend, 'watch' | 'stopWatch' | 'processDetails' | 'processLog' | 'endProcesses'> & { tell(watch: number, page: string): boolean; watchPulse(watch: number, seconds: number, onText: (text: string) => void): Promise<void> } {
  const stops = new Map<number, () => void>()
  const tells = new Map<number, (page: string) => void>()
  const quick = new URLSearchParams(location.search).has('quick') // 10 readings a second, to fill the charts
  let up = 273840
  // ?model=Raspberry Pi 5 shows a GPU that counts its work.
  const counts = /Pi (4|5|400|500)\b/.test(new URLSearchParams(location.search).get('model') ?? '')
  const worked: Record<string, number> = { bin: 0, render: 0, tfu: 0, csd: 0 }
  let round = 0
  const spent = new Map<number, number>()
  const io = new Map<number, number>()
  const moved = new Map<number, [number, number]>()
  const totals = { cores: Array.from({ length: cores }, () => [0, 0, 0, 0, 0]), down: 5e8, up: 9e7, read: 2e6, write: 4e6 }

  function reading(root: boolean, step: number): string {
    up += step
    const wave = (seed: number, speed = 9) => 0.5 + 0.5 * Math.sin(up / speed + seed) * Math.cos(up / (speed * 2.7) + seed * 2)
    const lines: string[] = [`@start 2210 100 4096`, '@time', `${up}.00 1`, '@load', `${(0.9 + wave(1)).toFixed(2)} 0.92 0.71 2/180 9000`, '@temp', `${Math.round(47000 + wave(2, 30) * 9000)} cpu-thermal`, '@clock']
    for (let i = 0; i < cores; i++) lines.push(`${i} ${wave(3) > 0.4 ? 1000000 : 600000}`)
    if (counts) {
      Object.keys(worked).forEach((q, i) => (worked[q]! += step * 1e9 * wave(i + 11, 6) * [0.35, 0.8, 0.15, 0.05][i]!))
      lines.push('@gpustats', 'queue\ttimestamp\tjobs\truntime', ...Object.entries(worked).map(([q, ns]) => `${q}\t${up * 1e9}\t100\t${Math.round(ns)}`))
    }
    let down = 0, sent = 0, written = 0, all = 0
    for (const p of list) {
      const now = wave(p.pid % 17) * 1.4
      const load = p.load * now
      all += load
      spent.set(p.pid, (spent.get(p.pid) ?? 100) + (load / 100) * 100 * step)
      io.set(p.pid, (io.get(p.pid) ?? 0) + (p.write ?? 0) * now * step)
      const m = moved.get(p.pid) ?? [0, 0]
      moved.set(p.pid, [m[0] + (p.down ?? 0) * now * step, m[1] + (p.up ?? 0) * now * step])
      down += (p.down ?? 0) * now * step
      sent += (p.up ?? 0) * now * step
      written += (p.write ?? 0) * now * step
    }
    totals.down += down * 1.05
    totals.up += sent * 1.05
    totals.write += written
    totals.read += wave(8) > 0.75 ? 700000 : 4000
    const share = [0.44, 0.27, 0.18, 0.11]
    lines.push('@cpu')
    const rows = totals.cores.map((c, i) => {
      const busy = Math.min(0.98, (all / 100) * share[i]! + wave(i + 4, 5) * 0.12) * 100 * step
      const wait = wave(8) > 0.75 ? 12 : 1
      c[0]! += busy * 0.8; c[2]! += busy * 0.2; c[3]! += Math.max(0, 100 * step - busy - wait); c[4]! += wait
      return c.map(Math.round)
    })
    lines.push(`cpu ${[0, 1, 2, 3, 4].map((k) => rows.reduce((a, r) => a + r[k]!, 0)).join(' ')} 0 0 0`, ...rows.map((r, i) => `cpu${i} ${r.join(' ')} 0 0 0`))
    const used = Math.round(180000 + wave(5, 25) * 40000)
    lines.push('@mem', 'MemTotal: 425812 kB', `MemFree: ${Math.round((425812 - used) * 0.3)} kB`, `MemAvailable: ${425812 - used} kB`, 'SwapTotal: 437244 kB', 'SwapFree: 401000 kB', `CmaTotal: ${counts ? 524288 : 262144} kB`)
    lines.push('@net', `wlan0: ${Math.round(totals.down)} 0 0 0 0 0 0 0 ${Math.round(totals.up)} 0 0 0 0 0 0 0`, '@disk', `179 0 mmcblk0 0 0 ${Math.round(totals.read / 512)} 0 0 0 ${Math.round(totals.write / 512)} 0 0 0 0`)
    lines.push('@procs', ...list.map((p) => `${p.pid} (${p.name}) S ${p.parent} 1 1 0 -1 0 0 0 0 0 ${Math.round(spent.get(p.pid)!)} 0 0 0 20 0 ${p.name === 'node' ? 11 : 1} 0 ${START + p.pid} 1 ${p.pages} 1 0 0`))
    const visible = (p: Fake) => root || p.user === 'pi'
    lines.push('@io', ...list.filter(visible).flatMap((p) => [`/proc/${p.pid}/io:read_bytes: 0`, `/proc/${p.pid}/io:write_bytes: ${Math.round(io.get(p.pid)!)}`]))
    lines.push('@sockets', ...list.filter((p) => p.down || p.up).flatMap((p) => [
      `ESTAB 0 0 192.168.1.42:${p.port?.split(':')[1] ?? 40000 + p.pid} 192.168.1.${p.pid % 200}:443 ${visible(p) ? `users:(("${p.name}",pid=${p.pid},fd=9))` : ''}`,
      `\t cubic bytes_sent:${Math.round(moved.get(p.pid)![1])} bytes_received:${Math.round(moved.get(p.pid)![0])}`]))
    if (round === 1) {
      lines.push('@chip', counts ? 'cpu 1500000 2400000 ondemand' : 'cpu 600000 1000000 ondemand', counts ? 'ram sdram_freq=0' : 'ram sdram_freq=450', counts ? 'ramvolts volt=0.6000V' : 'ramvolts volt=1.2000V', counts ? 'reserved gpu=8M' : 'reserved gpu=64M', 'firmware Nov 18 2025 16:12:21 ',
        ...['H264', 'MPG4', 'MJPG'].map((c) => `codec ${c}=${counts ? 'disabled' : 'enabled'}`), 'codec MPG2=disabled', 'codec WVC1=disabled', ...(counts ? ['driver DRIVER=v3d'] : []), 'driver DRIVER=vc4-drm')
    }
    if (round++ % 3 === 0) {
      const fast = wave(3) > 0.4
      const top = counts ? [910, 960, 0, 910] : [400, 300, 300, 300]
      lines.push('@gpu', ...['core', 'v3d', 'h264', 'isp'].flatMap((c, i) => (top[i] ? [`${c} frequency(${i + 1})=${(fast ? top[i]! : counts ? 500 : 250) * 1e6}`] : [])), `volts volt=${fast ? '1.2500' : '1.2000'}V`)
      if (root) lines.push('@pictures', '  V3D:   3120kb BOs (4)', ' dumb:   8100kb BOs (1)')
      lines.push('@screens', 'card0-HDMI-A-1 connected 1920x1080', 'card0-Writeback-1 unknown ')
      lines.push('@names', ...list.map((p) => `${p.pid} ${p.user} ${p.args}`))
      lines.push('@ports', ...list.filter((p) => p.port && visible(p)).map((p) => `${p.port!.split(' ')[0]} LISTEN 0 5 ${p.port!.split(' ')[1]} 0.0.0.0:* users:(("${p.name}",pid=${p.pid},fd=3))`))
      lines.push('@places', ...list.filter((p) => p.folder && visible(p)).map((p) => `/proc/${p.pid} ${p.folder}`))
      lines.push('@df', 'Filesystem Type 1024-blocks Used Available Capacity Mounted on', '/dev/mmcblk0p2 ext4 30015896 11114320 17607016 39% /', '/dev/mmcblk0p1 vfat 523248 78000 445248 15% /boot/firmware', '/dev/sda1 ext4 488000000 401000000 62000000 87% /mnt/disk')
      lines.push('@power', 'throttled=0x50000', '@units', ...list.filter((p) => p.unit).map((p) => `/proc/${p.pid}/cgroup:0::/system.slice/${p.unit}.service`))
    }
    return `${lines.join('\n')}\n@end\n`
  }

  /** Sends readings until stopWatch, the second one soon, as on a real device. */
  const send = (watch: number, seconds: number, onReading: (text: string) => void, make: (step: number) => string) =>
    new Promise<void>((_, fail) => {
      onReading(make(seconds))
      const soon = setTimeout(() => onReading(make(1)), 1000)
      const timer = setInterval(() => onReading(make(seconds)), seconds * 1000)
      stops.set(watch, () => { clearTimeout(soon); clearInterval(timer); fail({ kind: 'stopped', message: 'You stopped it' }) })
    })

  const find = (process: string) => list.find((p) => process === `${p.pid}:${START + p.pid}`)
  return {
    watch: (on, watch, seconds, first, onReading) =>
      new Promise((_, fail) => {
        if (on.as && !mayBeRoot()) return fail({ kind: 'needsPassword', message: 'The device asks for your password first' })
        let page = first
        const send = (step = seconds) => onReading(only(page, reading(on.as === 'root', step)))
        send()
        const timer = setInterval(() => send(), quick ? 100 : seconds * 1000)
        let soon: ReturnType<typeof setTimeout> | undefined
        tells.set(watch, (next) => {
          page = next
          clearTimeout(soon)
          soon = setTimeout(() => { round = 0; send(1); soon = setTimeout(() => send(1), 1000) }, 1000)
        })
        stops.set(watch, () => {
          clearInterval(timer)
          clearTimeout(soon)
          tells.delete(watch)
          fail({ kind: 'stopped', message: 'You stopped it' })
        })
      }),
    watchPulse: (watch, seconds, onText) => send(watch, seconds, onText, pulse ?? ((step) => reading(false, step))),
    stopWatch: (watch) => stops.get(watch)?.(),
    tell(watch, page) {
      tells.get(watch)?.(page)
      return tells.has(watch)
    },
    async processDetails(_on, process) {
      const p = find(process)
      if (!p) return failWith('missing', 'It has already ended')
      return `@exe\n/usr/bin/${p.name}\n@cwd\n${p.folder ?? '/'}\n@args\n${p.args.split(' ').join('\n')}\n@status\nVmHWM: ${p.pages * 5} kB\nVmSwap: 128 kB\n@io\nread_bytes: 8123000\nwrite_bytes: ${Math.round(io.get(p.pid) ?? 0)}\n@files\n${p.name === 'node' ? `1 ${p.folder}/hub.log\n12 ${p.folder}/data/history.db\n` : ''}@links\n${p.down ? `tcp ESTAB 0 0 192.168.1.42:8123 192.168.1.20:443 users:(("${p.name}",pid=${p.pid},fd=9))\n` : ''}`
    },
    async processLog(_on, kind, name) {
      if (kind === 'process') return ''
      const words = ['camera connected', 'saved 240 readings', 'WARNING slow answer from sensor 3', 'GET /api/states 200', 'ERROR lost the connection to 192.168.1.20, trying again', 'connected']
      return Array.from({ length: 60 }, (_, i) => `2026-12-24T10:${String(10 + Math.floor(i / 3)).padStart(2, '0')}:${String((i * 20) % 60).padStart(2, '0')}+01:00 pi-zero ${name.split('/').at(-1)}: ${words[(i * 7) % 6]}`).join('\n')
    },
    async endProcesses(on, processes, force) {
      const all = processes.map(find)
      if (all.every((p) => !p)) return failWith('missing', 'It has already ended')
      if (all.some((p) => p && p.user !== 'pi') && on.as !== 'root') return failWith('denied', 'Your user on the device is not allowed to do this')
      const left: number[] = []
      for (const p of all) {
        if (!p) continue
        if (p.stubborn && !force) left.push(p.pid)
        else {
          list.splice(list.indexOf(p), 1)
          list.forEach((c) => c.parent === p.pid && (c.parent = 1))
        }
      }
      return { left }
    },
  }
}
