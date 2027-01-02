/** The search: apps, pages, settings, services, jobs, addresses and files. It comes from below, close to the thumb. */
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { say } from '../../src/language'
import { nameOf, useFlue } from '../../src/flue'
import { pinsOf, usePins } from '../../src/pins'
import { describeSchedule } from '../../src/probe/cron'
import { phaseText, titleOf } from '../../src/probe/services'
import { useServices } from '../../src/services'
import { useApp } from '../../src/store'
import { Icon, type IconName } from '../../src/ui/icons'
import type { MonitorPage } from '../../src/monitor'
import { ALL, AppSign, fromStore, nameOf as nameOfApp, type AppId } from './apps'
import { buzz } from './buzz'
import { pulls, showFind, useLayers } from './layers'
import { move, OUT, whileMoving } from './move'
import { open, openApp, openMonitor, useBack, useNav, type Page, type Spot } from './nav'
import { Badge, IconButton, Next, type Tint } from './parts'

interface Found { key: string; lead: ReactNode; title: string; note: string; words?: string; run: (from: Spot) => void }
const page = (icon: IconName, tint: Tint, title: string, note: string, to: Page, words = ''): Found => ({ key: `page:${title}`, lead: <Badge icon={icon} tint={tint} />, title, note, words, run: (from) => open(to, undefined, from) })
const watch = (icon: IconName, tint: Tint, title: string, to: MonitorPage, words: string): Found => ({ key: `watch:${title}`, lead: <Badge icon={icon} tint={tint} />, title, note: say('find.inMonitor'), words, run: (from) => openMonitor(to, from) })

const SETTINGS = [
  page('wifi', 'blue', say('find.wiFiNetwork'), say('find.networksReachAddresses'), { is: 'network' }, say('find.routerDnsIpPassword')),
  page('bluetooth', 'blue', say('bluetooth.bluetooth'), say('find.speakersKeyboardsMore'), { is: 'bluetooth' }, 'headphones pair'),
  page('vpn', 'green', say('tunnel.title'), 'WireGuard, Tailscale, Cloudflare', { is: 'vpn' }, say('tunnel.findWords')),
  page('shield', 'berry', say('gates.firewall'), say('find.whoMayReachWhich'), { is: 'firewall' }, 'internet security'),
  page('key', 'violet', 'SSH', say('find.whoMaySignHow'), { is: 'ssh' }, say('find.passwordPortLogin')),
  page('people', 'violet', say('userMenu.users'), say('find.peopleTheirRights'), { is: 'users' }, say('find.accountsAdministratorPassword')),
  page('storage', 'teal', say('find.storageDisks'), say('find.whatTakesUpRoom'), { is: 'storage' }, say('find.usbEjectFormatSpace')),
  page('plus', 'green', say('setUp.setUpNewDisk'), say('find.inDisks'), { is: 'set-up-disk' }, say('find.usbEjectFormatSpace')),
  page('network', 'blue', say('shares.sharedFolders'), say('find.inDisks'), { is: 'shares' }, 'nas samba smb'),
  page('cpu', 'brick', say('hardware.hardware'), say('find.speedInterfacesPins'), { is: 'hardware' }, say('find.gpioI2cSpiCamera')),
  page('clock', 'amber', say('clock.dateTime'), say('find.clockTimeZone'), { is: 'time' }, 'ntp'),
  page('picture', 'violet', say('looks.wallpaper'), say('find.pictureBehindApps'), { is: 'wallpaper' }, say('find.backgroundVolcanoHarbour')),
  page('halfMoon', 'slate', say('find.lookSafety'), say('find.lightOrDarkFingerprint'), { is: 'look' }, 'theme night'),
  page('download', 'green', say('find.appUpdates'), say('find.newVersionsPiRemote'), { is: 'updates' }, say('find.versionGithubUpgradeInstall')),
  page('gear', 'slate', say('services.systemServices'), say('find.whatLinuxRunsBy'), { is: 'units' }, 'systemd units'),
  page('log', 'teal', say('logs.logSystem'), say('find.allDeviceWroteDown'), { is: 'logs', unit: '' }, say('find.journalErrorsMessages')),
  page('lock', 'green', say('find.secureAddresses'), say('find.httpsApps'), { is: 'https' }, 'certificate tls'),
  watch('heat', 'brick', say('find.heatProcessor'), 'cpu', say('find.temperatureCoresCpuLoad')),
  watch('gpu', 'violet', say('find.graphics'), 'gpu', say('find.gpuVideoScreensHdmi')),
  watch('memory', 'teal', say('find.memory'), 'memory', 'ram swap'),
  watch('list', 'teal', say('monitor.processes'), 'processes', say('find.programsTasksEndKill')),
  watch('network', 'teal', say('find.traffic'), 'network', say('find.downloadUploadSpeed')),
]

