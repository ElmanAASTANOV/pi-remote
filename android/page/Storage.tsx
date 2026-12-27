/** What fills the disks, and what can be done with each of them. */
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { addPart, deletePart, ejectDisk, eraseDisk, formatPart, growPart, loadDisks, mountPart, nameOf, renamePart, setAlways, unmountPart, useDisks, type NewPart } from '../../src/disks'
import { bytes, percent } from '../../src/format'
import { useMonitor } from '../../src/monitor'
import { cleanLabel, growsInto, SECTOR, type DiskDetails, type DiskFacts, type DiskPart, type FileSystem, type Gap } from '../../src/probe/disks'
import type { DiskKind } from '../../src/probe/read'
import type { Space } from '../../src/probe/space'
import { measure, useSpace } from '../../src/space'
import { useApp } from '../../src/store'
import { readableTreemap } from '../../src/treemap'
import { Icon, type IconName } from '../../src/ui/icons'
import { open } from './nav'
import { Badge, Bar, Empty, Facts, Field, FormSheet, Group, IconButton, Next, Row, Scroll, Sheet, Spinner, SwitchRow, TextButton } from './parts'

const placeName = (mount: string) => (mount === '/' ? 'System' : mount === '[SWAP]' ? 'Swap' : /^\/boot/.test(mount) ? 'Start files' : (mount.split('/').at(-1) ?? mount))
const SIGNS: Record<DiskKind, IconName> = { card: 'memory', usb: 'usb', nvme: 'storage', ssd: 'storage', hdd: 'storage', disk: 'storage' }
const goTo = (path: string) => open({ is: 'folder', path, as: useApp.getState().as }, 'files')

export function StoragePage() {
  const { volumes, disks } = useApp((s) => s.info!)
  const main = volumes.find((v) => v.mount === '/') ?? volumes[0]
  const others = volumes.filter((v) => v !== main)
  const measured = useSpace((s) => (main ? s[main.mount] : undefined))
  useEffect(() => { if (main && !useSpace.getState()[main.mount]) void measure(main.mount, main.used) }, [main?.mount])
  const again = () => (main ? measure(main.mount, main.used) : Promise.resolve())
  const part = main ? main.used / Math.max(1, main.used + main.free) : 0
  // Linux holds back about 5 percent for itself, so that it still runs when the disk is full.
  const kept = main ? main.size - main.used - main.free : 0
  const shares: { id: string; name: string; bytes: number }[] = main ? [
    ...(measured?.space?.shares ?? [{ id: 'used', name: 'In use', bytes: main.used }]),
    ...(kept > main.size * 0.01 ? [{ id: 'kept', name: 'Kept back for the system', bytes: kept }] : []), { id: 'free', name: 'Free', bytes: main.free },
  ] : []
  return (
    <>
      <Bar title="Storage and disks"><IconButton icon="gauge" label="Show activity" onClick={() => { useMonitor.setState({ page: 'storage', log: null }); open({ is: 'monitor' }) }} /></Bar>
      <Scroll onRefresh={again}>
        {main && (
          <section className="card room">
            <p className="room-free"><b>{bytes(main.free)}</b> free<small>of {bytes(main.size)}, {percent(part * 100)} in use{part >= 0.9 && '. Almost full, which can stop programs from working.'}</small></p>
            <div className="shares" aria-hidden="true">{shares.filter((s) => s.bytes > 0).map((s) => <i key={s.id} className={`share-${s.id}`} style={{ flexGrow: s.bytes / main.size }} />)}</div>
            <ul>{shares.map((s) => <li key={s.id}><i className={`share-${s.id}`} />{s.name}<b>{bytes(s.bytes)}</b></li>)}</ul>
            {measured?.busy ? <Spinner text="Counting all files…" /> : measured?.problem ? <TextButton onClick={again}>Not counted. Try again</TextButton>
              : measured?.partial ? <TextButton onClick={() => void measure(main.mount, main.used, true)}>Count files of others too</TextButton> : null}
          </section>
        )}
        {main && !!measured?.space?.folders.length && <FolderMap space={measured.space} used={main.used} />}
        {others.length > 0 && (
          <Group title="Other places">
            <div className="card list">{others.map((v) => (
              <Row key={v.mount} lead={<Badge icon="folder" tint="blue" />} title={placeName(v.mount)} note={`${bytes(v.free)} free of ${bytes(v.size)}`} end={<Next />} onClick={() => goTo(v.mount)} />
            ))}</div>
          </Group>
        )}
        {disks.length > 0 && (
          <Group title="Disks" note="Open, eject, format or divide them">
            <div className="card list">{disks.map((d) => <Row key={d.name} lead={<Badge icon={SIGNS[d.kind]} tint="teal" />} title={d.label} note={[d.model, bytes(d.size)].filter(Boolean).join(', ')} end={<Next />} onClick={() => open({ is: 'disk', name: d.name })} />)}</div>
          </Group>
        )}
      </Scroll>
    </>
  )
}

