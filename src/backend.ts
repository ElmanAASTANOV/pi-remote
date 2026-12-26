/** Everything the screen asks of the Mac side. The demo version answers with made-up data. */
import type { ByHand } from './probe/address'
import { track } from './waiting'

export interface Device {
  id: string
  name: string
  target: string
  user: string | null
  port: number | null
  source: 'config' | 'saved'
}

export interface Snapshot {
  text: string
  takenAt: number
  elapsedMs: number
}

export interface HostKey {
  host: string
  fingerprints: string[]
}

export interface SshError {
  kind:
    | 'hostKeyUnknown' | 'hostKeyChanged' | 'auth' | 'needsLogin' | 'notFound' | 'unreachable' | 'dropped'
    | 'missing' | 'denied' | 'exists' | 'changed' | 'notText' | 'tooLarge' | 'noTrash' | 'stopped'
    | 'needsPassword' | 'wrongPassword' | 'noAdmin'
    | 'other'
  message: string
  /** Who may do it, if this user may not. */
  helper?: string
}

/** A device, and the user to act as there. Null means the one who signed in. */
export interface Target {
  id: string
  as: string | null
}

export type EntryKind = 'folder' | 'file' | 'link' | 'other'

export interface Entry {
  name: string
  kind: EntryKind
  /** Where a link points, and what is there. Null for a broken link. */
  target: string | null
  targetKind: EntryKind | null
  /** Permissions as chmod takes them, such as "644". */
  mode: string
  size: number
  modified: number
  owner: string
  group: string
  usable: boolean
}

export interface Folder {
  path: string
  writable: boolean
  /** Who may write here, if this user may not. */
  helper: string | null
  entries: Entry[]
  more: boolean
}

export interface TextFile {
  text: string
  version: string
  writable: boolean
  helper: string | null
}

export interface Saved {
  version: string
  /** Where the old version went. Only when saving as root. */
  backup: string | null
}

export interface Failure {
  name: string
  kind: SshError['kind']
  message: string
}

/** Light or dark screens. "auto" follows the Mac. */
export type Look = 'auto' | 'light' | 'dark'

export interface Trashed {
  trashName: string
  from: string
}

export interface TrashItem extends Trashed {
  /** The device's own time, as 2026-12-24T10:30:00. */
  deleted: string
  isFolder: boolean
}

export interface UploadRequest {
  upload: number
  /** Full paths on the Mac. */
  paths: string[]
  folder: string
  /** Make the folder if it isn't there yet. */
  create: boolean
  /** Move old items with the same name to the Trash. Otherwise the new ones get a number. */
  replace: boolean
}

/** A Wi-Fi network to save on the device. */
export interface NewNetwork {
  name: string
  /** Empty for an open network. */
  password: string
  onlyWpa3: boolean
  hidden: boolean
  /** Join it by itself when it is in reach. */
  auto: boolean
  /** Among networks in reach, the highest number goes first. 0 is normal. */
  priority: number
  /** Null when the router gives out the address. */
  byHand: ByHand | null
}

/** What can be changed about a saved network. A null password stays as it is. */
export type WifiEdit = Pick<NewNetwork, 'hidden' | 'auto' | 'priority' | 'byHand'> & { password: string | null }

/** How joining a network ended. All but "joined" and "gone" leave the device on the network it came from. */
export type JoinEnd = { end: 'joined' | 'wrongPassword' | 'outOfReach' | 'returned' | 'gone' } | { end: 'failed'; why: string }

/** Files dragged over the app from Finder. x and y are where the pointer is on the page. */
export type DragEvent = { type: 'over'; x: number; y: number } | { type: 'drop'; x: number; y: number; paths: string[] } | { type: 'leave' }

export interface Shell {
  write(data: string): void
  resize(cols: number, rows: number): void
  close(): void
}