function useFound(words: string): { name: string; all: Found[] }[] {
  const services = useServices((s) => s.list?.services)
  const flue = useFlue((s) => s.settings)
  const jobs = useApp((s) => s.info!.jobs)
  const { as, home, device } = useApp()
  const kept = usePins()
  const pins = useMemo(() => pinsOf(device?.id ?? '', home), [kept, device, home])
  return useMemo(() => {
    const parts = words.toLowerCase().split(/\s+/).filter(Boolean)
    const fits = (f: Found) => { const text = ` ${f.title} ${f.note} ${f.words ?? ''}`.toLowerCase(); return parts.every((p) => text.includes(p)) }
    // One that starts with what you type is most likely the one you mean.
    const rank = (f: Found) => (f.title.toLowerCase().startsWith(parts[0] ?? '') ? 0 : ` ${f.title.toLowerCase()}`.includes(` ${parts[0]}`) ? 1 : 2)
    const only = (all: Found[], most: number) => (parts.length ? all.filter(fits).sort((a, b) => rank(a) - rank(b)) : all).slice(0, most)
    const folder = (path: string, name: string): Found => ({ key: `folder:${path}`, lead: <Badge icon="folder" tint="amber" />, title: name, note: path, run: (from) => open({ is: 'folder', path, as }, 'files', from) })
    const folders = [...pins.map((p) => folder(p, p.slice(p.lastIndexOf('/') + 1) || say('files.wholeDevice'))), ...(home ? [folder(`${home}/Documents`, say('files.documents')), folder(`${home}/Downloads`, say('files.downloads')), folder(`${home}/Pictures`, say('kinds.pictures'))] : []), folder('/etc', say('pins.configuration')), folder('/', say('files.wholeDevice'))]
    return [
      { name: say('tasks.services'), all: only((services ?? []).map((s) => ({ key: `service:${s.name}`, lead: <Badge icon="program" tint={s.phase === 'running' ? 'green' : s.phase === 'stopped' ? 'slate' : 'brick'} />, title: titleOf(s), note: phaseText(s), words: s.name, run: (from: Spot) => open({ is: 'service', name: s.name }, 'services', from) })), parts.length ? 8 : 3) },
      { name: say('web.addresses'), all: only((flue?.site ?? []).map((s) => ({ key: `site:${s.host}`, lead: <Badge icon="network" tint="green" />, title: nameOf(s.host), note: say('find.webAddressDevice'), run: (from: Spot) => openApp('web', from) })), parts.length ? 8 : 2) },
      { name: say('arrange.folders'), all: only([...new Map(folders.map((f) => [f.key, f])).values()], parts.length ? 6 : 2) },
      { name: say('find.settingsMore'), all: only(SETTINGS, parts.length ? 10 : 4) },
      { name: say('find.schedule'), all: only(jobs.filter((j) => j.group === 'mine' || parts.length).map((j) => ({ key: `job:${j.id}`, lead: <Badge icon="clock" tint="amber" />, title: j.title, note: j.schedule ? describeSchedule(j.schedule) : j.when, words: j.command ?? '', run: (from: Spot) => openApp('schedule', from) })), parts.length ? 6 : 2) },
    ].filter((g) => g.all.length)
  }, [words, services, flue, jobs, pins, as, home])
}