const [WIDE, HIGH] = [360, 330]
const last = (path: string) => path.slice(path.lastIndexOf('/') + 1)

/** The folders that take up the most, each tile as large as its folder. Those too small to tap follow as a list. */
function FolderMap({ space, used }: { space: Space; used: number }) {
  const { tiles, small } = useMemo(() => {
    const rest = Math.max(0, used - space.folders.reduce((sum, f) => sum + f.bytes, 0))
    const together = (few: Space['folders']) => ({ path: '', bytes: rest + few.reduce((sum, f) => sum + f.bytes, 0), kind: 'rest' as const })
    const wide = (path: string) => Math.min(124, Math.max(84, (path ? last(path) : 'Smaller').length * 9 + 24))
    return readableTreemap(space.folders, (f) => f.bytes, together, WIDE, HIGH, (t) => t.width >= wide(t.item.path) && t.height >= 58)
  }, [space, used])
  return (
    <Group title="Largest folders" note="Tap one to open it">
      <div className="map" style={{ aspectRatio: `${WIDE} / ${HIGH}` }}>
        {tiles.map(({ item: f, x, y, width, height }) => {
          const place = { left: `${(x / WIDE) * 100}%`, top: `${(y / HIGH) * 100}%`, width: `${(width / WIDE) * 100}%`, height: `${(height / HIGH) * 100}%` }
          const words = <span><b>{f.path ? last(f.path) : 'Smaller'}</b>{bytes(f.bytes)}</span>
          return f.path ? <button key={f.path} className={`share-${f.kind}`} style={place} aria-label={`${f.path}, ${bytes(f.bytes)}`} onClick={() => goTo(f.path)}>{words}</button> : <div key="rest" className="share-rest" style={place}>{words}</div>
        })}
      </div>
      {small.length > 0 && <div className="card list after-map">{small.slice(0, 12).map((f) => <Row key={f.path} lead={<span className={`row-sign share-${f.kind}`}><Icon name="folder" size={20} /></span>} title={last(f.path)} note={f.path} end={<b>{bytes(f.bytes)}</b>} onClick={() => goTo(f.path)} />)}</div>}
    </Group>
  )
}

// ---- one disk

const KINDS: Record<FileSystem, [string, string]> = {
  ext4: ['For this Pi', 'ext4, the safest for Linux'], exfat: ['For Mac, Windows and the Pi', 'exFAT, takes files of any size'], vfat: ['For everything, also cameras', 'FAT32, files up to 4 GB'],
}
const PLACES: Record<string, string> = { '/': 'The system', '/boot': 'Start files', '/boot/firmware': 'Start files' }
const titleOf = (p: DiskPart) => (p.mount && PLACES[p.mount]) || p.label || (p.mount ? placeName(p.mount) : p.type === 'swap' ? 'Extra memory' : `Part ${p.name}`)

