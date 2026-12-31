import { say } from '../../language'
import type { DiskKind } from '../../probe/read'

/** What people call the place a disk is mounted at. */
export const placeName = (mount: string) => (mount === '/' ? say('physicalDisk.system') : mount === '[SWAP]' ? say('physicalDisk.swap') : /^\/boot/.test(mount) ? say('physicalDisk.startFiles') : (mount.split('/').at(-1) ?? mount))

/** A small drawing of the kind of disk. */
export function DiskSign({ kind }: { kind: DiskKind }) {
  return (
    <svg className="disk-sign" viewBox="0 0 48 48" aria-hidden="true">
      {kind === 'card' && <><path d="M11 3h20l8 8v11l3 4v6l-3 3v9a3 3 0 0 1-3 3H11a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z" /><path className="gold" d="M14 9v7M19 9v7M24 9v7M29 9v7" /></>}
      {kind === 'usb' && <><rect x="13" y="16" width="22" height="31" rx="4" /><rect className="metal" x="16.5" y="3" width="15" height="13" rx="1.5" /><path className="gold" d="M21 8v3M27 8v3" /></>}
      {kind === 'nvme' && <><rect x="13" y="1" width="22" height="46" rx="2.5" /><path className="gold" d="M16 45v-4M20 45v-4M24 45v-4M32 45v-4" /><rect className="chip" x="17" y="6" width="14" height="12" rx="1.5" /><rect className="chip" x="17" y="22" width="14" height="12" rx="1.5" /></>}
      {(kind === 'ssd' || kind === 'disk') && <><rect x="7" y="4" width="34" height="42" rx="5" /><rect className="chip" x="13" y="11" width="22" height="13" rx="2" /><path className="gold" d="M14 41h13" /></>}
      {kind === 'hdd' && <><rect x="6" y="3" width="36" height="44" rx="4" /><circle className="metal" cx="24" cy="20" r="13" /><circle className="chip" cx="24" cy="20" r="3.6" /><path className="gold" d="M35 40 26 24" /></>}
    </svg>
  )
}
