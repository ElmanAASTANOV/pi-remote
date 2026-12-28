/** Pieces that more than one screen of the Service Manager shows. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { bytes, percent, rate } from '../format'
import { phaseText, titleOf, type Runner, type Sample, type Service } from '../probe/services'
import { askToDelete, change, followLog, goTo, useServices } from '../services'
import { FLUE } from '../probe/flue'
import { ask, openApp, useApp, type MenuItem } from '../store'
import { Icon, type IconName } from './icons'
import { CODES, kindOf } from './LogView'
import { usePageVisible } from './Monitor'
import { Tile, type Tint } from './settings/parts'

export const RUNNERS: Record<Runner, { name: string; icon: IconName; tint: Tint }> = {
  node: { name: 'Node', icon: 'node', tint: 'green' },
  program: { name: 'Program', icon: 'program', tint: 'orange' },
}
export const RunnerTile = ({ runner, size }: { runner: Runner; size: number }) => <Tile icon={RUNNERS[runner].icon} tint={RUNNERS[runner].tint} size={size} />

export const Phase = ({ service: s }: { service: Service }) => <span className={`sm-phase is-${s.phase}`}><i />{phaseText(s)}</span>

/** The four things a service uses, in the order they show everywhere. Null where the device can't tell. */
export const USES = [
  { name: 'CPU', of: (s: Sample) => s.cpu, show: (s: Sample) => percent(s.cpu), atLeast: 5 },
  { name: 'Memory', of: (s: Sample) => s.memory, show: (s: Sample) => bytes(s.memory, 1024), atLeast: 1 },
  { name: 'Network', of: (s: Sample) => (s.down === null || s.up === null ? null : s.down + s.up), show: (s: Sample) => (s.down === null || s.up === null ? '–' : rate(s.down + s.up)), atLeast: 1000 },
  { name: 'Disk', of: (s: Sample) => s.read + s.write, show: (s: Sample) => rate(s.read + s.write), atLeast: 1000 },
] as const
export type Use = (typeof USES)[number]['name']

export const openFolder = (s: Service) => openApp('files', true, s.dir, s.user === useApp.getState().info!.user ? null : s.user)
export const isOn = (s: Service) => s.pid !== null || s.phase === 'waiting'

const askToStopFlue = (s: Service) => ask({
  title: 'Stop Flue?',
  text: 'All your web addresses go offline until you start it again. Your apps keep running.',
  answers: [{ label: 'Cancel' }, { label: 'Stop Flue', run: () => void change(s, 'stop') }],
})

/** What a click with the right button, or on the three dots, offers. */
export function menuFor(s: Service): MenuItem[] {
  return [
    { label: 'Open', run: () => goTo({ at: 'service', name: s.name }) },
    { label: 'Open its folder in Files', run: () => openFolder(s) },
    null,
    { label: 'Restart', disabled: !isOn(s), run: () => void change(s, 'restart') },
    { label: isOn(s) ? 'Stop' : 'Start', run: () => void change(s, isOn(s) ? 'stop' : 'start') },
    null,
    { label: 'Delete service…', run: () => askToDelete(s) },
  ]
}

/** Start or stop, and restart. With `words`, the buttons say what they do. */
export function Controls({ service: s, words = false }: { service: Service; words?: boolean }) {
  const busy = useServices((x) => x.busy.has(s.name))
  const on = isOn(s)
  const press = (what: 'start' | 'stop' | 'restart') => (e: MouseEvent) => { e.stopPropagation(); if (s.name === FLUE && what === 'stop') askToStopFlue(s); else void change(s, what) }
  const button = (what: 'start' | 'stop' | 'restart', icon: IconName, name: string) => (
    <button title={words ? undefined : name} aria-label={`${name} ${titleOf(s)}`} disabled={busy} onClick={press(what)}><Icon name={icon} size={15} />{words && name}</button>
  )
  return (
    <span className={words ? 'sm-controls words' : 'sm-controls'} aria-busy={busy}>
      {busy && <span className="spinner" />}
      {on && button('restart', 'refresh', 'Restart')}
      {on ? button('stop', 'stop', 'Stop') : button('start', 'play', 'Start')}
    </span>
  )
}

const MOST_LINES = 3000

/** The latest lines a service wrote, and each new one as it comes. Dark in both looks, like the Terminal. */
export function LiveLog({ service: { name, mine }, tools }: { service: Pick<Service, 'name' | 'mine'>; tools?: ReactNode }) {
  const [lines, setLines] = useState<string[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [words, setWords] = useState('')
  const [following, setFollowing] = useState(true)
  const box = useRef<HTMLDivElement>(null)
  const minimized = useApp((s) => !s.windows.some((w) => w.app === 'services' && !w.minimized))
  const seen = usePageVisible() && !minimized
  useEffect(() => {
    if (!seen) return // it would hold a session on the device for nothing
    // Nothing comes from an empty log, so after a while say so.
    const quiet = setTimeout(() => setLines((old) => old ?? []), 2500)
    const stop = followLog({ name, mine }, (text, fresh) => {
      const more = text.replace(CODES, '').split('\n').slice(0, -1)
      setProblem(null)
      setLines((old) => [...(fresh ? [] : (old ?? [])), ...more].slice(-MOST_LINES))
    }, setProblem)
    return () => {
      clearTimeout(quiet)
      stop()
    }
  }, [name, mine, seen])
  const find = words.trim().toLowerCase()
  const shown = useMemo(() => (find ? lines?.filter((l) => l.toLowerCase().includes(find)) : lines) ?? [], [lines, find])
  useLayoutEffect(() => {
    if (following && box.current) box.current.scrollTop = box.current.scrollHeight
  }, [shown, following])
  return (
    <section className="sm-log" aria-label={`Log of ${name}`}>
      <header>
        <b>Log</b>
        <span className={following ? 'sm-live' : 'sm-live off'}><i />{following ? 'Live' : 'Scrolled up'}</span>
        {!following && <button onClick={() => setFollowing(true)} type="button">Jump to the newest</button>}
        <label><Icon name="search" size={14} /><input type="search" placeholder="Search the log" value={words} onChange={(e) => setWords(e.target.value)} /></label>
        {tools}
      </header>
      {/* Scrolling up to read stops the following, going back to the end starts it again. */}
      <div className="sm-lines" ref={box} tabIndex={0} role="log" aria-live="off" onScroll={(e) => { const b = e.currentTarget; setFollowing(b.scrollHeight - b.scrollTop - b.clientHeight < 24) }}>
        {shown.map((l, i) => {
          const own = l.startsWith('[stoker]', 20)
          return <p key={i} className={own ? 'own' : kindOf(l)}><time title={l.slice(0, 10)}>{l.slice(11, 19)}</time>{own ? l.slice(29) : l.slice(20)}</p>
        })}
        {problem ? <p className="bad">{problem}</p>
          : lines === null ? <p className="own"><time />Reading the log…</p>
            : shown.length === 0 && <p className="own"><time />{find ? 'No line matches.' : 'Nothing here yet. What the service prints shows up here.'}</p>}
      </div>
    </section>
  )
}
