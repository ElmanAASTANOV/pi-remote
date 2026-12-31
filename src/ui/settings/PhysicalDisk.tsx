import { useState } from 'react'
import { say } from '../../language'
import { bytes, percent } from '../../format'
import type { Disk, DiskKind, Part, Volume } from '../../probe/read'
import { openApp } from '../../store'
import { partOf } from '../Medium'
import { Icon } from '../icons'

/** What people call the place a disk is mounted at. */
export const placeName = (mount: string) => (mount === '/' ? say('physicalDisk.system') : mount === '[SWAP]' ? say('physicalDisk.swap') : /^\/boot/.test(mount) ? say('physicalDisk.startFiles') : (mount.split('/').at(-1) ?? mount))

const [CENTER, INNER, OUTER] = [120, 66, 108]
/** Degrees between two parts, and the least a part gets, so that a small one can still be seen and hit. */
const [GAP, LEAST] = [4, 16]

interface Slice { part: Part | null; size: number; volume: Volume | null; from: number; to: number }

/** Shares the ring out by size, after each part got the least it needs. */
export function slices(disk: Disk, volumes: Volume[]): Slice[] {
  const left = disk.size - disk.parts.reduce((sum, p) => sum + p.size, 0)
  const all: { part: Part | null; size: number }[] = disk.parts.map((part) => ({ part, size: part.size }))
  if (left > disk.size * 0.02 || all.length === 0) all.push({ part: null, size: all.length ? left : disk.size })
  const room = 360 - all.length * (GAP + LEAST)
  const total = all.reduce((sum, s) => sum + s.size, 0)
  let at = 0
  return all.map(({ part, size }) => {
    const from = at
    const to = from + LEAST + (size / total) * room
    at = to + GAP
    return { part, size, from, to, volume: volumes.find((v) => v.source === `/dev/${part?.name}` || (!!part?.mount && v.mount === part.mount)) ?? null }
  })
}

const point = (angle: number, radius: number) => {
  const a = ((angle - 90) * Math.PI) / 180
  return `${(CENTER + radius * Math.cos(a)).toFixed(2)} ${(CENTER + radius * Math.sin(a)).toFixed(2)}`
}
/** A piece of a ring, from one angle to another and one radius to another. */
export function piece(from: number, to: number, inner: number, outer: number): string {
  const end = Math.min(to, from + 359.9)
  const large = end - from > 180 ? 1 : 0
  return `M${point(from, outer)}A${outer} ${outer} 0 ${large} 1 ${point(end, outer)}L${point(end, inner)}A${inner} ${inner} 0 ${large} 0 ${point(from, inner)}z`
}

