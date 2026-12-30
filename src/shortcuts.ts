/**
 * The shortcuts of the Mac's menu bar, for Linux and Windows, where the app has no such bar. In a terminal Ctrl and a
 * letter belong to the shell, so there they need Shift too. Elsewhere Shift makes another shortcut of it, such as a new folder.
 */
import { isMac } from './system'

const ITEMS: Record<string, string> = { n: 'terminal', t: 'tab', r: 'refresh', s: 'save', w: 'close', q: 'quit' }

interface Press { key: string; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean }

/** What a key asks for, by its name in the menu. */
export function itemFor(e: Press, inTerminal: boolean): string | null {
  if (e.altKey || e.metaKey) return null
  if (e.key === 'F5') return 'refresh'
  if (!e.ctrlKey || e.shiftKey !== inTerminal) return null
  return ITEMS[e.key.toLowerCase()] ?? null
}

let act: (item: string) => void = () => {}
/** From the window of an app of the Store. That one may not end Pi Remote. On a Mac the menu bar hears these keys itself. */
export function pressFromFrame(e: Press) {
  const item = itemFor(e, false)
  if (!isMac && item && item !== 'quit') act(item)
}

export function watchShortcuts(run: (item: string) => void) {
  act = run
  if (isMac) return
  // Before anything on the page sees it. The web view would read F5 or Ctrl-R as "load the page again".
  window.addEventListener('keydown', (e) => {
    const item = itemFor(e, !!(e.target as Element).closest?.('.shell'))
    if (!item) return
    e.preventDefault()
    e.stopPropagation()
    if (!e.repeat) run(item)
  }, true)
}
