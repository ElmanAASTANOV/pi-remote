/** Everything the screen asks of the Mac side. The demo version answers with made-up data. */
import { say } from './language'
import { titleOfApp, type StoreApp } from './apps'
import type { ByHand } from './probe/address'
import type { Firewall, FirewallRules } from './probe/firewall'
import type { FlueLook, FlueSettings, FlueStatus, Pages } from './probe/flue'
import type { Parcel, ServiceConfig, ServiceList } from './probe/services'
import { heard } from './said'
import { track } from './waiting'
import { BOX, SYSTEM, isMac } from './system'

export interface Device {
  id: string
  name: string
  target: string
  user: string | null
  port: number | null
  /** Typed over the address of a host from the SSH config. */
  address?: string
  source: 'config' | 'saved'
}

/** What a user types about a device. */
export interface DeviceForm {
  name: string
  target: string
  user: string | null
  port: number | null
}

/** Where a connection goes, with the SSH config read in. */
export interface DeviceSettings {
  address: string
  user: string
  port: number
  /** True if the keychain holds a password. */
  password: boolean
}

export interface Snapshot {
  text: string
  takenAt: number
  elapsedMs: number
  /** Something that went wrong on the Mac, though the values are fine. */
  trouble?: string
}

export interface HostKey {
  host: string
  fingerprints: string[]
}

export interface SshError {
  kind:
    | 'hostKeyUnknown' | 'hostKeyChanged' | 'auth' | 'needsLogin' | 'notFound' | 'unreachable' | 'dropped'
    | 'missing' | 'denied' | 'exists' | 'changed' | 'notText' | 'tooLarge' | 'noTrash' | 'stopped'
    | 'needsPassword' | 'wrongPassword' | 'noAdmin' | 'full'
    | 'other'
  message: string
  /** Who may do it, if this user may not. */
  helper?: string
}

/** How fast the processor runs, and if the app may change that. */
export interface Speed {
  /** What the maker set, in MHz. */
  normal: number
  now: number
  /** How much faster the device is set to be, in percent. */
  percent: number
  /** A speed on trial, in percent. If `now` is that speed, the device runs with it until its next start. */
  trial: number | null
  heat: number | null
  mostPercent: number
  /** Why the app can't change it right now. */
  obstacle: string | null
}

export type BluetoothChange = 'on' | 'off' | 'start' | 'connect' | 'disconnect' | 'trust' | 'distrust' | 'forget' | 'rename'

/** How far a pairing is, and what the other device wants to know. */
export type PairStep =
  | { step: 'looking' | 'pairing' | 'connecting' }
  /** This code has to be typed on the other device. `typed` is how many of its digits already are. */
  | { step: 'type'; code: string; typed: number }
  /** Both devices show this code, if nobody is in between. The answer is "yes" or "no". */
  | { step: 'same'; code: string }
  /** The other device only wants to know if it may. The answer is "yes" or "no". */
  | { step: 'allow' }
  /** The answer is the code that the other device shows, or has printed on it. */
  | { step: 'pin'; onlyDigits: boolean }
  /** Others see the device now, or again. */
  | { step: 'visible' }
  /** This one wants to pair. Its question comes next. */
  | { step: 'guest'; address: string; name: string | null }
  /** Paired. `why` says what kept it from connecting as well, if so. */
  | { step: 'done'; connected: boolean; why: string | null }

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
  /** A folder with something in it. False if this user may not look inside. */
  filled: boolean
}

/** `from` is where its files are, if they stayed in another folder of the device. */
export interface FlueWebsite { folder: string; from: string | null }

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

export type ToolName =
  | 'units' | 'unit' | 'unit-file' | 'boot' | 'tasks' | 'task-text' | 'task-save' | 'task' | 'timer' | 'cron' | 'cron-check'
  | 'journal' | 'journal-facts' | 'journal-do'
  | 'wifi-off' | 'pulse' | 'port-holder' | 'https-facts' | 'https' | 'cert-renew'
  | 'disk-facts' | 'disk' | 'disk-health' | 'share-facts' | 'share' | 'share-set' | 'share-remove' | 'share-people' | 'share-person'
  | 'hw-facts' | 'hw-set' | 'pins' | 'pin-set'
  | 'ssh-facts' | 'ssh-port' | 'ssh-set' | 'ssh-marks' | 'ssh-user' | 'ssh-power' | 'ssh-key' | 'ssh-key-remove'
  | 'vpn-facts' | 'vpn' | 'vpn-add' | 'vpn-remove' | 'vpn-signin'
  | 'tunnel-facts' | 'tunnel-install' | 'tunnel-signin' | 'tunnel-look' | 'tunnel-add' | 'tunnel' | 'tunnel-remove' | 'tunnel-check' | 'tunnel-count' | 'tunnel-traffic' | 'tunnel-speed'
  | 'names-facts' | 'names-near' | 'name-ask' | 'name-set' | 'host-name' | 'domain-look'

/** What this computer finds under a name. No addresses mean that nobody answers. */
export interface FoundName { addresses: string[]; millis: number }