export function PhysicalDisk({ disk, volumes, onManage }: { disk: Disk; volumes: Volume[]; onManage: () => void }) {
  const [over, setOver] = useState<string | null>(null)
  const all = slices(disk, volumes)
  const colour = (s: Slice, i: number) => (!s.part ? 'part-none' : `part-${(i % 4) + 1}`)
  const shown = all.find((s) => (s.part?.name ?? '') === over)
  return (
    <section className="physical">
      <svg className="part-ring" viewBox="0 0 240 240" role="img" aria-label={`${disk.label}, ${bytes(disk.size)}. ${all.map((s) => `${nameOf(s)} ${bytes(s.size)}`).join(', ')}`}>
        <circle cx={CENTER} cy={CENTER} r={OUTER + 7} className="ring-edge" />
        {all.map((s, i) => {
          const name = s.part?.name ?? ''
          const full = s.volume ? partOf(s.volume) : 0
          return (
            <g key={name} className={`${colour(s, i)}${over === name ? ' over' : over !== null ? ' away' : ''}`} onPointerEnter={() => setOver(name)} onPointerLeave={() => setOver(null)}>
              <path d={piece(s.from, s.to, INNER, OUTER)} className="part-room" />
              {full > 0 && <path d={piece(s.from, s.to, INNER, INNER + (OUTER - INNER) * full)} className="part-used" />}
            </g>
          )
        })}
        {shown ? (
          <><text x={CENTER} y={CENTER - 4} className="ring-big">{bytes(shown.size)}</text><text x={CENTER} y={CENTER + 16} className="ring-small">{nameOf(shown)}</text></>
        ) : (
          <><DiskSign kind={disk.kind} /><text x={CENTER} y={CENTER + 30} className="ring-big">{bytes(disk.size)}</text></>
        )}
      </svg>
      <div className="physical-text">
        <header><h3>{disk.label}</h3><button className="pill" onClick={onManage}>{say('physicalDisk.manage')}</button></header>
        <p className="chips">{disk.model && <span>{disk.model}</span>}{disk.made && <span>{say('physicalDisk.made', { made: disk.made })}</span>}{disk.readOnly && <span>{say('physicalDisk.readOnly')}</span>}<span>{say('physicalDisk.dev', { name: disk.name })}</span></p>
        <ul className="parts-list">
          {all.map((s, i) => {
            const mounted = s.volume?.mount ?? (s.part?.mount?.startsWith('/') ? s.part.mount : null)
            const text = (
              <>
                <i className={colour(s, i)} />
                <span><b>{nameOf(s)}</b><small>{!s.part ? say('physicalDisk.spaceNoPartUses') : [s.part.name, s.part.type, mounted ?? (s.part.mount ? null : say('physicalDisk.notMounted'))].filter(Boolean).join(', ')}</small></span>
                <span className="part-size"><b>{bytes(s.size)}</b><small>{s.volume ? say('physicalDisk.inUse', { percent: percent(partOf(s.volume) * 100) }) : ''}</small></span>
              </>
            )
            const name = s.part?.name ?? ''
            const hover = { onPointerEnter: () => setOver(name), onPointerLeave: () => setOver(null), className: over === name ? 'over' : undefined }
            return <li key={name} {...hover}>{mounted ? <button title={say('physicalDisk.openFiles', { mounted })} onClick={() => openApp('files', true, mounted)}>{text}<Icon name="chevron" size={11} /></button> : <div>{text}</div>}</li>
          })}
        </ul>
      </div>
    </section>
  )
}

const nameOf = ({ part }: Slice) => (!part ? say('physicalDisk.notDivided') : part.mount ? placeName(part.mount) : (part.label ?? say('physicalDisk.unnamedPart')))

/** A small drawing of the kind of disk, for the middle of the ring. */
export function DiskSign({ kind }: { kind: DiskKind }) {
  return (
    <g className="disk-sign" transform={`translate(${CENTER - 24} ${CENTER - 44})`}>
      {kind === 'card' && <><path d="M11 3h20l8 8v11l3 4v6l-3 3v9a3 3 0 0 1-3 3H11a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3z" /><path className="gold" d="M14 9v7M19 9v7M24 9v7M29 9v7" /></>}
      {kind === 'usb' && <><rect x="13" y="16" width="22" height="31" rx="4" /><rect className="metal" x="16.5" y="3" width="15" height="13" rx="1.5" /><path className="gold" d="M21 8v3M27 8v3" /></>}
      {kind === 'nvme' && <><rect x="13" y="1" width="22" height="46" rx="2.5" /><path className="gold" d="M16 45v-4M20 45v-4M24 45v-4M32 45v-4" /><rect className="chip" x="17" y="6" width="14" height="12" rx="1.5" /><rect className="chip" x="17" y="22" width="14" height="12" rx="1.5" /></>}
      {(kind === 'ssd' || kind === 'disk') && <><rect x="7" y="4" width="34" height="42" rx="5" /><rect className="chip" x="13" y="11" width="22" height="13" rx="2" /><path className="gold" d="M14 41h13" /></>}
      {kind === 'hdd' && <><rect x="6" y="3" width="36" height="44" rx="4" /><circle className="metal" cx="24" cy="20" r="13" /><circle className="chip" cx="24" cy="20" r="3.6" /><path className="gold" d="M35 40 26 24" /></>}
    </g>
  )
}
