/** The home screen: how the device does, and all apps. You lay them out as you like, also into groups. */
import { say } from '../../src/language'
import { useUpdates } from '../../src/shop'
import { Activity, memo, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { explain } from '../../src/ui/errors'
import { Avatar } from '../../src/ui/Avatar'
import { draw, isDrawn } from '../../src/ui/BoardView'
import { Icon } from '../../src/ui/icons'
import { age, span } from '../../src/format'
import { useMonitor, type MonitorPage } from '../../src/monitor'
import { useMe } from '../../src/people'
import { useServices } from '../../src/services'
import { refresh, useApp } from '../../src/store'
import { useWallpaper } from '../../src/wallpaper'
import { nameOf, AppSign, isApp, type AppId } from './apps'
import { buzz } from './buzz'
import { Lost } from './Devices'
import { startGlance, stopGlance, useGlance } from './glance'
import { GroupPanel, HoldMenu } from './HomeMenus'
import { showFind, showQuick, showRecents, useLayers } from './layers'
import { useLook } from './theme'
import { isMoving, move, SPRING } from './move'
import { open, openMonitor } from './nav'
import { losesAnswers } from './phone'
import { COLUMNS, DOCK, isGroup, PLACES, usePlaces, type Item } from './places'
import { useList } from './Services'
import { useNews } from './versions'
import { useHomeTouch } from './touch'
import { isDarkWall, Wall } from './Wall'

export function useNow(every: number) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), every)
    return () => clearInterval(timer)
  }, [every])
  return now
}

export const isTroubled = (phase: string) => phase === 'failed' || phase === 'waiting'
export const useTrouble = () => useServices((s) => s.list?.services.filter((x) => isTroubled(x.phase)).length ?? 0)

/** It stays drawn below the apps, so that it is there at once when you come back. What lies below a page costs nothing. */
export function Home({ active }: { active: boolean }) {
  const wall = useWallpaper((s) => s.id)
  const dark = useLook((s) => s.dark)
  const off = useGlance((s) => s.off)
  const recents = useLayers((s) => s.recents)
  const box = useRef<HTMLDivElement>(null)
  useHomeTouch(box, active)
  // The readings start once the way here is over, since each of them draws something.
  const [rests, setRests] = useState(active)
  useEffect(() => {
    if (!active) return setRests(false)
    const timer = setTimeout(() => setRests(true), 500)
    return () => clearTimeout(timer)
  }, [active])
  return (
    <div ref={box} className={`home${isDarkWall(wall, dark) ? ' on-dark' : ''}${off ? ' is-off' : ''}`} inert={!active || recents}>
      <Activity mode={rests ? 'visible' : 'hidden'}><Readings /></Activity>
      <div className="home-wall"><Wall /><div className="home-shade" /></div>
      <div className="home-face">
        <Head />
        <Gauges />
        <div className="home-trouble"><Trouble /></div>
        <div className="home-find">
          <button className="find-pill" onClick={() => { buzz(6); showFind(true) }}><Icon name="search" size={20} /><FindHint /></button>
          <button className="glass-round" aria-label={say('home.openApps')} onClick={showRecents}><Stack /></button>
        </div>
        <Icons />
      </div>
      <GroupPanel />
      <HoldMenu />
    </div>
  )
}
const Stack = () => <svg width="21" height="21" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="6.5" width="10.5" height="10.5" rx="2.6" /><path d="M7 3.500h6.800A2.700 2.700 0 0 1 16.500 6.200V13" /></svg>
const Controls = () => <svg width="24" height="24" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><rect x="2.8" y="3.8" width="14.4" height="5.4" rx="2.7" /><circle cx="14.300" cy="6.500" r=".9" /><rect x="2.800" y="11" width="14.400" height="5.400" rx="2.700" /><circle cx="5.700" cy="13.700" r=".9" /></svg>
const FindHint = () => <>{say('home.search', { host: useApp((s) => s.info!.host) })}</>

