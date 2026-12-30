/** What src/system.ts of the desktop app says about a computer, said about a phone. vite.config.ts puts this in its place. */

export type System = 'mac' | 'linux' | 'windows'

export const systemOf = (_userAgent: string): System => 'linux'
/** Android is a Linux as far as the shared files want to know. */
export const SYSTEM: System = 'linux'
export const isMac = false

/** Where the windows of apps from the Store come from. See src-tauri/src/closed.rs. */
export const BOX = 'http://box.localhost'

export const COMPUTER = 'phone'
export const SHOW_FILE = 'Open'
export const CANT_KEEP = "This phone can't keep these names."
export const KEYCHAIN = 'the safe of this phone'

type Keys = { metaKey: boolean; ctrlKey: boolean }
export const isCommand = (e: Keys) => e.ctrlKey
/** A phone has no keys to name in a tooltip. */
export const shortcut = (_key: string) => ''
export const keysHere = (_keys: string) => ''
export const plainKey = (e: Keys & { key: string }) => (isCommand(e) ? `cmd+${e.key}` : e.key)

export const localName = (path: string) => path.slice(path.lastIndexOf('/') + 1)
