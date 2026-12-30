/** The search: apps, pages, settings, services, jobs, addresses and files. It comes from below, close to the thumb. */
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { nameOf, useFlue } from '../../src/flue'
import { pinsOf, usePins } from '../../src/pins'
import { describeSchedule } from '../../src/probe/cron'
import { phaseText, titleOf } from '../../src/probe/services'
import { useServices } from '../../src/services'
import { useApp } from '../../src/store'
import { Icon, type IconName } from '../../src/ui/icons'
import { useMonitor, type MonitorPage } from '../../src/monitor'
import { ALL, APPS, AppSign, type AppId } from './apps'
import { buzz } from './buzz'
import { pulls, showFind, useLayers } from './layers'
import { move, OUT, SPRING, whileMoving } from './move'
import { open, openApp, useBack, useNav, type Page, type Spot } from './nav'
import { Badge, IconButton, Next, type Tint } from './parts'

interface Found { key: string; lead: ReactNode; title: string; note: string; words?: string; run: (from: Spot) => void }
const page = (icon: IconName, tint: Tint, title: string, note: string, to: Page, words = ''): Found => ({ key: `page:${title}`, lead: <Badge icon={icon} tint={tint} />, title, note, words, run: (from) => open(to, undefined, from) })
const watch = (icon: IconName, tint: Tint, title: string, to: MonitorPage, words: string): Found => ({ key: `watch:${title}`, lead: <Badge icon={icon} tint={tint} />, title, note: 'In Monitor', words, run: (from) => { useMonitor.setState({ page: to, log: null }); openApp('monitor', from) } })

const SETTINGS = [
  page('wifi', 'blue', 'Wi-Fi and network', 'Networks in reach, addresses', { is: 'network' }, 'router dns ip password wlan'),
  page('bluetooth', 'blue', 'Bluetooth', 'Speakers, keyboards and more', { is: 'bluetooth' }, 'headphones pair'),
  page('vpn', 'green', 'VPN', 'WireGuard, OpenVPN, Tailscale', { is: 'vpn' }, 'zerotier tunnel'),
  page('shield', 'berry', 'Firewall', 'Who may reach which port', { is: 'firewall' }, 'internet security'),
  page('key', 'violet', 'SSH', 'Who may sign in, and how', { is: 'ssh' }, 'password port login'),
  page('people', 'violet', 'Users', 'People and their rights', { is: 'users' }, 'accounts administrator password'),
  page('storage', 'teal', 'Storage and disks', 'What takes up the room', { is: 'storage' }, 'usb eject format space'),
  page('cpu', 'brick', 'Hardware', 'Speed, interfaces and pins', { is: 'hardware' }, 'gpio i2c spi camera overclock mhz'),
  page('clock', 'amber', 'Date and time', 'Clock and time zone', { is: 'time' }, 'ntp'),
  page('picture', 'violet', 'Wallpaper', 'The picture behind your apps', { is: 'wallpaper' }, 'background volcano harbour'),
  page('halfMoon', 'slate', 'Look and safety', 'Light or dark, and your fingerprint', { is: 'look' }, 'theme night'),
  page('download', 'green', 'App updates', 'New versions of Pi Remote', { is: 'updates' }, 'version github upgrade install'),
  page('gear', 'slate', 'System services', 'What Linux runs by itself', { is: 'units' }, 'systemd units'),
  page('log', 'teal', 'Log of the system', 'All that the device wrote down', { is: 'logs', unit: '' }, 'journal errors messages'),
  page('lock', 'green', 'Secure addresses', 'https for your apps', { is: 'https' }, 'certificate tls'),
  watch('heat', 'brick', 'Heat and processor', 'cpu', 'temperature cores cpu load fan'),
  watch('memory', 'teal', 'Memory', 'memory', 'ram swap'),
  watch('list', 'teal', 'Processes', 'processes', 'programs tasks end kill'),
  watch('network', 'teal', 'Traffic', 'network', 'download upload speed'),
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
    const folders = [...pins.map((p) => folder(p, p.slice(p.lastIndexOf('/') + 1) || 'Whole device')), ...(home ? [folder(`${home}/Documents`, 'Documents'), folder(`${home}/Downloads`, 'Downloads'), folder(`${home}/Pictures`, 'Pictures')] : []), folder('/etc', 'Configuration'), folder('/', 'Whole device')]
    return [
      { name: 'Services', all: only((services ?? []).map((s) => ({ key: `service:${s.name}`, lead: <Badge icon="program" tint={s.phase === 'running' ? 'green' : s.phase === 'stopped' ? 'slate' : 'brick'} />, title: titleOf(s), note: phaseText(s), words: s.name, run: (from: Spot) => open({ is: 'service', name: s.name }, 'services', from) })), parts.length ? 8 : 3) },
      { name: 'Addresses', all: only((flue?.site ?? []).map((s) => ({ key: `site:${s.host}`, lead: <Badge icon="network" tint="green" />, title: nameOf(s.host), note: 'A web address of this device', run: (from: Spot) => openApp('web', from) })), parts.length ? 8 : 2) },
      { name: 'Folders', all: only([...new Map(folders.map((f) => [f.key, f])).values()], parts.length ? 6 : 2) },
      { name: 'Settings and more', all: only(SETTINGS, parts.length ? 10 : 4) },
      { name: 'Schedule', all: only(jobs.filter((j) => j.group === 'mine' || parts.length).map((j) => ({ key: `job:${j.id}`, lead: <Badge icon="clock" tint="amber" />, title: j.title, note: j.schedule ? describeSchedule(j.schedule) : j.when, words: j.command ?? '', run: (from: Spot) => openApp('schedule', from) })), parts.length ? 6 : 2) },
    ].filter((g) => g.all.length)
  }, [words, services, flue, jobs, pins, as, home])
}