/** Asks the device only while the home screen is in sight. */
function Readings() {
  const { live, takenAt } = useApp()
  const away = useApp((s) => !!s.away)
  const { every, paused } = useMonitor()
  const model = useApp((s) => s.info!.model)
  useList(true)
  // Ready before somebody opens a page that shows it, and at a time when nothing moves.
  useEffect(() => {
    if (isDrawn(model)) return
    let timer: ReturnType<typeof setTimeout>
    const later = () => { timer = setTimeout(() => (isMoving() ? later() : draw(model)), 4000) }
    later()
    return () => clearTimeout(timer)
  }, [model])
  useEffect(() => {
    if (!live || away) return
    const check = () => (document.hidden ? stopGlance() : startGlance(every, paused))
    check()
    document.addEventListener('visibilitychange', check)
    return () => { document.removeEventListener('visibilitychange', check); stopGlance() }
  }, [live, away, every, paused, paused && takenAt])
  return null
}

function Head() {
  const { info, live, takenAt, reading, error, device, away, login, hostKey } = useApp()
  const me = useMe()
  const bad = useTrouble()
  const now = useNow(10_000)
  if (!info || !device) return null
  const waits = login || hostKey
  const problem = error && !waits
  const on = info.bootedAt ? span(info.clock.now + (now - takenAt) - info.bootedAt) : null
  const state = away ? (away.gone ? say('home.startingAgain') : say('home.shuttingProgramsDown'))
    : waits ? say('home.waitsForYou') : problem ? say('home.notReachable') : !live ? (reading ? say('home.connectingFrom', { now: age(now - takenAt) }) : say('home.lastSeen', { now: age(now - takenAt) }))
      : bad ? say('services.needLook', { n: bad }) : on ? say('home.allFineFor', { span: on }) : say('home.allFine')
  const tone = problem || away ? 'bad' : !live || bad || waits ? 'old' : 'good'
  return (
    <header className="home-head">
      <div><h1>{info.host}</h1><p role="status"><i className={`beat ${tone}`} /><span>{state}</span></p></div>
      <button className="glass-round" aria-label={say('home.controlPanel')} onClick={() => showQuick(true)}><Controls /></button>
      <button className="me-round" aria-label={say('home.whoUsesAppNow', { name: me.name })} onClick={() => open({ is: 'users' })}><Avatar name={me.name} about={me.about} size={42} /></button>
    </header>
  )
}

/** Fills up as far as the thing it stands for. While the device is off, it runs out and the number rolls down to 0. */
function Gauge({ name, amount, unit = '%', part, high = 0.9, to }: { name: string; amount: number | null; unit?: string; part: number | null; high?: number; to: MonitorPage }) {
  const off = useGlance((s) => s.off)
  const shown = off ? 0 : amount === null ? null : Math.round(amount)
  const full = off || part === null ? 0 : Math.max(0, Math.min(1, part))
  const bad = part !== null && full >= high
  // It makes waves only when it rises or falls by much. What moves all the time keeps the whole screen busy.
  const wave = useRef<SVGSVGElement>(null)
  const level = useRef(-1)
  useLayoutEffect(() => {
    const much = Math.abs(full - level.current) >= 0.08
    wave.current!.parentElement!.classList.toggle('flows', much)
    if (!much) return
    level.current = full
    void move(wave.current, [{ transform: 'none' }, { transform: 'translateX(-50%)' }], 2600, 'cubic-bezier(.2, .5, .5, 1)')
  }, [full])
  return (
    <button className={bad ? 'cup high' : 'cup'} style={{ '--part': full } as CSSProperties} aria-label={say(bad ? 'home.showsHigh' : 'home.showsNow', { name, value: off || shown === null ? say('home.noReading') : shown + unit })} onClick={() => { buzz(8); openMonitor(to) }}>
      <span className="drop"><i className="water"><svg ref={wave} viewBox="0 0 200 100" preserveAspectRatio="none" aria-hidden="true"><path d="M0 7q25-9 50 0t50 0 50 0 50 0V100H0z" /></svg></i>
        {shown === null ? <b>–</b> : <b className="rolls" style={{ '--n': shown } as CSSProperties}><small>{unit}</small></b>}</span>
      {name}
    </button>
  )
}

function Gauges() {
  const info = useApp((s) => s.info!)
  const now = useGlance((s) => s.now)
  const disk = now?.disk ?? info.volumes.find((v) => v.mount === '/') ?? info.volumes[0]
  const memory = now?.memory ?? info.memory
  const heat = now?.heat ?? info.temperature
  const used = memory && 1 - memory.available / memory.total
  const full = disk ? disk.used / (disk.used + disk.free) : null
  return (
    <div className="cups">
      <Gauge name={say('about.processor')} amount={now?.cpu == null ? null : now.cpu * 100} part={now?.cpu ?? null} to="cpu" />
      <Gauge name={say('home.memory')} amount={used && used * 100} part={used} to="memory" />
      <Gauge name={say('monitor.storage')} amount={full && full * 100} part={full} to="storage" />
      <Gauge name={say('home.heat')} amount={heat} unit="°" part={heat === null ? null : heat / 85} high={0.88} to="cpu" />
    </div>
  )
}

