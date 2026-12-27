/** Made-up backups for the demo. */
import type { Backend, BackupItem, BackupPlan, BackupRun, Target } from './backend'
const DAY = 86_400_000

type Node = { kind: string; size: number; owner: string }
type Tools = Pick<Backend, 'backups' | 'setBackupPlan' | 'backUp' | 'backupFolder' | 'saveFromBackup' | 'putBackFromBackup' | 'deleteBackup'>

export function demoBackups(files: () => Iterable<[string, Node]>, giveBack: (path: string) => void, check: (on: Target) => unknown, isStopped: (id: number) => boolean, slow: boolean, none: boolean): Tools {
  const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
  let plan: BackupPlan = { to: null, folders: ['/home', '/root', '/etc', '/opt', '/srv', '/usr/local', '/var/lib/stoker', '/var/spool/cron'], leaveOut: ['/home/pi/Downloads'], daily: true, days: 7, weeks: 4 }
  const programs = ['git', 'nodejs', 'nginx', 'vim', 'htop']
  const run = (at: number, files: number, bytes: number, fresh: number, freshBytes: number, missed = 0): BackupRun => ({ at, took: 14_000, whole: missed === 0, files, bytes, fresh, freshBytes, missing: missed ? ['/root', '/etc/shadow'] : [], missed, programs })
  const now = Date.now()
  let runs = none ? [] : [
    run(now - 3 * 3_600_000, 18_412, 2_410_000_000, 37, 4_800_000), run(now - DAY - 2 * 3_600_000, 18_390, 2_405_000_000, 212, 96_000_000), run(now - 2 * DAY, 18_201, 2_310_000_000, 0, 0),
    run(now - 4 * DAY, 18_201, 2_310_000_000, 58, 21_000_000, 14), run(now - 5 * DAY, 18_160, 2_290_000_000, 91, 38_000_000), run(now - 9 * DAY, 17_800, 2_180_000_000, 640, 310_000_000), run(now - 12 * DAY, 17_100, 1_870_000_000, 1204, 520_000_000),
  ]
  const isWithin = (path: string, folder: string) => path === folder || path.startsWith(`${folder}/`)
  return {
    async backups() {
      await wait(150)
      return { plan, place: `${plan.to ?? '/Users/me/Library/Application Support/Pi Remote'}/backups`, runs, size: runs.length * 210_000_000 + 1_700_000_000, gone: false }
    },
    setBackupPlan: async (_id, next) => void (plan = next),
    async backUp(on, upload, onProgress) {
      await check(on)
      onProgress(0, 0)
      await wait(slow ? 1500 : 500)
      const total = 62_000_000
      for (let i = 0; i <= 20; i++) {
        if (isStopped(upload)) throw { kind: 'stopped', message: 'You stopped it' }
        onProgress((total * i) / 20, total)
        await wait(slow ? 250 : 60)
      }
      const made = run(Date.now(), 18_455, 2_470_000_000, 43, total)
      runs = [made, ...runs]
      return made
    },
    async backupFolder(_id, _at, path) {
      await wait(120)
      const start = path === '/' ? '/' : `${path}/`
      const all = new Map<string, BackupItem>()
      for (const [p, n] of files()) {
        if (!p.startsWith(start) || p === '/' || !plan.folders.some((f) => isWithin(p, f) || isWithin(f, p)) || plan.leaveOut.some((f) => isWithin(p, f))) continue
        const [name, ...deeper] = p.slice(start.length).split('/')
        const one = all.get(name!) ?? { name: name!, kind: 'd', size: 0, modified: 0, owner: n.owner }
        if (!deeper.length) Object.assign(one, { kind: n.kind === 'folder' ? 'd' : n.kind === 'link' ? 'l' : 'f', modified: (now - 3 * DAY) * 1e6 })
        if (one.owner !== n.owner) one.owner = 'root'
        if (n.kind === 'file') one.size += n.size
        all.set(name!, one)
      }
      return [...all.values()]
    },
    async saveFromBackup(_id, _at, paths, to) {
      await wait(400)
      return { paths: paths.map((p) => `${to}/${p.slice(p.lastIndexOf('/') + 1)}`), left_out: [] }
    },
    async putBackFromBackup(on, _at, path, _upload, onProgress) {
      await check(on)
      for (let i = 0; i <= 10; i++) { onProgress(i * 100_000, 1_000_000); await wait(40) }
      giveBack(path)
      return null
    },
    deleteBackup: async (_id, at) => void (runs = runs.filter((r) => r.at !== at)),
  }
}