export function FindLayer() {
  const on = useLayers((s) => s.find)
  const layer = useRef<HTMLDivElement>(null)
  useBack(on, () => showFind(false))
  useLayoutEffect(() => {
    let part = 0
    const face = () => (useNav.getState().app ? null : document.querySelector<HTMLElement>('.home-face'))
    const set = (to: number) => {
      part = to
      layer.current!.style.visibility = to > 0 ? 'visible' : 'hidden'
      layer.current!.style.transform = to === 1 ? 'none' : `translateY(${(1 - Math.min(1, to)) * 100}%)`
      const f = face()
      if (f) { f.style.opacity = to ? String(1 - Math.min(1, to) * 0.9) : ''; f.style.transform = to ? `scale(${1 - Math.min(1, to) * 0.06})` : '' }
    }
    set(0)
    pulls.find = {
      set,
      run(open, ms = 440) {
        const from = part
        const f = face()
        const [was, dim, small] = [layer.current!.style.transform, f?.style.opacity || '1', f?.style.transform || 'none']
        if (!open && !from) return
        set(open ? 1 : 0.0001)
        const all = [move(layer.current, [{ transform: from ? was : 'translateY(100%)' }, { transform: open ? 'none' : 'translateY(100%)' }], ms, OUT), move(f, [{ opacity: dim, transform: small }, { opacity: open ? 0.1 : 1, transform: open ? 'scale(.94)' : 'none' }], ms)]
        if (open && from < 0.3) [...layer.current!.querySelectorAll('.find-apps > *')].forEach((k, i) => all.push(move(k, [{ transform: 'translateY(40px) scale(.7)', opacity: 0 }, { transform: 'none', opacity: 1 }], 520, SPRING, 80 + i * 40)))
        void whileMoving(all).then(() => { if (part < 0.01) set(0) })
      },
    }
    return () => { delete pulls.find }
  }, [])
  // Over the home screen it follows the finger, so it is there before you see it.
  return <div ref={layer} className="find" inert={!on} role="dialog" aria-label="Search"><Search on={on} /></div>
}

function Search({ on }: { on: boolean }) {
  const [text, setText] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const host = useApp((s) => s.info!.host)
  const words = useDeferredValue(text).trim()
  const found = useFound(words)
  const order = useNav((s) => s.order)
  useEffect(() => { if (on) return () => { setText(''); input.current?.blur() } }, [on])
  const fits = (app: AppId) => ` ${APPS[app].toLowerCase()}`.includes(` ${words.toLowerCase()}`)
  const apps = words ? ALL.filter(fits).slice(0, 5) : [...new Set([...order, 'services', 'files', 'monitor', 'settings', 'web'] as AppId[])].slice(0, 5)
  const go = (run: (from: Spot) => void) => (e: { currentTarget: Element }) => { const { x, y, width: w, height: h } = e.currentTarget.getBoundingClientRect(); buzz(6); run({ x, y, w, h }) }
  return (
    <>
      <form className="find-top" onSubmit={(e) => { e.preventDefault(); layerFirst(e.currentTarget.parentElement!) }}>
        <label><Icon name="search" size={21} /><input ref={input} type="search" enterKeyHint="go" value={text} onChange={(e) => setText(e.target.value)} placeholder={`Search ${host}`} aria-label={`Search ${host}`} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} /></label>
        <IconButton icon="close" label="Close the search" className="round" onClick={() => (text ? setText('') : showFind(false))} />
      </form>
      <div className="find-body">
        {apps.length > 0 && <div className="find-apps">{apps.map((app) => <button key={app} data-first onClick={go((from) => openApp(app, from))}><span className="sign"><AppSign app={app} /></span>{APPS[app]}</button>)}</div>}
        {found.map((g) => (
          <section key={g.name}><h2 className="head">{g.name}</h2>
            <div className="card list">{g.all.map((f) => <button key={f.key} data-first className="row" onClick={go(f.run)}>{f.lead}<span className="row-text"><b>{f.title}</b><small>{f.note}</small></span><Next /></button>)}</div>
          </section>
        ))}
        {!apps.length && !found.length && <p className="find-none">Nothing here is called “{words}”.</p>}
      </div>
    </>
  )
}
const layerFirst = (layer: Element) => layer.querySelector<HTMLButtonElement>('[data-first]')?.click()
