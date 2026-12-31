/** The made-up Store: the real list and the real windows, which demo-store.mjs puts beside the page. Only the way to the device is made up. */
import { hasWindow, type StoreApp } from './apps'
import type { Backend, SshError } from './backend'

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))
const failWith = (kind: SshError['kind'], message: string) => Promise.reject({ kind, message } satisfies SshError)

const noProgram = () => failWith('other', 'This app brings a program, and the demo has no device to run it on.')

interface Around {
  mayBeRoot(as: string | null): Promise<unknown>
  stopped(upload: number): boolean
  /** Stoker and Flue. */
  programs(): Promise<Record<string, string | null>>
  take(name: string, version: string, http: number, https: number): Promise<void>
  /** What Stoker gets to hear of the program of a service. */
  stoker(request: object): Promise<unknown>
}

export function demoStore(around: Around): Pick<Backend, 'storeList' | 'storeThere' | 'storePicture' | 'storeGet' | 'storeRemove' | 'appWindow' | 'appAsk' | 'appFollow' | 'appSave'> {
  const query = new URLSearchParams(location.search)
  const list = fetch('store/list.json').then((r) => r.json() as Promise<{ apps: StoreApp[] }>)
  const there = new Map<string, StoreApp>()
  const ready = list.then(({ apps }) => {
    if (query.get('apps') !== 'none') for (const a of apps) if (a.type === 'window') there.set(a.id, query.get('apps') === 'old' ? { ...a, version: '0.0.9' } : a)
  })
  return {
    async storeList() {
      await wait(200)
      if (query.get('store') === 'offline') throw 'Can’t reach GitHub. Look if this computer is online.'
      return { ...(await list), problem: null, newest: true }
    },
    async storeThere() {
      await ready
      const programs = Object.entries(await around.programs()).flatMap(([name, version]) => (version ? [`@${name} ${version}`] : []))
      return ['@machine armv6l', ...[...there.values()].map((a) => JSON.stringify(a)), ...programs].join('\n')
    },
    async storePicture(name, look) {
      const { pictures } = (await list).apps.find((a) => a.id === name)!
      return `store/${(pictures![look] ?? pictures!.light)!.name}`
    },
    async storeGet(on, { upload, name, flue }, onStep) {
      await around.mayBeRoot(on.as)
      const app = (await list).apps.find((a) => a.id === name)!
      for (const step of ['download', 'send'] as const) for (let i = 1; i <= 12; i++) {
        await wait(70)
        if (around.stopped(upload)) return failWith('stopped', 'You stopped it')
        onStep({ step, part: i / 12 })
      }
      onStep({ step: 'setup' })
      await wait(500)
      if (app.service && !there.has(name)) await around.stoker({ do: 'save', new: true, config: { name, title: app.name, runner: 'program', entry: 'program', args: [], user: `app-${name}`, dir: `/usr/local/lib/pi-remote/apps/${name}`, ports: [app.service.port], restart: 'on-failure', autostart: false, stop_seconds: 10 } })
      if (hasWindow(app)) there.set(name, app)
      else await around.take(name, app.version, flue?.http ?? 80, flue?.https ?? 443)
    },
    async storeRemove(on, name) {
      await around.mayBeRoot(on.as)
      await wait(300)
      if (there.get(name)?.service) await around.stoker({ do: 'remove', name })
      there.delete(name)
    },
    appAsk: noProgram, appFollow: noProgram, appSave: noProgram,
    async appWindow(_id, _name, sum) {
      return `store/${sum}/index.html`
    },
  }
}
