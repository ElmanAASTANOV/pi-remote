/** What the Mac, Linux and Windows do differently on the screen. */

export type System = 'mac' | 'linux' | 'windows'

export const systemOf = (userAgent: string): System => (/Windows/.test(userAgent) ? 'windows' : /Linux|X11/.test(userAgent) ? 'linux' : 'mac')

/** The demo on the website shows the app as on a Mac, whoever looks at it. */
export const SYSTEM: System = import.meta.env.VITE_DEMO || typeof navigator === 'undefined' ? 'mac' : systemOf(navigator.userAgent)
export const isMac = SYSTEM === 'mac'

/** Where the windows of apps from the Store come from. See src-tauri/src/closed.rs. */
export const BOX = SYSTEM === 'windows' || (typeof navigator !== 'undefined' && /Android/.test(navigator.userAgent)) ? 'http://box.localhost' : 'box://localhost'

/** Where the app runs, for texts that differ by it. See language.ts. */
export const HERE: System | 'phone' = SYSTEM

type Keys = { metaKey: boolean; ctrlKey: boolean }
/** The key that turns another one into a command. */
export const isCommand = (e: Keys) => (isMac ? e.metaKey : e.ctrlKey)

/** A key with that one for a tooltip: "⌘R" or "Ctrl+R". */
export const shortcut = (key: string) => keysHere(`⌘${key}`)

/** The keys of a Mac as they are here: "⇧⌘N" is "Ctrl+Shift+N", and "⌘⌫" is "Delete". */
export function keysHere(keys: string): string {
  if (isMac) return keys
  if (keys === '⌘⌫') return 'Delete'
  const held = [keys.includes('⌘') && 'Ctrl', keys.includes('⌥') && 'Alt', keys.includes('⇧') && 'Shift']
  return [...held, keys.replace(/[⌘⌥⇧]/g, '')].filter(Boolean).join('+')
}

/** For lists where Shift says nothing of its own. The names of `actions` as in "cmd+a". Where there is no ⌘⌫, the Delete key does the same. */
export const plainKey = (e: Keys & { key: string }) => (!isMac && e.key === 'Delete' ? 'cmd+Backspace' : isCommand(e) ? `cmd+${e.key}` : e.key)

/** The end of a path on this computer. Those on the device always have a slash. */
export const localName = (path: string) => path.slice(Math.max(path.lastIndexOf('/'), SYSTEM === 'windows' ? path.lastIndexOf('\\') : -1) + 1)