export interface Backend {
  listDevices(): Promise<Device[]>
  addDevice(d: { name: string; target: string; user: string | null; port: number | null }): Promise<Device>
  removeDevice(id: string): Promise<void>
  savedSnapshot(id: string): Promise<Snapshot | null>
  /** Fails with "needsLogin" if the device wants a password to sign in, and "wrongPassword" if it refused the one it got. */
  readDevice(id: string): Promise<Snapshot>
  /** Keeps a password to sign in with in memory, until you disconnect. The next readDevice uses it. */
  signInWith(id: string, password: string): Promise<void>
  scanHostKey(id: string): Promise<HostKey>
  trustHostKey(id: string): Promise<void>
  disconnect(id: string): Promise<void>
  openShell(on: Target, cols: number, rows: number, onData: (d: Uint8Array) => void, onClosed: (code: number) => void): Promise<Shell>
  /** An empty path means the home folder. */
  listFolder(on: Target, path: string): Promise<Folder>
  newFile(on: Target, folder: string, name: string): Promise<void>
  newFolder(on: Target, folder: string, name: string): Promise<void>
  rename(on: Target, folder: string, from: string, to: string): Promise<void>
  setMode(on: Target, path: string, mode: string): Promise<void>
  readText(on: Target, path: string): Promise<TextFile>
  /** Gives back the new version. Fails with "changed" if the file is no longer at `version`, unless forced. */
  writeText(on: Target, path: string, text: string, version: string, force: boolean): Promise<Saved>
  trash(on: Target, folder: string, names: string[]): Promise<{ moved: Trashed[]; failed: Failure[] }>
  deleteForever(on: Target, folder: string, names: string[]): Promise<Failure[]>
  listTrash(on: Target): Promise<TrashItem[]>
  /** Gives back those that had to stay, under their name in the Trash. */
  putBack(on: Target, items: Trashed[]): Promise<Failure[]>
  /** Without names, everything in the Trash goes. */
  emptyTrash(on: Target, names: string[] | null): Promise<void>
  /** Gives back the names the items got. */
  upload(on: Target, request: UploadRequest, onProgress: (sent: number, total: number) => void): Promise<string[]>
  /** Fails with "wrongPassword", or keeps it in memory until you disconnect. */
  givePassword(on: Target, password: string): Promise<void>
  /** Sends text for observe() until it is stopped. Then it fails with "stopped". */
  watch(on: Target, watch: number, seconds: number, onReading: (text: string) => void): Promise<void>
  stopWatch(watch: number): void
  /** The text for readDetails. A process is given as "<number>:<start>". */
  processDetails(on: Target, process: string): Promise<string>
  processLog(on: Target, kind: string, name: string): Promise<string>
  /** Gives back those that still run. */
  endProcesses(on: Target, processes: string[], force: boolean): Promise<{ left: number[] }>
  /** The text for readWifi. A new scan takes a few seconds. */
  wifi(id: string, scan: boolean): Promise<string>
  /** Gives back the id of what it saved. */
  saveWifi(on: Target, network: NewNetwork): Promise<string>
  setWifiPassword(on: Target, uuid: string, password: string): Promise<void>
  /** The text for readDetails, about one saved network. */
  wifiDetails(id: string, uuid: string): Promise<string>
  /** Empty when the device has none. */
  wifiPassword(on: Target, uuid: string): Promise<string>
  /** With `copy`, changes a copy that can be tried while the old one stays. Gives back the id of what it changed. */
  editWifi(on: Target, uuid: string, edit: WifiEdit, copy: boolean): Promise<string>
  changeWifi(on: Target, what: 'forget' | 'auto' | 'manual' | 'on', uuid: string): Promise<void>
  /** Takes up to two minutes. Unless told to stay, the device goes back if this Mac can't reach it on the new network. */
  joinWifi(on: Target, uuid: string, stay: boolean): Promise<JoinEnd>
  /** The text for readPeople. */
  users(id: string): Promise<string>
  addUser(on: Target, user: { name: string; about: string; password: string; admin: boolean }): Promise<void>
  setUserPassword(on: Target, name: string, password: string): Promise<void>
  setAdmin(on: Target, name: string, admin: boolean): Promise<void>
  /** Fails with "changed" and a number if that many programs of the user still run. */
  deleteUser(on: Target, name: string, withFiles: boolean, endPrograms: boolean): Promise<void>
  /** The text for readSpace. Looks at every folder, so it takes a while. */
  space(on: Target, path: string): Promise<string>
  stopUpload(upload: number): void
  onDrag(handler: (event: DragEvent) => void): void
  saveWallpaper(jpeg: Uint8Array): Promise<void>
  loadWallpaper(): Promise<ArrayBuffer>
  look(): Promise<Look>
  setLook(look: Look): Promise<void>
  /** Tells the Mac side that the page is new, so it can clean up after an old one. */
  started(): Promise<void>
  setUnsaved(unsaved: boolean): void
  quit(): void
  onMenu(handler: (item: string) => void): void
  autoOpen(): Promise<string | null>
  report(line: string): void
}

export function toSshError(error: unknown): SshError {
  if (typeof error === 'object' && error !== null && 'kind' in error && 'message' in error) return error as SshError
  return { kind: 'other', message: String(error) }
}