/** The SSH keys of this Mac, only their public halves. */
export interface MacKeys {
  keys: { line: string; print: string }[]
  /** The device lets this Mac in with one of them. */
  works: boolean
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

export interface DownloadRequest {
  download: number
  folder: string
  names: string[]
  /** A folder on the Mac. With `exact` it is the path that the only item gets. Nothing is ever replaced. */
  to: string
  exact: boolean
  /** What the screen knows about the size. A small one can do without a connection of its own. */
  size: number | null
}

/** What a backup saves, and where. */
export interface BackupPlan {
  /** A folder on this Mac. Null for the app's own. */
  to: string | null
  folders: string[]
  leaveOut: string[]
  daily: boolean
  /** How many days and weeks keep one. */
  days: number
  weeks: number
}

export interface BackupRun {
  /** When it began by the Mac's clock, in milliseconds. Also its name. */
  at: number
  took: number
  /** Root read it, so nothing was closed to it. */
  whole: boolean
  files: number
  bytes: number
  /** What had to be fetched, since the rest was here already. */
  fresh: number
  freshBytes: number
  missing: string[]
  missed: number
  programs: string[]
}

export interface Backups {
  plan: BackupPlan
  place: string
  /** The newest first. */
  runs: BackupRun[]
  /** What all of them take up on this Mac. */
  size: number
  /** The folder you chose is not there, maybe because its disk is not plugged in. */
  gone: boolean
}

export interface BackupItem {
  name: string
  kind: 'f' | 'd' | 'l'
  size: number
  /** In nanoseconds. */
  modified: number
  /** Of all that is in it. Root if they are several. */
  owner: string
}

/** A file that you dragged out, at the moment when macOS wants it. */
export interface Wanted { key: number; drag: number; number: number; path: string }

export interface CopyRequest {
  copy: number
  folder: string
  to: string
  /** The old and the new name of each. */
  items: [string, string][]
  /** Take each away from its old place once all of it has arrived. */
  move: boolean
  /** Make the folder if it isn't there yet. */
  create: boolean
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

export interface FlueState {
  /** Null if Flue is not there. */
  version: string | null
  /** Its settings are there, maybe from an earlier one. */
  kept: boolean
  /** Which address leads to which app. Everybody on the device may know that, unlike the rest of the settings. */
  addresses?: FlueSettings | null
}

/** A question for the program of an app. `question` is one line of JSON, and `file` what it is about. */
export interface Asked { app: string; kind: string; file: string | null; question: string }
export interface AppSave { upload: number; asked: Asked; /** A folder on this computer. */ to: string; name: string }

export interface StoreRequest {
  upload: number
  name: string
  /** For Flue the first time. `moves` are the settings of the services whose ports Stoker lets go of, right before Flue starts. */
  flue: { http: number; https: number; moves: ServiceConfig[] } | null
}
/** How far it is, from 0 to 1. */
export type StoreStep = { step: 'download' | 'send'; part: number } | { step: 'setup' }

/** What the device says about Stoker, the program that keeps services running. */
export interface StokerState {
  /** The processor, as `uname -m` names it. */
  machine: string
  /** Null if Stoker is not there. */
  version: string | null
  running: boolean
  /** Why Stoker can't run on this device, if so. */
  problem: string | null
}

/** Files dragged over the app from Finder. x and y are where the pointer is on the page. */
export type DragEvent = { type: 'over'; x: number; y: number } | { type: 'drop'; x: number; y: number; paths: string[] } | { type: 'leave' }

export interface Shell {
  write(data: string): void
  resize(cols: number, rows: number): void
  close(): void
}

export type HomeTrust = 'yes' | 'no' | 'byHand'

export interface Backend {
  listDevices(): Promise<Device[]>
  addDevice(d: DeviceForm): Promise<Device>
  deviceSettings(id: string): Promise<DeviceSettings>
  /** From the keychain of the Mac. Null if there is none. */
  savedPassword(id: string): Promise<string | null>
  /** Null leaves the saved password as it is, an empty one deletes it. */
  editDevice(id: string, d: DeviceForm, password: string | null): Promise<void>
  /** Deletes its saved password too. A host of the SSH config goes back to what the config says. */
  removeDevice(id: string): Promise<void>
  savedSnapshot(id: string): Promise<Snapshot | null>
  /** Fails with "needsLogin" if the device wants a password to sign in, and "wrongPassword" if it refused the one it got. */
  readDevice(id: string): Promise<Snapshot>
  /** The next readDevice signs in with it. If that works and `remember` is on, it goes into the keychain. */
  signInWith(id: string, password: string, remember: boolean): Promise<void>
  scanHostKey(id: string): Promise<HostKey>
  trustHostKey(id: string): Promise<void>
  disconnect(id: string): Promise<void>
  openShell(on: Target, cols: number, rows: number, onData: (d: Uint8Array) => void, onClosed: (code: number) => void): Promise<Shell>
  /** An empty path means the home folder. */
  listFolder(on: Target, path: string): Promise<Folder>
  newFile(on: Target, folder: string, name: string): Promise<void>
  newFolder(on: Target, folder: string, name: string): Promise<void>
  rename(on: Target, folder: string, from: string, to: string): Promise<void>
  /** Each item with its old and its new name. Never replaces anything. Gives back those that had to stay. */
  moveItems(on: Target, folder: string, to: string, items: [string, string][]): Promise<Failure[]>
  /** The device copies by itself, so nothing goes over the network. Never replaces anything. Gives back those that did not arrive. */
  copyItems(on: Target, request: CopyRequest, onProgress: (done: number, total: number) => void): Promise<Failure[]>
  /** The first bytes of a file, for a preview. With `whole`, a longer file fails with "tooLarge". */
  peek(on: Target, path: string, most: number, whole: boolean): Promise<ArrayBuffer>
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
  watch(on: Target, watch: number, seconds: number, page: string, onReading: (text: string) => void): Promise<void>
  stopWatch(watch: number): void
  /** The text for readDetails. A process is given as "<number>:<start>". */
  processDetails(on: Target, process: string): Promise<string>
  processLog(on: Target, kind: string, name: string): Promise<string>
  /** Gives back those that still run. */
  endProcesses(on: Target, processes: string[], force: boolean): Promise<{ left: number[] }>
  /** The text for readWifi. A new scan takes a few seconds, and on many devices only root may start one. */
  wifi(on: Target, scan: boolean): Promise<string>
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
  /** The text for readBluetooth. */
  bluetooth(on: Target): Promise<string>
  /** Searches for about 20 seconds and sends the text for readBluetooth again and again. */
  searchBluetooth(on: Target, watch: number, onText: (text: string) => void): Promise<void>
  /** `address` is empty for the radio itself. `name` is only for renaming. */
  changeBluetooth(on: Target, what: BluetoothChange, address: string, name: string): Promise<void>
  /** Pairs, trusts and connects. Ends when that is done. */
  pairBluetooth(on: Target, watch: number, address: string, onStep: (step: PairStep) => void): Promise<void>
  /** Lets others see the device for three minutes. Ends when one of them is paired. */
  showBluetooth(on: Target, watch: number, onStep: (step: PairStep) => void): Promise<void>
  /** Answers what a pairing asks. */
  tellWatch(watch: number, text: string): Promise<void>
  /** The text for readPeople. */
  users(id: string): Promise<string>
  /** `all` adds how the time gets set and the zones the device knows. */
  timeFacts(id: string, all: boolean): Promise<string>
  setTimeZone(on: Target, zone: string): Promise<void>
  setAutoTime(on: Target, auto: boolean): Promise<void>
  /** A date and time in the device's own zone, or null for the time of this Mac. */
  setClock(on: Target, to: string | null): Promise<void>
  /** `count` also asks how many visitors it sent away. The public demo has no firewall. */
  firewall?(id: string, count: boolean): Promise<Firewall>
  /** Ends once this Mac has reached the device under the new rules. If it can't, the device takes the old ones back. */
  setFirewall?(on: Target, rules: FirewallRules): Promise<void>
  /** Restarts the device or turns it off. Returns the number of its present start. */
  power(on: Target, off: boolean): Promise<string>
  /** Null if the device is no Raspberry Pi the app knows. */
  speed(id: string): Promise<Speed | null>
  /** Restarts the device with a new speed, for one single start. Returns the number of its present start. */
  trySpeed(on: Target, percent: number): Promise<string>
  /** Works the processor hard for 20 seconds. `problem` says why the speed is not safe, if so. */
  testSpeed(on: Target): Promise<{ heat: number | null; problem: string | null }>
  /** Keeps the speed on trial for good, drops it, or goes back to normal with the next start. */
  settleSpeed(on: Target, how: 'keep' | 'drop' | 'normal'): Promise<void>
  /** True once the device has started anew since `before`. Fails while it is away. */
  cameBack(id: string, before: string): Promise<boolean>
  addUser(on: Target, user: { name: string; about: string; password: string; admin: boolean }): Promise<void>
  setUserPassword(on: Target, name: string, password: string): Promise<void>
  setAdmin(on: Target, name: string, admin: boolean): Promise<void>
  /** Fails with "changed" and a number if that many programs of the user still run. */
  deleteUser(on: Target, name: string, withFiles: boolean, endPrograms: boolean): Promise<void>
  /** The text for readSpace. Looks at every folder, so it takes a while. */
  space(on: Target, path: string): Promise<string>
  /** Runs one of the small scripts in src-tauri/src/tools and gives back what it prints. */
  tool(on: Target, name: ToolName, args: string[], input?: string): Promise<string>
  /** The same for one that goes on. Sends whole lines until stopWatch. Then it fails with "stopped". */
  watchTool(on: Target, watch: number, name: ToolName, args: string[], onText: (text: string) => void): Promise<void>
  /** With `make` this Mac first gets a key. */
  macKeys(id: string, make: boolean): Promise<MacKeys>
  /** Puts a text file into Downloads on this Mac and shows it in Finder. Gives back its full path. */
  saveText(name: string, text: string): Promise<string>
  /** `paths` are the new ones here. This computer can't keep the names in `left_out`. */
  download(on: Target, request: DownloadRequest, onProgress: (sent: number, total: number) => void): Promise<{ paths: string[]; left_out: string[] }>
  /** Stops an upload, a download or a copy. */
  stopUpload(upload: number): void
  stokerState(id: string): Promise<StokerState>
  /** All apps there are, as known here. Asks GitHub only if `fresh`, or if nothing is known. */
  storeList(fresh: boolean): Promise<{ apps: StoreApp[]; /** Why this is the list from the last time, if so. */ problem: string | null; /** GitHub sent it just now. */ newest: boolean }>
  /** What the device has from the Store, for probe/there.ts. */
  storeThere(id: string): Promise<string>
  /** What an app looks like, as an address for a picture. It comes from GitHub once, and then from this computer. */
  storePicture(name: string, look: 'light' | 'dark'): Promise<string>
  /** Gets an app, or a newer version of it, onto the device. stopUpload stops it. Fails with "exists" and changes nothing if another program has one of the ports of Flue. */
  storeGet(on: Target, request: StoreRequest, onStep: (step: StoreStep) => void): Promise<void>
  storeRemove(on: Target, name: string): Promise<void>
  /** Gets the window of an app ready. Gives back the address of its page. */
  appWindow(id: string, name: string, sum: string): Promise<string>
  /** Runs the program of an app for one answer, which is a line of JSON with `ok` or `error`. */
  appAsk(on: Target, asked: Asked): Promise<string>
  /** Sends whole lines until stopWatch, as watchTool does. The last one says `end` if the program ended by itself. */
  appFollow(on: Target, watch: number, asked: Asked, onText: (text: string) => void): Promise<void>
  /** Puts what the program writes into a new file on this computer. stopUpload stops it. Gives back its full path. */
  appSave(on: Target, request: AppSave, onProgress: (got: number) => void): Promise<string>
  stokerUninstall(on: Target, everything: boolean): Promise<void>
  /** One request, as in apps/stoker/pi/src/protocol.rs of pi-remote-apps. */
  stokerCall(on: Target, request: object): Promise<unknown>
  /** Sends the list again and again until stopWatch. Then it fails with "stopped". */
  stokerWatch(id: string, watch: number, seconds: number, onList: (list: ServiceList) => void): Promise<void>
  /** Sends the last lines of a log and then each new one, always whole lines, until stopWatch. */
  stokerLogs(on: Target, watch: number, name: string, onText: (text: string) => void): Promise<void>
  /** What the device says about Flue, the web server in front of the apps. */
  flueState?(id: string): Promise<FlueState>
  /** With `everything`, its settings, certificates and keys go too. */
  flueUninstall?(on: Target, everything: boolean): Promise<void>
  /** One command of Flue, such as "settings". Gives back what it prints. */
  flueCall?(on: Target, args: string[], input: string): Promise<string>
  /** Sends a website of plain files and puts it in place as a whole, under /srv/flue. A `fresh` one never replaces another. Gives back its folder. */
  fluePublish?(on: Target, request: { upload: number; paths: string[]; name: string; fresh: boolean }, onProgress: (sent: number, total: number) => void): Promise<string>
  /** Whether Flue can show a folder of the device. "bare" has no index.html, and "closed" is one it may not read. */
  flueFolder?(on: Target, path: string): Promise<'fine' | 'missing' | 'bare' | 'closed'>
  /** The folders of all websites that came from this app, online or not. */
  flueWebsites?(id: string): Promise<FlueWebsite[]>
  /** Makes a website of a folder on the device. It stays there, or comes over as a copy. Gives back its place among the websites. */
  flueAdopt?(on: Target, path: string, copy: boolean): Promise<string>
  /** Looks a name up as every program on this computer does. */
  findName?(name: string): Promise<FoundName>
  /** Whether this computer trusts the certificate that vouches for the addresses of a device at home. "byHand" where every browser has a list of its own. */
  homeTrust?(pem: string): Promise<HomeTrust>
  /** The system asks for a yes or a password first. Gives back how it is afterwards. */
  setHomeTrust?(pem: string, on: boolean): Promise<HomeTrust>
  /** Finds the finished website in what was chosen on this computer. */
  lookAtSite?(paths: string[]): Promise<Pages>
  /** Sends what Flue does right now, again and again until stopWatch. Then it fails with "stopped". */
  flueWatch?(on: Target, watch: number, seconds: number, onStatus: (status: FlueStatus | FlueLook) => void): Promise<void>
  /** How many bytes a folder takes on the disk of the device. */
  folderSize(on: Target, folder: string): Promise<number>
  /** Shows a page of the device in the Mac's browser. */
  openWeb(address: string): Promise<void>
  /** Shows the system's window to pick files, or folders. The Mac's takes both at once. Empty if none were picked. */
  chooseFiles(folders: boolean): Promise<string[]>
  backups(id: string): Promise<Backups>
  setBackupPlan(id: string, plan: BackupPlan): Promise<void>
  /** Ends with stopUpload(upload). Tells zeros while it counts. */
  backUp(on: Target, upload: number, onProgress: (sent: number, total: number) => void): Promise<BackupRun>
  backupFolder(id: string, at: number, path: string): Promise<BackupItem[]>
  saveFromBackup(id: string, at: number, paths: string[], to: string): Promise<{ paths: string[]; left_out: string[] }>
  /** The old one goes to the Trash. Gives back its new name if it had to stay. */
  putBackFromBackup(on: Target, at: number, path: string, upload: number, onProgress: (sent: number, total: number) => void): Promise<string | null>
  deleteBackup(id: string, at: number): Promise<void>
  /** Shows the system's window to pick one folder. */
  chooseFolder(): Promise<string | null>
  showInFinder(paths: string[]): Promise<void>
  /** Goes on with a drag outside the window. False if there it can't, or if the button is up already. */
  dragOut(drag: number, items: { name: string; folder: boolean }[]): Promise<boolean>
  /** `wanted` must answer with draggedOut. `over` comes when the mouse button is up. */
  onDragOut(wanted: (file: Wanted) => void, over: () => void): void
  draggedOut(key: number, error: string | null): Promise<void>
  /** What of these files could start a service, and what will not run on this kind of processor. */
  lookAtFiles(paths: string[], machine: string): Promise<Parcel>
  onDrag(handler: (event: DragEvent) => void): void
  saveWallpaper(jpeg: Uint8Array): Promise<void>
  loadWallpaper(): Promise<ArrayBuffer>
  look(): Promise<Look>
  setLook(look: Look): Promise<void>
  /** Tells the Mac side that the page is new, so it can clean up after an old one. */
  started(): Promise<void>
  setUnsaved(unsaved: boolean): void
  quit(): void
  appVersion(): Promise<string>
  /** The newest version on GitHub, or null if this one is the newest. */
  lookForUpdate(): Promise<{ version: string; notes: string } | null>
  /** Downloads the version found last and puts it in place. It runs after a restart of the app. */
  installUpdate(onPart: (part: number) => void): Promise<void>
  /** On Windows this installs the new version first, which can fail. */
  restartApp(): Promise<void>
  /** What the items of the Mac's own menu bar are called. */
  nameMenu(words: Record<string, string>): Promise<void>
  onMenu(handler: (item: string) => void): void
  /** Says if the Mac's own window buttons lie over the top left corner of the page, now and after each change. */
  onMacButtons(handler: (shown: boolean) => void): void
  autoOpen(): Promise<string | null>
  report(line: string): void
}

let lastWatch = 0
/** A number for a stream, to stop it by. */
export const newWatch = () => ++lastWatch

export function toSshError(error: unknown): SshError {
  if (typeof error === 'object' && error !== null && 'kind' in error && 'message' in error) return error as SshError
  return { kind: 'other', message: String(error) }
}

async function tauri(): Promise<Backend> {
  const core = await import('@tauri-apps/api/core')
  const events = await import('@tauri-apps/api/event')
  // Here the names of texts from the Rust part turn into sentences, for the whole app. See said.ts.
  const invoke = <T>(...asked: Parameters<typeof core.invoke>): Promise<T> => core.invoke<T>(...asked).then(heard, (e) => { throw heard(e) })
  class Channel<T> extends core.Channel<T> {
    override set onmessage(handler: (message: T) => void) { super.onmessage = (message) => handler(heard(message)) }
    override get onmessage() { return super.onmessage }
  }
  const listen = <T>(name: string, handler: (e: { payload: T }) => void) => events.listen<T>(name, (e) => handler({ payload: heard(e.payload) }))
  const { getCurrentWebview } = await import('@tauri-apps/api/webview')
  const { getCurrentWindow } = await import('@tauri-apps/api/window')
  const at = (on: Target) => ({ id: on.id, runAs: on.as })
  const parts = (onProgress: (sent: number, total: number) => void) => {
    const progress = new Channel<[number, number]>()
    progress.onmessage = ([sent, total]) => onProgress(sent, total)
    return progress
  }
  return {
    listDevices: () => invoke('list_devices'),
    addDevice: (d) => invoke('add_device', { ...d }),
    deviceSettings: (id) => invoke('device_settings', { id }),
    savedPassword: (id) => invoke('saved_password', { id }),
    editDevice: (id, d, password) => invoke('edit_device', { id, ...d, password }),
    removeDevice: (id) => invoke('remove_device', { id }),
    savedSnapshot: (id) => invoke('saved_snapshot', { id }),
    readDevice: (id) => invoke('read_device', { id }),
    signInWith: (id, password, remember) => invoke('sign_in_with', { id, password, remember }),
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
    moveItems: (on, folder, to, items) => invoke('move_items', { ...at(on), folder, to, items }),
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
    copyItems(on, request, onProgress) {
      const progress = new Channel<[number, number]>()
      progress.onmessage = ([done, total]) => onProgress(done, total)
      return invoke('copy_items', { ...at(on), request, progress })
    },
    peek: (on, path, most, whole) => invoke('peek', { ...at(on), path, most, whole }),
    givePassword: (on, password) => invoke('give_password', { ...at(on), password }),
    watch(on, watch, seconds, page, onReading) {
      const readings = new Channel<string>()
      readings.onmessage = onReading
      return invoke('watch', { ...at(on), watch, seconds, page, readings })
    },
    stopWatch: (watch) => void invoke('stop_watch', { watch }),
    processDetails: (on, process) => invoke('process_details', { ...at(on), process }),
    processLog: (on, kind, name) => invoke('process_log', { ...at(on), kind, name }),
    endProcesses: (on, processes, force) => invoke('end_processes', { ...at(on), processes, force }),
    bluetooth: (on) => invoke('bluetooth', at(on)),
    searchBluetooth(on, watch, onText) {
      const readings = new Channel<string>()
      readings.onmessage = onText
      return invoke('search_bluetooth', { ...at(on), watch, readings })
    },
    changeBluetooth: (on, what, address, name) => invoke('change_bluetooth', { ...at(on), what, address, name }),
    pairBluetooth(on, watch, address, onStep) {
      const steps = new Channel<PairStep>()
      steps.onmessage = onStep
      return invoke('pair_bluetooth', { ...at(on), watch, address, steps })
    },
    showBluetooth(on, watch, onStep) {
      const steps = new Channel<PairStep>()
      steps.onmessage = onStep
      return invoke('show_bluetooth', { ...at(on), watch, steps })
    },
    tellWatch: (watch, text) => invoke('tell_watch', { watch, text }),
    wifi: (on, scan) => invoke('wifi', { ...at(on), scan }),
    saveWifi: (on, network) => invoke('save_wifi', { ...at(on), network }),
    setWifiPassword: (on, uuid, password) => invoke('set_wifi_password', { ...at(on), uuid, password }),
    wifiDetails: (id, uuid) => invoke('wifi_details', { id, uuid }),
    wifiPassword: (on, uuid) => invoke('wifi_password', { ...at(on), uuid }),
    editWifi: (on, uuid, edit, copy) => invoke('edit_wifi', { ...at(on), uuid, edit, copy }),
    changeWifi: (on, what, uuid) => invoke('change_wifi', { ...at(on), what, uuid }),
    joinWifi: (on, uuid, stay) => invoke('join_wifi', { ...at(on), uuid, stay }),
    users: (id) => invoke('users', { id }),
    timeFacts: (id, all) => invoke('time_facts', { id, all }),
    setTimeZone: (on, zone) => invoke('set_time_zone', { ...at(on), zone }),
    setAutoTime: (on, auto) => invoke('set_auto_time', { ...at(on), on: auto }),
    setClock: (on, to) => invoke('set_clock', { ...at(on), to }),
    power: (on, off) => invoke('power', { ...at(on), off }),
    cameBack: (id, before) => invoke('came_back', { id, before }),
    firewall: (id, count) => invoke('firewall', { id, count }),
    setFirewall: (on, rules) => invoke('set_firewall', { ...at(on), rules }),
    speed: (id) => invoke('speed', { id }),
    trySpeed: (on, percent) => invoke('try_speed', { ...at(on), percent }),
    testSpeed: (on) => invoke('test_speed', at(on)),
    settleSpeed: (on, how) => invoke('settle_speed', { ...at(on), how }),
    addUser: (on, user) => invoke('add_user', { ...at(on), ...user }),
    setUserPassword: (on, name, password) => invoke('set_user_password', { ...at(on), name, password }),
    setAdmin: (on, name, admin) => invoke('set_admin', { ...at(on), name, admin }),
    deleteUser: (on, name, withFiles, endPrograms) => invoke('delete_user', { ...at(on), name, withFiles, endPrograms }),
    space: (on, path) => invoke('space', { ...at(on), path }),
    findName: (name) => invoke('find_name', { name }),
    tool: (on, name, args, input) => invoke('tool', { ...at(on), name, args, input: input ?? null }),
    watchTool(on, watch, name, args, onText) {
      const text = new Channel<string>()
      text.onmessage = onText
      return invoke('watch_tool', { ...at(on), watch, name, args, text })
    },
    macKeys: (id, make) => invoke('mac_keys', { id, make }),
    saveText: (name, text) => invoke('save_text', { name, text }),
    download(on, request, onProgress) {
      const progress = new Channel<[number, number]>()
      progress.onmessage = ([sent, total]) => onProgress(sent, total)
      return invoke('download', { ...at(on), request, progress })
    },
    stopUpload: (upload) => void invoke('stop_upload', { upload }),
    stokerState: (id) => invoke('stoker_state', { id }),
    storeList: (fresh) => invoke('store_list', { fresh }),
    storeThere: (id) => invoke('store_there', { id }),
    storePicture: (name, look) => invoke('store_picture', { name, look }),
    storeGet(on, request, onStep) {
      const steps = new Channel<StoreStep>()
      steps.onmessage = onStep
      return invoke('store_get', { ...at(on), ...request, steps })
    },
    storeRemove: (on, name) => invoke('store_remove', { ...at(on), name }),
    async appWindow(id, name, sum) {
      await invoke('app_window', { id, name, sum })
      return `${BOX}/${sum}/index.html`
    },
    appAsk: (on, asked) => invoke('app_ask', { ...at(on), asked }),
    appFollow(on, watch, asked, onText) {
      const lines = new Channel<string>()
      lines.onmessage = onText
      return invoke('app_follow', { ...at(on), watch, asked, lines })
    },
    appSave(on, request, onProgress) {
      const progress = new Channel<number>()
      progress.onmessage = onProgress
      return invoke('app_save', { ...at(on), ...request, progress })
    },
    stokerUninstall: (on, everything) => invoke('stoker_uninstall', { ...at(on), everything }),
    stokerCall: (on, request) => invoke('stoker_call', { ...at(on), request }),
    stokerWatch(id, watch, seconds, onList) {
      const lists = new Channel<ServiceList>()
      lists.onmessage = onList
      return invoke('stoker_watch', { id, watch, seconds, lists })
    },
    stokerLogs(on, watch, name, onText) {
      const text = new Channel<string>()
      text.onmessage = onText
      return invoke('stoker_logs', { ...at(on), watch, name, text })
    },
    flueState: (id) => invoke('flue_state', { id }),
    flueUninstall: (on, everything) => invoke('flue_uninstall', { ...at(on), everything }),
    flueCall: (on, args, input) => invoke('flue_call', { ...at(on), args, input }),
    fluePublish(on, request, onProgress) {
      const progress = new Channel<[number, number]>()
      progress.onmessage = ([sent, total]) => onProgress(sent, total)
      return invoke('flue_publish', { ...at(on), ...request, progress })
    },
    flueFolder: (on, path) => invoke('flue_folder', { ...at(on), path }),
    flueAdopt: (on, path, copy) => invoke('flue_adopt', { ...at(on), path, copy }),
    flueWebsites: (id) => invoke('flue_websites', { id }),
    homeTrust: (pem) => invoke('home_trust', { pem }),
    setHomeTrust: (pem, on) => invoke('set_home_trust', { pem, on }),
    lookAtSite: (paths) => invoke('look_at_site', { paths }),
    flueWatch(on, watch, seconds, onStatus) {
      const statuses = new Channel<FlueStatus | FlueLook>()
      statuses.onmessage = onStatus
      return invoke('flue_watch', { ...at(on), watch, seconds, statuses })
    },
    folderSize: (on, folder) => invoke('folder_size', { ...at(on), folder }),
    openWeb: (address) => invoke('open_web', { address }),
    chooseFiles: (folders) => invoke('choose_files', { folders }),
    chooseFolder: () => invoke('choose_folder', { prompt: say('menubar.saveHere') }),
    backups: (id) => invoke('backups', { id }),
    setBackupPlan: (id, plan) => invoke('set_backup_plan', { id, plan }),
    backUp: (on, upload, onProgress) => invoke('back_up', { ...at(on), upload, progress: parts(onProgress) }),
    backupFolder: (id, at, path) => invoke('backup_folder', { id, at, path }),
    saveFromBackup: (id, at, paths, to) => invoke('save_from_backup', { id, at, paths, to }),
    putBackFromBackup: (on, when, path, upload, onProgress) => invoke('put_back_from_backup', { ...at(on), at: when, path, upload, progress: parts(onProgress) }),
    deleteBackup: (id, at) => invoke('delete_backup', { id, at }),
    showInFinder: (paths) => invoke('show_in_finder', { paths }),
    dragOut: (drag, items) => invoke('drag_out', { drag, items }),
    onDragOut(wanted, over) {
      void listen<Wanted>('wanted', (e) => wanted(e.payload))
      void listen('drag-over', over)
    },
    draggedOut: (key, error) => invoke('dragged_out', { key, error }),
    lookAtFiles: (paths, machine) => invoke('look_at_files', { paths, machine }),
    onDrag: (handler) =>
      void getCurrentWebview().onDragDropEvent(({ payload: e }) => {
        if (e.type === 'leave') return handler({ type: 'leave' })
        // Named "physical", but only on Windows they are. On macOS and Linux these are normal page points.
        const scale = SYSTEM === 'windows' ? window.devicePixelRatio : 1
        const [x, y] = [e.position.x / scale, e.position.y / scale]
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
    appVersion: () => invoke('app_version'),
    lookForUpdate: () => invoke('look_for_update'),
    installUpdate(onPart) {
      const part = new Channel<number>()
      part.onmessage = onPart
      return invoke('install_update', { part })
    },
    restartApp: () => invoke('restart_app'),
    nameMenu: (words) => invoke('name_menu', { words }),
    onMenu: (handler) => void listen<string>('menu', (e) => handler(e.payload)),
    onMacButtons(handler) {
      if (!isMac) return handler(false)
      const look = () => void getCurrentWindow().isFullscreen().then((full) => handler(!full), () => handler(true))
      let later: ReturnType<typeof setTimeout>[] = []
      look()
      // macOS slides in and out of full screen, and says so only after the last change of size.
      window.addEventListener('resize', () => {
        later.forEach(clearTimeout)
        later = [100, 600, 1500].map((ms) => setTimeout(look, ms))
      })
    },
    autoOpen: () => invoke('auto_open'),
    report: (line) => void invoke('report', { line }),
  }
}

const last = (path: string) => path.slice(path.lastIndexOf('/') + 1) || path || say('backend.home')
const several = (names: { length: number }) => (names.length === 1 ? say('backend.n1Item') : say('backend.items', { n: names.length }))

/** Counts the questions that are on their way to the device. Those that run on, like readings and shells, are left out. */
function counted(b: Backend): Backend {
  return {
    ...b,
    readDevice: (id) => track(say('backend.readingDevice'), false, b.readDevice(id)),
    listFolder: (on, path) => track(say('backend.opening', { path: last(path) }), true, b.listFolder(on, path)),
    newFile: (on, folder, name) => track(say('backend.creating', { name }), true, b.newFile(on, folder, name)),
    newFolder: (on, folder, name) => track(say('backend.creating', { name }), true, b.newFolder(on, folder, name)),
    rename: (on, folder, from, to) => track(say('backend.renamingTo', { to }), true, b.rename(on, folder, from, to)),
    moveItems: (on, folder, to, items) => track(say('backend.movingTo', { items: several(items), to: last(to) }), false, b.moveItems(on, folder, to, items)),
    setMode: (on, path, mode) => track(say('backend.changing', { path: last(path) }), true, b.setMode(on, path, mode)),
    readText: (on, path) => track(say('backend.opening', { path: last(path) }), false, b.readText(on, path)),
    writeText: (on, path, ...rest) => track(say('backend.saving', { path: last(path) }), false, b.writeText(on, path, ...rest)),
    trash: (on, folder, names) => track(say('backend.movingTrash', { names: several(names) }), false, b.trash(on, folder, names)),
    deleteForever: (on, folder, names) => track(say('backend.deleting', { names: several(names) }), false, b.deleteForever(on, folder, names)),
    listTrash: (on) => track(say('backend.readingTrash'), true, b.listTrash(on)),
    putBack: (on, items) => track(say('backend.puttingBack', { items: several(items) }), false, b.putBack(on, items)),
    emptyTrash: (on, names) => track(say('backend.deletingGood'), false, b.emptyTrash(on, names)),
    givePassword: (on, password) => track(say('backend.checkingPassword'), false, b.givePassword(on, password)),
    endProcesses: (on, ...rest) => track(say('backend.endingProgram'), false, b.endProcesses(on, ...rest)),
    wifi: (on, scan) => track(scan ? say('backend.searchingNetworks') : say('backend.readingWiFi'), false, b.wifi(on, scan)),
    saveWifi: (on, network) => track(say('backend.saving2', { name: network.name }), false, b.saveWifi(on, network)),
    setWifiPassword: (...all) => track(say('backend.savingPassword'), false, b.setWifiPassword(...all)),
    wifiDetails: (...all) => track(say('backend.readingSettings'), false, b.wifiDetails(...all)),
    wifiPassword: (...all) => track(say('backend.readingPassword'), false, b.wifiPassword(...all)),
    editWifi: (...all) => track(say('backend.savingSettings'), false, b.editWifi(...all)),
    changeWifi: (...all) => track(say('backend.changingWiFi'), false, b.changeWifi(...all)),
    bluetooth: (on) => track(say('backend.readingBluetooth'), true, b.bluetooth(on)),
    changeBluetooth: (...all) => track(say('backend.changingBluetooth'), false, b.changeBluetooth(...all)),
    users: (id) => track(say('backend.readingUsers'), true, b.users(id)),
    timeFacts: (id, all) => track(say('backend.readingTime'), !all, b.timeFacts(id, all)),
    setTimeZone: (...all) => track(say('backend.changingTimeZone'), false, b.setTimeZone(...all)),
    setAutoTime: (...all) => track(say('backend.changingHowTimeGets'), false, b.setAutoTime(...all)),
    power: (on, off) => track(off ? say('backend.shuttingDown') : say('backend.restarting'), false, b.power(on, off)),
    setClock: (...all) => track(say('backend.settingTime'), false, b.setClock(...all)),
    trySpeed: (...all) => track(say('backend.preparingTrial'), false, b.trySpeed(...all)),
    testSpeed: (on) => track(say('backend.testingProcessor'), false, b.testSpeed(on)),
    settleSpeed: (...all) => track(say('backend.settingSpeed'), false, b.settleSpeed(...all)),
    addUser: (on, user) => track(say('backend.adding', { name: user.name }), false, b.addUser(on, user)),
    setUserPassword: (...all) => track(say('backend.changingPassword'), false, b.setUserPassword(...all)),
    setAdmin: (...all) => track(say('backend.changingRights'), false, b.setAdmin(...all)),
    stokerState: (id) => track(say('backend.lookingStoker'), true, b.stokerState(id)),
    storeGet: (on, request, ...rest) => track(say('backend.installing', { name: titleOfApp(request.name) }), false, b.storeGet(on, request, ...rest)),
    storeRemove: (on, name) => track(say('backend.deleting2', { name: titleOfApp(name) }), false, b.storeRemove(on, name)),
    stokerUninstall: (...all) => track(say('backend.removingStoker'), false, b.stokerUninstall(...all)),
    stokerCall: (...all) => track(say('backend.askingStoker'), false, b.stokerCall(...all)),
    ...(b.flueUninstall && { flueUninstall: (...all) => track(say('backend.removingFlue'), false, b.flueUninstall!(...all)) }),
    ...(b.flueCall && { flueCall: (...all) => track(say('backend.askingFlue'), false, b.flueCall!(...all)) }),
    deleteUser: (on, name, ...rest) => track(say('backend.deleting2', { name }), false, b.deleteUser(on, name, ...rest)),
  }
}

export const backend: Backend = counted(import.meta.env.VITE_DEMO ? (await import('./demo')).demo : await tauri())
