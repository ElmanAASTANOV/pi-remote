import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { say } from '../language'
import { closeLauncher, useLauncher } from '../launcher'
import { titleOfApp, useApps } from '../apps'
import { launchApp, useUpdates } from '../shop'
import { showMenu } from '../store'
import { carryApp, menuOf } from './DockApps'
import { AppIcon, Icon } from './icons'

/** All apps on glass in the middle of the screen, as on a Mac. */
export function Launcher() {
  const open = useLauncher((s) => s.open)
  return open ? <Glass /> : null
}

function Glass() {
  const [query, setQuery] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const words = query.trim().toLowerCase()
  // The start of any word counts.
  const fits = (name: string) => ` ${name.toLowerCase()}`.includes(` ${words}`)
  // All but the Text Editor, which needs a file to open.
  const apps = useApps().filter((app) => app !== 'editor' && fits(titleOfApp(app)))
  const updates = useUpdates().length

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    field.current?.focus()
    const outside = (e: Event) => !(e.target as Element).closest('.launcher, [data-launcher], .menu') && closeLauncher()
    addEventListener('pointerdown', outside, true)
    return () => {
      removeEventListener('pointerdown', outside, true)
      if (!document.activeElement || document.activeElement === document.body) before?.focus({ preventScroll: true })
    }
  }, [])

  const go = (run: () => void) => { closeLauncher(); run() }

  function onKey(e: KeyboardEvent) {
    e.stopPropagation()
    if (e.key === 'Escape') return query ? setQuery('') : closeLauncher()
    const all = [...box.current!.querySelectorAll<HTMLButtonElement>('.la-grid button')]
    const now = all.find((b) => b === document.activeElement)
    if (e.key === 'Enter' && e.target === field.current) {
      e.preventDefault() // or the button that gets the focus back is pressed as well
      return all[0]?.click()
    }
    const down = e.key === 'ArrowDown'
    if (!down && e.key !== 'ArrowUp' && (!now || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight'))) return
    e.preventDefault()
    if (!now) return down ? all[0]?.focus() : undefined
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') return all[all.indexOf(now) + (e.key === 'ArrowLeft' ? -1 : 1)]?.focus()
    // The nearest one in the next row, whatever number a row holds.
    const at = now.getBoundingClientRect()
    const far = (b: Element) => { const r = b.getBoundingClientRect(); return Math.abs(r.y - at.y) * 100 + Math.abs(r.x - at.x) }
    const next = all.filter((b) => { const { y } = b.getBoundingClientRect(); return down ? y > at.y + 4 : y < at.y - 4 }).sort((a, b) => far(a) - far(b))[0]
    if (next) next.focus()
    else if (!down) field.current?.focus()
  }

  return (
    <div className="launcher" role="dialog" aria-label={say('launcher.apps')} ref={box} onKeyDown={onKey}>
      <label className="la-find"><Icon name="search" size={24} /><input ref={field} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={say('launcher.apps')} aria-label={say('launcher.searchApps')} spellCheck={false} autoComplete="off" /></label>
      <div className="la-all">
        {apps.length > 0 ? (
          <div className="la-grid">
            {apps.map((app, i) => (
              <button key={app} className={words && i === 0 ? 'first' : ''} style={{ animationDelay: `${30 + i * 18}ms` }} onClick={() => go(() => launchApp(app))} onPointerDown={(e) => carryApp(e, app)}
                onContextMenu={(e) => showMenu(e, menuOf(app, closeLauncher))}><span className="la-sign"><AppIcon app={app} />{app === 'store' && updates > 0 && <b className="st-count">{updates}</b>}</span><span>{titleOfApp(app)}</span></button>
            ))}
          </div>
        ) : <p className="la-none">{say('launcher.noAppCalled', { trim: query.trim() })}</p>}
      </div>
    </div>
  )
}