export function FindLayer() {
  const on = useLayers((s) => s.find)
  const layer = useRef<HTMLDivElement>(null)
  useBack(on, () => showFind(false))
  useLayoutEffect(() => {
    let part = 0
    const face = document.querySelector<HTMLElement>('.home-face')!
    const set = (to: number) => {
      part = to
      layer.current!.style.transform = to === 1 ? 'none' : `translateY(${(1 - Math.min(1, to)) * 100}%)`
      // Whoever leaves the search for an app comes back to a home screen as it was, so only an open search dims it.
      const dims = to > 0.001 && !useNav.getState().app
      face.style.opacity = dims ? String(1 - Math.min(1, to) * 0.9) : ''
      face.style.transform = dims ? `scale(${1 - Math.min(1, to) * 0.06})` : ''
    }
    set(0)
    pulls.find = {
      set,
      run(open, ms = 440) {
        const from = part
        const [was, dim, small] = [layer.current!.style.transform, face.style.opacity || '1', face.style.transform || 'none']
        if (!open && !from) return
        set(open ? 1 : 0.0001)
        const all = [move(layer.current, [{ transform: from ? was : 'translateY(100%)' }, { transform: open ? 'none' : 'translateY(100%)' }], ms, OUT), ...(useNav.getState().app ? [] : [move(face, [{ opacity: dim, transform: small }, { opacity: open ? 0.1 : 1, transform: open ? 'scale(.94)' : 'none' }], ms)])]
        void whileMoving(all).then(() => { if (part < 0.01) set(0) })
      },
    }
    return () => { delete pulls.find }
  }, [])
  // Over the home screen it follows the finger, so it is there before you see it.
  return <div ref={layer} className="find" inert={!on} role="dialog" aria-label={say('bar.search')}><Search on={on} /></div>
}

function Search({ on }: { on: boolean }) {
  const [text, setText] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const host = useApp((s) => s.info!.host)
  const words = useDeferredValue(text).trim()
  const found = useFound(words)
  const order = useNav((s) => s.order)
  useEffect(() => { if (on) return () => { setText(''); input.current?.blur() } }, [on])
  const fits = (app: AppId) => ` ${nameOfApp(app).toLowerCase()}`.includes(` ${words.toLowerCase()}`)
  const apps = words ? [...ALL, ...fromStore()].filter(fits).slice(0, 5) : [...new Set([...order, 'services', 'files', 'monitor', 'settings', 'web'] as AppId[])].slice(0, 5)
  const go = (run: (from: Spot) => void) => (e: { currentTarget: Element }) => { const { x, y, width: w, height: h } = e.currentTarget.getBoundingClientRect(); buzz(6); run({ x, y, w, h }) }
  return (
    <>
      <form className="find-top" onSubmit={(e) => { e.preventDefault(); layerFirst(e.currentTarget.parentElement!) }}>
        <label><Icon name="search" size={21} /><input ref={input} type="search" enterKeyHint="go" value={text} onChange={(e) => setText(e.target.value)} placeholder={say('find.search', { host })} aria-label={say('find.search', { host })} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} /></label>
        <IconButton icon="close" label={say('find.closeSearch')} className="round" onClick={() => (text ? setText('') : showFind(false))} />
      </form>
      <div className="find-body">
        {apps.length > 0 && <div className="find-apps">{apps.map((app) => <button key={app} data-first onClick={go((from) => openApp(app, from))}><span className="sign"><AppSign app={app} /></span>{nameOfApp(app)}</button>)}</div>}
        {found.map((g) => (
          <section key={g.name}><h2 className="head">{g.name}</h2>
            <div className="card list">{g.all.map((f) => <button key={f.key} data-first className="row" onClick={go(f.run)}>{f.lead}<span className="row-text"><b>{f.title}</b><small>{f.note}</small></span><Next /></button>)}</div>
          </section>
        ))}
        {!apps.length && !found.length && <p className="find-none">{say('find.nothingHereCalled', { words })}</p>}
      </div>
    </>
  )
}
const layerFirst = (layer: Element) => layer.querySelector<HTMLButtonElement>('[data-first]')?.click()