async function tauri(): Promise<Backend> {
  const { invoke, Channel } = await import('@tauri-apps/api/core')
  const { listen } = await import('@tauri-apps/api/event')
  const { getCurrentWebview } = await import('@tauri-apps/api/webview')
  const at = (on: Target) => ({ id: on.id, runAs: on.as })
  return {
    listDevices: () => invoke('list_devices'),
    addDevice: (d) => invoke('add_device', d),
    removeDevice: (id) => invoke('remove_device', { id }),
    savedSnapshot: (id) => invoke('saved_snapshot', { id }),
    readDevice: (id) => invoke('read_device', { id }),
    signInWith: (id, password) => invoke('sign_in_with', { id, password }),
    scanHostKey: (id) => invoke('scan_host_key', { id }),
    trustHostKey: (id) => invoke('trust_host_key', { id }),
    disconnect: (id) => invoke('disconnect', { id }),
    async openShell(on, cols, rows, onData, onClosed) {
      const events = new Channel<ArrayBuffer | { closed: number }>()
      events.onmessage = (m) => (m instanceof ArrayBuffer ? onData(new Uint8Array(m)) : onClosed(m.closed))
      const terminal = await invoke<number>('terminal_open', { ...at(on), cols, rows, events })
      // One write at a time, so fast typing can never arrive out of order.
      let queue = Promise.resolve()
      return {
        write: (data) => void (queue = queue.then(() => invoke<void>('terminal_write', { terminal, data })).catch(() => {})),
        resize: (cols, rows) => void invoke('terminal_resize', { terminal, cols, rows }),
        close: () => void invoke('terminal_close', { terminal }),
      }
    },
    listFolder: (on, path) => invoke('list_folder', { ...at(on), path }),
    newFile: (on, folder, name) => invoke('new_file', { ...at(on), folder, name }),
    newFolder: (on, folder, name) => invoke('new_folder', { ...at(on), folder, name }),
    rename: (on, folder, from, to) => invoke('rename', { ...at(on), folder, from, to }),
    setMode: (on, path, mode) => invoke('set_mode', { ...at(on), path, mode }),
    readText: (on, path) => invoke('read_text', { ...at(on), path }),
    writeText: (on, path, text, version, force) => invoke('write_text', { ...at(on), path, text, version, force }),
    trash: (on, folder, names) => invoke('trash', { ...at(on), folder, names }),
    deleteForever: (on, folder, names) => invoke('delete_forever', { ...at(on), folder, names }),
    listTrash: (on) => invoke('list_trash', at(on)),
    putBack: (on, items) => invoke('put_back', { ...at(on), items: items.map(({ trashName, from }) => ({ trashName, from })) }),
    emptyTrash: (on, names) => invoke('empty_trash', { ...at(on), names }),
    upload(on, request, onProgress) {
      const progress = new Channel<[number, number]>()
      progress.onmessage = ([sent, total]) => onProgress(sent, total)
      return invoke('upload', { ...at(on), request, progress })
    },
    givePassword: (on, password) => invoke('give_password', { ...at(on), password }),
    watch(on, watch, seconds, onReading) {
      const readings = new Channel<string>()
      readings.onmessage = onReading
      return invoke('watch', { ...at(on), watch, seconds, readings })
    },
    stopWatch: (watch) => void invoke('stop_watch', { watch }),
    processDetails: (on, process) => invoke('process_details', { ...at(on), process }),
    processLog: (on, kind, name) => invoke('process_log', { ...at(on), kind, name }),
    endProcesses: (on, processes, force) => invoke('end_processes', { ...at(on), processes, force }),
    wifi: (id, scan) => invoke('wifi', { id, scan }),
    saveWifi: (on, network) => invoke('save_wifi', { ...at(on), network }),
    setWifiPassword: (on, uuid, password) => invoke('set_wifi_password', { ...at(on), uuid, password }),
    wifiDetails: (id, uuid) => invoke('wifi_details', { id, uuid }),
    wifiPassword: (on, uuid) => invoke('wifi_password', { ...at(on), uuid }),
    editWifi: (on, uuid, edit, copy) => invoke('edit_wifi', { ...at(on), uuid, edit, copy }),
    changeWifi: (on, what, uuid) => invoke('change_wifi', { ...at(on), what, uuid }),
    joinWifi: (on, uuid, stay) => invoke('join_wifi', { ...at(on), uuid, stay }),
    users: (id) => invoke('users', { id }),
    addUser: (on, user) => invoke('add_user', { ...at(on), ...user }),
    setUserPassword: (on, name, password) => invoke('set_user_password', { ...at(on), name, password }),
    setAdmin: (on, name, admin) => invoke('set_admin', { ...at(on), name, admin }),
    deleteUser: (on, name, withFiles, endPrograms) => invoke('delete_user', { ...at(on), name, withFiles, endPrograms }),
    space: (on, path) => invoke('space', { ...at(on), path }),
    stopUpload: (upload) => void invoke('stop_upload', { upload }),
    onDrag: (handler) =>
      void getCurrentWebview().onDragDropEvent(({ payload: e }) => {
        if (e.type === 'leave') return handler({ type: 'leave' })
        // Named "physical", but on macOS these are normal page points. Do not divide by the screen scale.
        const { x, y } = e.position
        handler(e.type === 'drop' ? { type: 'drop', x, y, paths: e.paths } : { type: 'over', x, y })
      }),
    saveWallpaper: (jpeg) => invoke('save_wallpaper', jpeg),
    loadWallpaper: () => invoke('load_wallpaper'),
    look: async () => {
      const look = await invoke<string>('look')
      return look === 'light' || look === 'dark' ? look : 'auto'
    },
    setLook: (look) => invoke('set_look', { look }),
    started: () => invoke('screen_started'),
    setUnsaved: (unsaved) => void invoke('set_unsaved', { unsaved }),
    quit: () => void invoke('quit'),
    onMenu: (handler) => void listen<string>('menu', (e) => handler(e.payload)),
    autoOpen: () => invoke('auto_open'),
    report: (line) => void invoke('report', { line }),
  }
}

