/** What the Mac, Linux and Windows do differently on the screen. */

export type System = 'mac' | 'linux' | 'windows'

export const systemOf = (userAgent: string): System => (/Windows/.test(userAgent) ? 'windows' : /Linux|X11/.test(userAgent) ? 'linux' : 'mac')

/** The demo on the website shows the app as on a Mac, whoever looks at it. */
export const SYSTEM: System = import.meta.env.VITE_DEMO || typeof navigator === 'undefined' ? 'mac' : systemOf(navigator.userAgent)
export const isMac = SYSTEM === 'mac'

/** Where the windows of apps from the Store come from. See src-tauri/src/closed.rs. */
export const BOX = SYSTEM === 'windows' || (typeof navigator !== 'undefined' && /Android/.test(navigator.userAgent)) ? 'http://box.localhost' : 'box://localhost'

/** What the app calls the computer it runs on: "this Mac" or "this computer". */
export const COMPUTER = isMac ? 'Mac' : 'computer'
/** What shows a file in its folder. */
export const SHOW_FILE = { mac: 'Show in Finder', linux: 'Open its folder', windows: 'Show in Explorer' }[SYSTEM]
/** Why some of the files of a device can't be saved here. */
export const CANT_KEEP = { mac: "A Mac can't keep two names that differ only in capital letters.", linux: "This disk can't keep these names.", windows: "Windows can't keep links, some special characters, or two names that differ only in capital letters." }[SYSTEM]
/** Where the system keeps passwords, as in "Save it in …". */
export const KEYCHAIN = { mac: "the Mac's keychain", linux: 'your keyring', windows: 'the Credential Manager of Windows' }[SYSTEM]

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