export function DiskPage({ name }: { name: string }) {
  const { facts, problem, busy } = useDisks()
  const [sheet, setSheet] = useState<{ part: string } | { gap: Gap } | 'erase' | null>(null)
  useEffect(() => void loadDisks(), [name])
  const d = facts?.disks.find((x) => x.name === name)
  const parts = d ? (d.whole ? [d.whole] : d.parts) : []
  const pieces: ({ size: number; start: number; part: DiskPart } | { size: number; start: number; gap: Gap })[] = d
    ? [...parts.map((part) => ({ size: part.size, start: part.start, part })), ...d.gaps.map((gap) => ({ size: gap.size, start: gap.start, gap }))].sort((a, b) => a.start - b.start) : []
  const may = !!d && !d.system && !d.readOnly && facts!.canDivide
  const chosen = sheet && sheet !== 'erase' && 'part' in sheet ? parts.find((p) => p.name === sheet.part) : undefined
  const close = () => setSheet(null)
  return (
    <>
      <Bar title={d?.label ?? 'Disk'} note={d && [d.model, bytes(d.size)].filter(Boolean).join(', ')} />
      <Scroll onRefresh={loadDisks}>
        {problem && <p className="problem" role="alert">{problem}</p>}
        {!facts && !problem && <Spinner text="Looking at the disk…" />}
        {facts && !d && <Empty icon="storage" title="It is no longer there" text="If you did not eject it, plug it in again." />}
        {d && (
          <>
            {busy && <p className="strip" role="status"><i className="spinner" />{busy.text}</p>}
            {d.system && <p className="strip"><Icon name="shield" size={22} />The Pi runs from this disk. So it can only grow here, and nothing on it can go.</p>}
            {!facts!.canDivide && !d.system && <p className="strip"><Icon name="warning" size={22} />This device lacks sfdisk or wipefs, so the app can open and close disks, but not divide them.</p>}
            <div className={busy ? 'pieces busy' : 'pieces'}>
              {pieces.map((p) => 'part' in p ? (
                <button key={p.part.name} className={`piece part-${(parts.indexOf(p.part) % 4) + 1}`} style={{ flexGrow: p.size / d.size } as CSSProperties} onClick={() => setSheet({ part: p.part.name })}>
                  {p.part.used !== null && <i style={{ width: `${Math.max(1, (p.part.used / p.size) * 100)}%` }} />}
                  <span className="row-text"><b>{titleOf(p.part)}</b><small>{p.part.used !== null ? `${percent((p.part.used / p.size) * 100)} in use` : p.part.mount ? 'Open' : p.part.type ? 'Closed' : 'Not formatted'}</small></span><b>{bytes(p.size)}</b><Next />
                </button>
              ) : (
                <button key={p.start} className="piece free" style={{ flexGrow: p.size / d.size }} disabled={!may || !!d.full} onClick={() => setSheet({ gap: p.gap })}><span className="row-text"><b>Free</b><small>{may && !d.full ? 'Tap to make a part' : 'Not used by any part'}</small></span><b>{bytes(p.size)}</b>{may && !d.full && <Icon name="plus" size={20} />}</button>
              ))}
              {!pieces.length && <p className="strip">This disk has no parts yet. Erase it to use it.</p>}
            </div>
            {!d.system && <div className="card list after-map">
              <Row lead={<Badge icon="eject" tint="blue" />} title="Eject" note="Before you unplug it, so that nothing gets lost" onClick={busy ? undefined : () => void ejectDisk(d)} />
              {may && facts!.kinds.length > 0 && <Row lead={<Badge icon="trash" tint="brick" />} title="Erase the whole disk" note="It becomes one new part" bad onClick={busy ? undefined : () => setSheet('erase')} />}
            </div>}
            <Group title="About it"><Facts facts={[['Name on the Pi', d.name], ['Table of parts', d.table], ['Read only', d.readOnly && 'Yes']]} /></Group>
          </>
        )}
      </Scroll>
      {d && chosen && <Part p={chosen} d={d} f={facts!} may={may} onClose={close} />}
      {d && sheet && sheet !== 'erase' && 'gap' in sheet && <NewPartSheet gap={sheet.gap} d={d} f={facts!} onClose={close} />}
      {d && sheet === 'erase' && <KindSheet title={`Erase ${d.label}`} f={facts!} button="Erase" onClose={close} onDone={(to) => void eraseDisk(d, to)} />}
    </>
  )
}