const last = (path: string) => path.slice(path.lastIndexOf('/') + 1) || path || 'Home'
const several = (names: { length: number }) => (names.length === 1 ? '1 item' : `${names.length} items`)

/** Counts the questions that are on their way to the device. Those that run on, like readings and shells, are left out. */
function counted(b: Backend): Backend {
  return {
    ...b,
    readDevice: (id) => track('Reading the device', false, b.readDevice(id)),
    listFolder: (on, path) => track(`Opening ${last(path)}`, true, b.listFolder(on, path)),
    newFile: (on, folder, name) => track(`Creating ${name}`, true, b.newFile(on, folder, name)),
    newFolder: (on, folder, name) => track(`Creating ${name}`, true, b.newFolder(on, folder, name)),
    rename: (on, folder, from, to) => track(`Renaming to ${to}`, true, b.rename(on, folder, from, to)),
    setMode: (on, path, mode) => track(`Changing ${last(path)}`, true, b.setMode(on, path, mode)),
    readText: (on, path) => track(`Opening ${last(path)}`, false, b.readText(on, path)),
    writeText: (on, path, ...rest) => track(`Saving ${last(path)}`, false, b.writeText(on, path, ...rest)),
    trash: (on, folder, names) => track(`Moving ${several(names)} to the Trash`, false, b.trash(on, folder, names)),
    deleteForever: (on, folder, names) => track(`Deleting ${several(names)}`, false, b.deleteForever(on, folder, names)),
    listTrash: (on) => track('Reading the Trash', true, b.listTrash(on)),
    putBack: (on, items) => track(`Putting ${several(items)} back`, false, b.putBack(on, items)),
    emptyTrash: (on, names) => track('Deleting for good', false, b.emptyTrash(on, names)),
    givePassword: (on, password) => track('Checking the password', false, b.givePassword(on, password)),
    endProcesses: (on, ...rest) => track('Ending a program', false, b.endProcesses(on, ...rest)),
    wifi: (id, scan) => track(scan ? 'Searching for networks' : 'Reading Wi-Fi', false, b.wifi(id, scan)),
    saveWifi: (on, network) => track(`Saving ${network.name}`, false, b.saveWifi(on, network)),
    setWifiPassword: (...all) => track('Saving the password', false, b.setWifiPassword(...all)),
    wifiDetails: (...all) => track('Reading the settings', false, b.wifiDetails(...all)),
    wifiPassword: (...all) => track('Reading the password', false, b.wifiPassword(...all)),
    editWifi: (...all) => track('Saving the settings', false, b.editWifi(...all)),
    changeWifi: (...all) => track('Changing Wi-Fi', false, b.changeWifi(...all)),
    users: (id) => track('Reading users', true, b.users(id)),
    addUser: (on, user) => track(`Adding ${user.name}`, false, b.addUser(on, user)),
    setUserPassword: (...all) => track('Changing the password', false, b.setUserPassword(...all)),
    setAdmin: (...all) => track('Changing rights', false, b.setAdmin(...all)),
    deleteUser: (on, name, ...rest) => track(`Deleting ${name}`, false, b.deleteUser(on, name, ...rest)),
  }
}

export const backend: Backend = counted(import.meta.env.VITE_DEMO ? (await import('./demo')).demo : await tauri())
