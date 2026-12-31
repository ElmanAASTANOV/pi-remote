/** Parts that Files and the sheet that picks a file for an app have in common. */
import { useEffect, useRef, type CSSProperties, type RefObject } from 'react'
import { say } from '../../language'
import { mounted } from '../../disks'
import { crumbs } from '../../files'
import type { View } from '../../filesView'
import { fileName, useApp } from '../../store'
import { keysHere } from '../../system'
import { Icon, ItemIcon, type IconName } from '../icons'

const VIEWS: { id: View; name: string; icon: IconName }[] = [
  { id: 'icons', name: say('bar.icons'), icon: 'icons' },
  { id: 'list', name: say('bar.list'), icon: 'list' },
  { id: 'columns', name: say('bar.columns'), icon: 'columns' },
  { id: 'gallery', name: say('bar.gallery'), icon: 'gallery' },
]

/** `most` leaves out the last ones. */
export function ViewSwitch({ view, setView, most = VIEWS.length }: { view: View; setView: (view: View) => void; most?: number }) {
  return (
    <div className="fs-views" role="radiogroup" aria-label={say('bar.view')} style={{ '--at': VIEWS.findIndex((v) => v.id === view) } as CSSProperties}>
      {VIEWS.slice(0, most).map((v, i) => <button key={v.id} type="button" role="radio" aria-checked={view === v.id} aria-label={v.name} title={`${v.name} (${keysHere(`⌘${i + 1}`)})`} onClick={() => setView(v.id)}><Icon name={v.icon} /></button>)}
    </div>
  )
}

export function SearchBox({ box, needle, setNeedle, leave }: { box: RefObject<HTMLInputElement | null>; needle: string; setNeedle: (needle: string) => void; /** The keys go back to the list. */ leave: () => void }) {
  return (
    <label className={needle ? 'fs-search on' : 'fs-search'}>
      <Icon name="search" size={15} />
      <input ref={box} placeholder={say('bar.search')} aria-label={say('bar.searchFolder')} value={needle} spellCheck={false} autoCorrect="off" autoCapitalize="off" onChange={(e) => setNeedle(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape') setNeedle(''); if (e.key === 'Escape' || e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); leave() } }} />
      {needle && <button type="button" aria-label={say('bar.clearSearch')} onClick={() => setNeedle('')}><Icon name="close" size={11} /></button>}
    </label>
  )
}

/** The way from the top to this folder. */
export function PathBar({ here, home, as, go }: { here: string; home: string | null; as: string | null; go: (path: string) => void }) {
  const info = useApp((s) => s.info!)
  const disks = mounted(info)
  const nameFor = (path: string) => (path === '/' ? info.host : (disks.find((d) => d.volume.mount === path)?.name ?? fileName(path)))
  return (
    <nav className="fs-path" aria-label={say('bar.path')}>
      {crumbs(here).filter((c) => c.path === '/' || c.path !== '/mnt').map((c, i) => (
        <span key={c.path}>
          {i > 0 && <Icon name="chevron" size={9} />}
          <button type="button" title={c.path} data-drop={c.path} data-as={as ?? undefined} data-opens="" onClick={() => c.path !== here && go(c.path)}>
            {c.path === '/' ? <Icon name="board" size={14} /> : disks.some((d) => d.volume.mount === c.path) ? <Icon name="usb" size={14} /> : <ItemIcon name={c.path === home ? '~' : c.name} drawing="folder" />}
            {nameFor(c.path)}
          </button>
        </span>
      ))}
    </nav>
  )
}

/** Draws more of a long list once its end comes near. */
export function More({ show }: { show: () => void }) {
  const mark = useRef<HTMLDivElement>(null)
  const run = useRef(show)
  run.current = show
  useEffect(() => {
    const watch = new IntersectionObserver((all) => all.some((e) => e.isIntersecting) && run.current(), { rootMargin: '600px' })
    watch.observe(mark.current!)
    return () => watch.disconnect()
  })
  return <div ref={mark} className="fs-more"><span className="spinner" /></div>
}

/** The item next to `at` in the direction of an arrow key, by where the items stand on the screen. */
export function beside(box: HTMLElement, at: string, key: string): string | null {
  const all = [...box.querySelectorAll<HTMLElement>('[data-name]')].map((el) => ({ name: el.dataset.name!, box: el.getBoundingClientRect() }))
  const from = all.find((i) => i.name === at)?.box
  if (!from) return null
  const down = key === 'ArrowDown'
  let best: { name: string; far: number } | null = null
  for (const { name, box: r } of all) {
    const y = down ? r.top - from.top : from.top - r.top
    if (y < 4) continue
    const far = y * 10_000 + Math.abs(r.left - from.left)
    if (!best || far < best.far) best = { name, far }
  }
  return best?.name ?? null
}