function Part({ p, d, f, may, onClose }: { p: DiskPart; d: DiskDetails; f: DiskFacts; may: boolean; onClose: () => void }) {
  const busy = useDisks((s) => s.busy) !== null
  const [form, setForm] = useState<'format' | 'rename' | null>(null)
  const swap = p.type === 'swap' || p.mount === '[SWAP]'
  const grows = d.readOnly || p === d.whole ? 0 : growsInto(p, f)
  const mine = !d.system && !swap
  if (form === 'format') return <KindSheet title={`Format ${nameOf(p)}`} f={f} label={p.label ?? ''} button="Format" onClose={onClose} onDone={(to) => void formatPart(p, to)} />
  if (form === 'rename') return <Rename p={p} onClose={onClose} />
  const then = (run: () => void) => () => { onClose(); run() }
  return (
    <Sheet label={titleOf(p)} onClose={onClose}>
      <header className="sheet-head"><div><h2>{titleOf(p)}</h2><small>{p.mount && !swap ? `Open at ${p.mount}` : swap ? 'The system uses it when memory runs short' : p.type ? 'Closed. Open it to see its files' : 'Not formatted'}</small></div></header>
      <div className="sheet-form">
        <Facts facts={[['Size', bytes(p.size)], ['In use', p.used !== null && `${bytes(p.used)}, ${percent((p.used / p.size) * 100)}`], ['Kind', p.type === 'vfat' ? 'FAT32' : p.type === 'exfat' ? 'exFAT' : (p.type ?? 'none')], ['Name on the Pi', p.name]]} />
        <div className="card list">
          {p.mount?.startsWith('/') && <Row lead={<Badge icon="folder" tint="blue" />} title="Show its files" onClick={then(() => goTo(p.mount!))} />}
          {mine && p.type && <Row lead={<Badge icon={p.mount ? 'leave' : 'enter'} tint="teal" />} title={p.mount ? 'Close it' : 'Open it'} onClick={busy ? undefined : () => void (p.mount ? unmountPart(p) : mountPart(p))} end={busy && <i className="spinner" />} />}
          {mine && p.type && <SwitchRow lead={<Badge icon="power" tint="green" />} title="Open at each start" note="The Pi starts without it if it is not there" on={p.always} disabled={busy} onChange={(to) => void setAlways(p, to)} />}
          {grows > 0 && <Row lead={<Badge icon="plus" tint="green" />} title={`Make it ${bytes(grows)} larger`} note="With the free space behind it" onClick={busy ? undefined : then(() => void growPart(p, d, grows))} />}
          {may && !swap && p.type && <Row lead={<Badge icon="edit" tint="amber" />} title="Rename" onClick={busy ? undefined : () => setForm('rename')} />}
          {may && !swap && f.kinds.length > 0 && <Row lead={<Badge icon="refresh" tint="brick" />} title="Format" note="Everything on it goes" bad onClick={busy ? undefined : () => setForm('format')} />}
          {may && !swap && p !== d.whole && <Row lead={<Badge icon="trash" tint="brick" />} title="Delete this part" bad onClick={busy ? undefined : then(() => void deletePart(p))} />}
        </div>
      </div>
    </Sheet>
  )
}

const Label = ({ value, set, focus }: { value: string; set: (value: string) => void; focus?: boolean }) => <Field label="Name" value={value} onChange={(v) => set(v.slice(0, 24))} focus={focus} problem={value && cleanLabel(value) !== value ? `The disk will be called ${cleanLabel(value) || '…'}` : null} />

function Rename({ p, onClose }: { p: DiskPart; onClose: () => void }) {
  const [name, setName] = useState(p.label ?? '')
  const label = cleanLabel(name)
  return <FormSheet title={`Rename ${nameOf(p)}`} button="Rename" off={!label || label === p.label} onClose={onClose} run={() => renamePart(p, label).then((done) => (done ? null : 'Not renamed.'))}><Label value={name} set={setName} focus /></FormSheet>
}

/** Asks for the kind and the name of a new file system. The question if you are sure comes after it. */
function KindSheet({ title, f, label: start = '', button, onClose, onDone, children }: { title: string; f: DiskFacts; label?: string; button: string; onClose: () => void; onDone: (to: NewPart) => void; children?: ReactNode }) {
  const [name, setName] = useState(start)
  const [kind, setKind] = useState<FileSystem>(f.kinds[0] ?? 'ext4')
  const label = cleanLabel(name)
  return (
    <FormSheet title={title} button={button} off={!label} onClose={onClose} run={() => onDone({ kind, label })}>
      {children}
      <div className="card list" role="radiogroup" aria-label="What it is for">{f.kinds.map((k) => (
        <button type="button" key={k} className="row" role="radio" aria-checked={k === kind} onClick={() => setKind(k)}><span className="row-text"><b>{KINDS[k][0]}</b><small>{KINDS[k][1]}</small></span><span className="radio" /></button>
      ))}</div>
      <Label value={name} set={setName} />
    </FormSheet>
  )
}

function NewPartSheet({ gap, d, f, onClose }: { gap: Gap; d: DiskDetails; f: DiskFacts; onClose: () => void }) {
  const [share, setShare] = useState(100)
  const length = share === 100 ? gap.length : Math.max(32, Math.round((gap.length * share) / 100 / 2048)) * 2048
  return (
    <KindSheet title="New part" f={f} button="Make it" onClose={onClose} onDone={(to) => void addPart(d, { start: gap.start, length }, to)}>
      <label className="slide stacked"><span><b>{bytes(length * SECTOR)}</b>{share < 100 && <small>{bytes(gap.size - length * SECTOR)} stay free</small>}</span><input type="range" min={1} max={100} value={share} aria-label="Size" aria-valuetext={bytes(length * SECTOR)} style={{ ['--part' as string]: `${share}%` }} onChange={(e) => setShare(Number(e.target.value))} /></label>
    </KindSheet>
  )
}