/** Why the device does not answer, and what to do. */
function Trouble() {
  const { error, device, away, login, hostKey, reading } = useApp()
  if (!error || !device || away || login || hostKey) return null
  if (losesAnswers(error.message)) return <section className="home-problem"><Lost device={device} again={() => void refresh()} /></section>
  const problem = explain(error, device)
  return <section className="home-problem" role="alert"><b>{problem.title}</b><p>{problem.advice}</p><button className="strong" disabled={reading} onClick={() => void refresh()}>{reading && <i className="spinner" />}{say('appWindow.tryAgain')}</button></section>
}

// ---- the apps

const cell = (place: number): CSSProperties => ({ gridArea: `${place >= DOCK ? 5 : Math.floor(place / COLUMNS) + 1} / ${(place % COLUMNS) + 1}` })

/** What needs a look, by app. */
function useCounts(): Partial<Record<AppId, number>> {
  return { services: useTrouble(), settings: useNews() ? 1 : 0, store: useUpdates().length }
}

function Icons() {
  const layout = usePlaces()
  const joining = useLayers((s) => s.joining)
  const counts = useCounts()
  const box = useRef<HTMLDivElement>(null)
  const was = useRef(new Map<string, [number, number]>())
  // What lies elsewhere now glides there from where it was.
  useLayoutEffect(() => {
    const next = new Map<string, [number, number]>()
    for (const e of box.current!.querySelectorAll<HTMLElement>('[data-item]')) {
      const item = e.dataset.item!
      const at: [number, number] = [e.offsetLeft, e.offsetTop]
      const before = was.current.get(item)
      next.set(item, at)
      if (!was.current.size || e.dataset.landed) { delete e.dataset.landed; continue }
      if (!before) void move(e, [{ transform: 'scale(.3)', opacity: 0 }, { transform: 'none', opacity: 1 }], 460, SPRING)
      else if (before[0] !== at[0] || before[1] !== at[1]) void move(e, [{ transform: `translate(${before[0] - at[0]}px, ${before[1] - at[1]}px)` }, { transform: 'none' }], 420, SPRING)
    }
    was.current = next
  }, [layout])
  return (
    <div className={joining ? 'icons choose' : 'icons'} ref={box}>
      <i className="dock-plate" />
      {Array.from({ length: PLACES }, (_, n) => <i key={n} className="place" data-place={n} style={cell(n)} />)}
      {(Object.keys(layout.at) as Item[]).toSorted((a, b) => layout.at[a]! - layout.at[b]!).map((item) => {
        const apps = isGroup(item) ? layout.groups[item]!.apps : isApp(item) ? [item] : []
        return <Sign key={item} item={item} place={layout.at[item]!} count={apps.reduce((all, a) => all + (counts[a] ?? 0), 0)} name={isGroup(item) ? layout.groups[item]!.name : isApp(item) ? nameOf(item) : ''} apps={apps.join(' ')} waits={joining === item} />
      })}
    </div>
  )
}

const Sign = memo(function Sign({ item, place, name, apps, count, waits }: { item: Item; place: number; name: string; apps: string; count: number; waits: boolean }) {
  const all = apps.split(' ') as AppId[]
  let drawing: ReactNode
  if (isGroup(item)) drawing = <span className="group-sign">{all.slice(0, 4).map((a) => <AppSign key={a} app={a} />)}</span>
  else drawing = <AppSign app={all[0]!} />
  return (
    <button className={waits ? 'app waits' : 'app'} data-item={item} data-apps={apps} style={cell(place)} aria-label={isGroup(item) ? (count ? say('home.groupAppsNews', { name, n: all.length, news: count }) : say('home.groupApps', { name, n: all.length })) : count ? say('home.appNews', { name, n: count }) : name} aria-haspopup={isGroup(item) ? 'dialog' : undefined}>
      <span className="sign">{drawing}{count > 0 && <i className="count">{count}</i>}</span>
      {place < DOCK && <span className={`app-name${name.length > 12 ? ' long' : ''}`}>{name}</span>}
    </button>
  )
})
