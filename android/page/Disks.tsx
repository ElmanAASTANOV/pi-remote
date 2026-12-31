/** All that has to do with storage: the disks, new ones, how they are, and the folders that others at home can open. */
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { say } from '../../src/language'
import { toSshError } from '../../src/backend'
import { addPart, contentsOf, deletePart, ejectDisk, eraseDisk, fillOf, formatPart, getHealthProgram, growPart, isNew, loadDisks, loadHealth, mounted, mountPart, nameOf, purposesOf, renamePart, setAlways, setUpDisk, spareDisks, unmountPart, useDisks, warningsOf, type NewPart } from '../../src/disks'
import { crumbs, joinPath, opensAs, sortEntries } from '../../src/files'
import { hasFirewall } from '../../src/firewall'
import { readFolder, useFolder } from '../../src/folders'
import { bytes, percent } from '../../src/format'
import { usePageVisible, useReadings } from '../../src/pace'
import { cleanLabel, growsInto, SECTOR, type DiskDetails, type DiskFacts, type DiskPart, type FileSystem, type Gap } from '../../src/probe/disks'
import type { DiskKind } from '../../src/probe/read'
import { addressesOf, type Share } from '../../src/probe/shares'
import { installSamba, loadSharePeople, loadShares, removeShare, useShareForm, useShares } from '../../src/shares'
import { useApp } from '../../src/store'
import { healthWords, WAYS } from '../../src/ui/disks/words'
import { Icon, type IconName } from '../../src/ui/icons'
import { WhatFills } from './FolderMap'
import { leavePage, open } from './nav'
import { Badge, Bar, copy, Empty, Facts, Field, FormSheet, Group, Next, PasswordField, Row, Scroll, Sheet, Spinner, SwitchRow, TextButton } from './parts'

const placeName = (mount: string) => (mount === '/' ? say('monitor.system') : mount === '[SWAP]' ? say('monitor.swap') : /^\/boot/.test(mount) ? say('diskView.startFiles') : (mount.split('/').at(-1) ?? mount))
const SIGNS: Record<DiskKind, IconName> = { card: 'memory', usb: 'usb', nvme: 'storage', ssd: 'storage', hdd: 'storage', disk: 'storage' }
export const goTo = (path: string) => open({ is: 'folder', path, as: useApp.getState().as }, 'files')

/** A disk in a list, with how full it is. */
export function DiskRow({ name, kind, label, size, fill, wrong }: { name: string; kind: DiskKind; label: string; size: number; fill: ReturnType<typeof fillOf>; wrong?: string | undefined }) {
  return (
    <button type="button" className="row" onClick={() => open({ is: 'disk', name }, 'disks')}>
      <Badge icon={SIGNS[kind]} tint="teal" />
      <span className="disk-room"><span><b>{label}</b><small className={wrong ? 'bad' : ''}>{wrong ?? (fill ? say('storage.freeOf', { free: bytes(fill.free), size: bytes(size) }) : say('storage.notOpen', { size: bytes(size) }))}</small></span>{fill && <span className={fill.part >= 0.9 ? 'meter high' : 'meter'}><i style={{ width: `${Math.min(100, fill.part * 100)}%` }} /></span>}</span>
      <Next />
    </button>
  )
}

export function DisksHome() {
  const { disks, volumes } = useApp((s) => s.info!)
  const { facts, health } = useDisks()
  const shares = useShares((s) => s.facts)
  const read = () => Promise.all([loadDisks().then(() => loadHealth()), loadShares()])
  const plugged = disks.map((d) => d.name).join()
  useEffect(() => void read(), [plugged])
  return (
    <>
      <Bar title={say('apps.disks')} />
      <Scroll onRefresh={read}>
        <div className="card list">{(facts?.disks ?? disks).map((d) => {
          const details = facts?.disks.find((x) => x.name === d.name)
          return <DiskRow key={d.name} name={d.name} kind={d.kind} label={d.label} size={d.size} fill={fillOf(d, volumes)} wrong={details && warningsOf(details, health)[0]} />
        })}</div>
        <div className="card list after-map">
          <Row lead={<Badge icon="plus" tint="green" />} title={say('setUp.setUpNewDisk')} note={say('setUp.about')} end={<Next />} onClick={() => open({ is: 'set-up-disk' })} />
          <Row lead={<Badge icon="network" tint="blue" />} title={say('shares.sharedFolders')} note={shares?.ours.length ? shares.ours.map((s) => s.name).join(', ') : say('shares.about')} end={<Next />} onClick={() => open({ is: 'shares' })} />
        </div>
      </Scroll>
    </>
  )
}

function HealthCard({ d }: { d: DiskDetails }) {
  const disks = useDisks()
  const { mood, title, text, warnings, numbers, offer } = healthWords(d, disks)
  return (
    <Group title={say('health.health')} action={offer && <TextButton onClick={offer === 'install' ? getHealthProgram : () => void loadHealth(true)}>{say(offer === 'install' ? 'health.install' : offer === 'again' ? 'health.askAgain' : 'health.check')}</TextButton>}>
      <div className="card list"><Row lead={<span className={`row-sign ${mood === 'good' ? 'good' : mood ? 'bad' : ''}`}><Icon name={mood === 'failing' || mood === 'aging' ? 'warning' : 'heart'} size={21} /></span>} title={title} note={text} end={disks.asking && <i className="spinner" />} /></div>
      {warnings.map((w) => <p key={w} className="strip caution"><Icon name="warning" size={22} /><span>{w}</span></p>)}
      {numbers.length > 0 && <div className="after-map"><Facts facts={numbers.map(([name, value]) => [name, value])} /></div>}
    </Group>
  )
}

// ---- one disk

const KINDS: Record<FileSystem, [string, string]> = {
  ext4: [say('diskView.forThisDevice'), say('storage.ext4SafestLinux')], exfat: [say('diskView.macWindowsLinux'), say('storage.exfatTakesFilesAny')], vfat: [say('diskView.everythingAlsoCameras'), say('storage.fat32FilesUp4')],
}
const PLACES: Record<string, string> = { '/': say('diskView.theSystem'), '/boot': say('diskView.startFiles'), '/boot/firmware': say('diskView.startFiles') }
const titleOf = (p: DiskPart) => (p.mount && PLACES[p.mount]) || p.label || (p.mount ? placeName(p.mount) : p.type === 'swap' ? say('diskView.extraMemory') : say('diskView.part', { name: p.name }))

export function DiskPage({ name }: { name: string }) {
  const { facts, problem, busy } = useDisks()
  const [sheet, setSheet] = useState<{ part: string } | { gap: Gap } | 'erase' | null>(null)
  useEffect(() => void loadDisks().then(() => loadHealth()), [name])
  // Monitor knows the system only by the place it is at.
  const d = facts?.disks.find((x) => (name === '/' ? x.system : x.name === name))
  const main = useApp((s) => s.info!.volumes.find((v) => v.mount === '/'))
  const parts = d ? (d.whole ? [d.whole] : d.parts) : []
  const pieces: ({ size: number; start: number; part: DiskPart } | { size: number; start: number; gap: Gap })[] = d
    ? [...parts.map((part) => ({ size: part.size, start: part.start, part })), ...d.gaps.map((gap) => ({ size: gap.size, start: gap.start, gap }))].sort((a, b) => a.start - b.start) : []
  const may = !!d && !d.system && !d.readOnly && facts!.canDivide
  const chosen = sheet && sheet !== 'erase' && 'part' in sheet ? parts.find((p) => p.name === sheet.part) : undefined
  const close = () => setSheet(null)
  return (
    <>
      <Bar title={d?.label ?? say('read.disk')} note={d && [d.model, bytes(d.size)].filter(Boolean).join(', ')} />
      <Scroll onRefresh={loadDisks}>
        {problem && <p className="problem" role="alert">{problem}</p>}
        {!facts && !problem && <Spinner text={say('diskView.lookingDisk')} />}
        {facts && !d && <Empty icon="storage" title={say('diskView.noLongerThere')} text={say('storage.ifDidNotEject')} />}
        {d && (
          <>
            {busy && <p className="strip" role="status"><i className="spinner" />{busy.text}</p>}
            {d.system && <p className="strip"><Icon name="shield" size={22} />{say('storage.deviceRunsFromDisk')}</p>}
            {!facts!.canDivide && !d.system && <p className="strip"><Icon name="warning" size={22} />{say('diskView.deviceLacksSfdiskOr')}</p>}
            <div className={busy ? 'pieces busy' : 'pieces'}>
              {pieces.map((p) => 'part' in p ? (
                <button key={p.part.name} className={`piece part-${(parts.indexOf(p.part) % 4) + 1}`} style={{ flexGrow: p.size / d.size } as CSSProperties} onClick={() => setSheet({ part: p.part.name })}>
                  {p.part.used !== null && <i style={{ width: `${Math.max(1, (p.part.used / p.size) * 100)}%` }} />}
                  <span className="row-text"><b>{titleOf(p.part)}</b><small>{p.part.used !== null ? say('physicalDisk.inUse', { percent: percent((p.part.used / p.size) * 100) }) : p.part.mount ? say('storage.open') : p.part.type ? say('storage.closed') : say('diskView.notFormatted')}</small></span><b>{bytes(p.size)}</b><Next />
                </button>
              ) : (
                <button key={p.start} className="piece free" style={{ flexGrow: p.size / d.size }} disabled={!may || !!d.full} onClick={() => setSheet({ gap: p.gap })}><span className="row-text"><b>{say('storage.free2')}</b><small>{may && !d.full ? say('storage.tapMakePart') : say('storage.notUsedByAny')}</small></span><b>{bytes(p.size)}</b>{may && !d.full && <Icon name="plus" size={20} />}</button>
              ))}
              {!pieces.length && <p className="strip">{say('storage.diskHasNoParts')}</p>}
            </div>
            {!d.system && <div className="card list after-map">
              <Row lead={<Badge icon="eject" tint="blue" />} title={say('sidebar.eject')} note={say('storage.beforeUnplugSoNothing')} onClick={busy ? undefined : () => void ejectDisk(d)} />
              {may && facts!.kinds.length > 0 && <Row lead={<Badge icon="trash" tint="brick" />} title={say('storage.eraseWholeDisk')} note={say('diskView.becomesOneNewPart')} bad onClick={busy ? undefined : () => setSheet('erase')} />}
            </div>}
            <HealthCard d={d} />
            {d.system && main && <WhatFills volume={main} />}
            <Group title={say('storage.aboutIt')}><Facts facts={[[say('diskView.nameDevice'), d.name], [say('storage.tableParts'), d.table], [say('storage.readOnly'), d.readOnly && say('wifiFacts.yes')]]} /></Group>
          </>
        )}
      </Scroll>
      {d && chosen && <Part p={chosen} d={d} f={facts!} may={may} onClose={close} />}
      {d && sheet && sheet !== 'erase' && 'gap' in sheet && <NewPartSheet gap={sheet.gap} d={d} f={facts!} onClose={close} />}
      {d && sheet === 'erase' && <KindSheet title={say('storage.erase', { label: d.label })} f={facts!} button={say('storage.erase2')} onClose={close} onDone={(to) => void eraseDisk(d, to)} />}
    </>
  )
}

function Part({ p, d, f, may, onClose }: { p: DiskPart; d: DiskDetails; f: DiskFacts; may: boolean; onClose: () => void }) {
  const busy = useDisks((s) => s.busy) !== null
  const [form, setForm] = useState<'format' | 'rename' | null>(null)
  const swap = p.type === 'swap' || p.mount === '[SWAP]'
  const grows = d.readOnly || p === d.whole ? 0 : growsInto(p, f)
  const mine = !d.system && !swap
  if (form === 'format') return <KindSheet title={say('storage.format', { nameOf: nameOf(p) })} f={f} label={p.label ?? ''} button={say('storage.format2')} onClose={onClose} onDone={(to) => void formatPart(p, to)} />
  if (form === 'rename') return <Rename p={p} onClose={onClose} />
  const then = (run: () => void) => () => { onClose(); run() }
  return (
    <Sheet label={titleOf(p)} onClose={onClose}>
      <header className="sheet-head"><div><h2>{titleOf(p)}</h2><small>{p.mount && !swap ? say('diskView.openAt', { mount: p.mount }) : swap ? say('diskView.systemUsesWhenMemory') : p.type ? say('storage.closedOpenSeeFiles') : say('diskView.notFormatted')}</small></div></header>
      <div className="sheet-form">
        <Facts facts={[[say('files.size'), bytes(p.size)], [say('storage.inUse'), p.used !== null && `${bytes(p.used)}, ${percent((p.used / p.size) * 100)}`], [say('files.kind'), p.type === 'vfat' ? 'FAT32' : p.type === 'exfat' ? 'exFAT' : (p.type ?? 'none')], [say('diskView.nameDevice'), p.name]]} />
        <div className="card list">
          {p.mount?.startsWith('/') && <Row lead={<Badge icon="folder" tint="blue" />} title={say('storage.showFiles')} onClick={then(() => goTo(p.mount!))} />}
          {mine && p.type && <Row lead={<Badge icon={p.mount ? 'leave' : 'enter'} tint="teal" />} title={p.mount ? say('firewall.closeIt') : say('https.openIt')} onClick={busy ? undefined : () => void (p.mount ? unmountPart(p) : mountPart(p))} end={busy && <i className="spinner" />} />}
          {mine && p.type && <SwitchRow lead={<Badge icon="power" tint="green" />} title={say('diskView.openEachStart')} note={say('storage.deviceStartsWithoutIf')} on={p.always} disabled={busy} onChange={(to) => void setAlways(p, to)} />}
          {grows > 0 && <Row lead={<Badge icon="plus" tint="green" />} title={say('storage.makeLarger', { grows: bytes(grows) })} note={say('storage.withFreeSpaceBehind')} onClick={busy ? undefined : then(() => void growPart(p, d, grows))} />}
          {may && !swap && p.type && <Row lead={<Badge icon="edit" tint="amber" />} title={say('bluetooth.rename')} onClick={busy ? undefined : () => setForm('rename')} />}
          {may && !swap && f.kinds.length > 0 && <Row lead={<Badge icon="refresh" tint="brick" />} title={say('storage.format2')} note={say('storage.everythingGoes')} bad onClick={busy ? undefined : () => setForm('format')} />}
          {may && !swap && p !== d.whole && <Row lead={<Badge icon="trash" tint="brick" />} title={say('storage.deletePart')} bad onClick={busy ? undefined : then(() => void deletePart(p))} />}
        </div>
      </div>
    </Sheet>
  )
}

const Label = ({ value, set, focus }: { value: string; set: (value: string) => void; focus?: boolean }) => <Field label={say('bluetooth.name')} value={value} onChange={(v) => set(v.slice(0, 24))} focus={focus} problem={value && cleanLabel(value) !== value ? say('storage.diskWillBeCalled', { value: cleanLabel(value) || '…' }) : null} />

function Rename({ p, onClose }: { p: DiskPart; onClose: () => void }) {
  const [name, setName] = useState(p.label ?? '')
  const label = cleanLabel(name)
  return <FormSheet title={say('storage.rename', { nameOf: nameOf(p) })} button={say('bluetooth.rename')} off={!label || label === p.label} onClose={onClose} run={() => renamePart(p, label).then((done) => (done ? null : say('storage.notRenamed')))}><Label value={name} set={setName} focus /></FormSheet>
}

/** Asks for the kind and the name of a new file system. The question if you are sure comes after it. */
function KindSheet({ title, f, label: start = '', button, onClose, onDone, children }: { title: string; f: DiskFacts; label?: string; button: string; onClose: () => void; onDone: (to: NewPart) => void; children?: ReactNode }) {
  const [name, setName] = useState(start)
  const [kind, setKind] = useState<FileSystem>(f.kinds[0] ?? 'ext4')
  const label = cleanLabel(name)
  return (
    <FormSheet title={title} button={button} off={!label} onClose={onClose} run={() => onDone({ kind, label })}>
      {children}
      <div className="card list" role="radiogroup" aria-label={say('diskView.whatItIsFor')}>{f.kinds.map((k) => (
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
    <KindSheet title={say('storage.newPart')} f={f} button={say('diskView.makeIt')} onClose={onClose} onDone={(to) => void addPart(d, { start: gap.start, length }, to)}>
      <label className="slide stacked"><span><b>{bytes(length * SECTOR)}</b>{share < 100 && <small>{say('diskView.stayFree', { size: bytes(gap.size - length * SECTOR) })}</small>}</span><input type="range" min={1} max={100} value={share} aria-label={say('files.size')} aria-valuetext={bytes(length * SECTOR)} style={{ ['--part' as string]: `${share}%` }} onChange={(e) => setShare(Number(e.target.value))} /></label>
    </KindSheet>
  )
}

// ---- a new disk

/** From a disk in its box to a folder that is there at each start: which one, what for, and a name. */
export function SetUpPage() {
  const { facts, problem, busy } = useDisks()
  const [picked, setPicked] = useState<string | null>(null)
  const [kind, setKind] = useState<FileSystem | null>(null)
  const [label, setLabel] = useState('')
  const [ready, setReady] = useState<{ folder: string; label: string } | null>(null)
  // Whoever is here is about to plug one in.
  useReadings(async () => { if (!useDisks.getState().busy) await loadDisks() }, 4, usePageVisible() && !ready)
  const spare = facts ? spareDisks(facts) : []
  const fresh = spare.filter(isNew)
  const d = spare.find((x) => x.name === picked) ?? (spare.length === 1 ? spare[0] : fresh.length === 1 ? fresh[0] : undefined)
  const ways = facts ? purposesOf(facts) : []
  const way = kind ?? ways[0]
  const clean = cleanLabel(label)
  const go = async () => {
    if (!d || !way || !clean) return
    const folder = await setUpDisk(d, { kind: way, label: clean })
    if (folder) setReady({ folder, label: clean })
  }
  if (ready) return (
    <>
      <Bar title={say('setUp.setUpNewDisk')} />
      <Scroll>
        <Empty icon="check" title={say('setUp.isReady', { label: ready.label })} text={say('setUp.opensAtEachStart', { folder: ready.folder })} />
        <div className="card list">
          <Row lead={<Badge icon="network" tint="blue" />} title={say('setUp.shareIt')} note={say('setUp.shareItText')} end={<Next />} onClick={() => { leavePage(); open({ is: 'shares', folder: ready.folder }) }} />
          <Row lead={<Badge icon="folder" tint="amber" />} title={say('diskView.showFiles')} note={ready.folder} end={<Next />} onClick={() => goTo(ready.folder)} />
        </div>
      </Scroll>
    </>
  )
  const may = facts?.canDivide && spare.length > 0
  return (
    <>
      <Bar title={say('setUp.setUpNewDisk')} />
      <Scroll>
        {problem && <p className="problem" role="alert">{problem}</p>}
        {!facts && !problem && <Spinner text={say('diskView.lookingDisk')} />}
        {facts && !facts.canDivide && <p className="strip"><Icon name="warning" size={22} /><span>{say('diskView.deviceLacksSfdiskOr')}</span></p>}
        {facts && !spare.length && <Empty icon="usb" title={say('setUp.whichDisk')} text={say('setUp.plugOneIn')} />}
        {may && (
          <>
            <Group title={say('setUp.whichDisk')}>
              <div className="card list" role="radiogroup" aria-label={say('setUp.whichDisk')}>{spare.map((x) => (
                <button type="button" key={x.name} className="row" role="radio" aria-checked={x === d} disabled={!!busy} onClick={() => setPicked(x.name)}><Badge icon={SIGNS[x.kind]} tint={isNew(x) ? 'green' : 'teal'} /><span className="row-text"><b>{x.label}{isNew(x) && ` (${say('setUp.new')})`}</b><small>{[x.model, bytes(x.size), x.name].filter(Boolean).join(', ')}</small><small>{contentsOf(x)}</small></span><span className="radio" /></button>
              ))}</div>
            </Group>
            <Group title={say('setUp.whatIsItFor')}>
              <div className="card list" role="radiogroup" aria-label={say('setUp.whatIsItFor')}>{ways.map((k) => (
                <button type="button" key={k} className="row" role="radio" aria-checked={k === way} disabled={!!busy} onClick={() => setKind(k)}><span className="row-text"><b>{WAYS[k].name}</b><small>{WAYS[k].text}</small></span><span className="radio" /></button>
              ))}</div>
            </Group>
            <Group title={say('setUp.whatIsItCalled')}><Label value={label} set={setLabel} /></Group>
          </>
        )}
      </Scroll>
      {may && <footer className="thumb">
        <p className="footnote" role="status">{busy ? busy.text : d ? (isNew(d) ? say('setUp.nothingLost') : say('setUp.everythingGoes', { label: d.label })) : ''}</p>
        <button className="strong wide" disabled={!d || !way || !clean || !!busy} onClick={() => void go()}>{busy && <i className="spinner" />}{say('setUp.setItUp')}</button>
      </footer>}
    </>
  )
}

// ---- shared folders

export function SharesPage({ folder }: { folder?: string | undefined }) {
  const { facts, problem, busy } = useShares()
  const [shown, setShown] = useState<string | null>(null)
  const [wish, setWish] = useState(folder)
  useEffect(() => void loadShares(), [])
  // Who has a password is known only to the administrator, so that comes first.
  const edit = (old: Share | null, at = '') => void loadSharePeople().then((may) => may && open({ is: 'share', name: old?.name ?? null, folder: at }))
  const there = facts?.samba === 'on' || facts?.samba === 'off'
  useEffect(() => {
    if (!wish || !there) return
    setWish(undefined)
    edit(null, wish)
  }, [wish, there])
  const now = facts?.ours.find((s) => s.name === shown)
  return (
    <>
      <Bar title={say('shares.sharedFolders')} note={facts?.ours.length ? say('shares.foundAs', { host: facts.host }) : undefined} />
      <Scroll onRefresh={loadShares}>
        {problem && <p className="problem" role="alert">{problem}</p>}
        {busy && <p className="strip" role="status"><i className="spinner" />{busy}</p>}
        {!facts && !problem && <Spinner text={say('shares.reading')} />}
        {facts?.samba === 'none' && <Empty icon="warning" title={say('shares.needsSamba')} text={say('shares.cantInstall')} />}
        {facts?.samba === 'missing' && !busy && <Empty icon="network" title={say('shares.needsSamba')} text={say('shares.needsSambaText')}><button className="strong" onClick={installSamba}>{say('shares.install')}</button></Empty>}
        {there && !facts.ours.length && !busy && <Empty icon="folder" title={say('shares.about')} text={say('shares.nothingShared')} />}
        {!!facts?.ours.length && <div className="card list">{facts.ours.map((s) => (
          <Row key={s.name} lead={<Badge icon="folder" tint={s.away ? 'slate' : 'amber'} />} title={s.name} note={s.away ? say('shares.diskAway') : s.guests ? say('shares.everybody') : say('shares.only', { value: s.people.join(', ') })} end={<Next />} onClick={() => setShown(s.name)} />
        ))}</div>}
        {!!facts?.others.length && <Group title={say('shares.madeByHand')} note={say('shares.madeByHandText')}><Facts facts={facts.others.map((s) => [s.name, s.folder])} /></Group>}
      </Scroll>
      {there && <footer className="thumb"><button className="strong wide" disabled={!!busy} onClick={() => edit(null)}><Icon name="plus" size={20} />{say('shares.shareFolder')}</button></footer>}
      {now && facts && <ShareSheet s={now} host={facts.host} busy={!!busy} onClose={() => setShown(null)} edit={() => { setShown(null); edit(now) }} />}
    </>
  )
}

function ShareSheet({ s, host, busy, onClose, edit }: { s: Share; host: string; busy: boolean; onClose: () => void; edit: () => void }) {
  const at = addressesOf(host, s.name)
  const address = (name: string, value: string, how: string) => <Row title={value} note={<>{name}. {how}</>} end={<Icon name="copy" size={19} />} onClick={() => copy(value)} />
  return (
    <Sheet label={s.name} onClose={onClose}>
      <header className="sheet-head"><div><h2>{s.name}</h2><small>{s.folder}</small></div></header>
      <div className="sheet-form">
        <div className="card list wraps">
          {address(say('shares.onAndroid'), at.mac, say('shares.onAndroidHow'))}
          {address(say('shares.onMac'), at.mac, say('shares.onMacHow'))}
          {address(say('shares.onWindows'), at.windows, say('shares.onWindowsHow'))}
        </div>
        <div className="card list">
          <Row lead={<Badge icon="people" tint="violet" />} title={s.guests ? say('shares.everybody') : say('shares.only', { value: s.people.join(', ') })} note={say(s.change ? 'shares.mayChange' : 'shares.onlyRead')} />
          <Row lead={<Badge icon="folder" tint="blue" />} title={say('storage.showFiles')} onClick={() => { onClose(); goTo(s.folder) }} />
          <Row lead={<Badge icon="edit" tint="amber" />} title={say('shares.change')} onClick={busy ? undefined : edit} />
          <Row lead={<Badge icon="close" tint="brick" />} title={say('shares.stopIt')} bad onClick={busy ? undefined : () => { onClose(); removeShare(s) }} />
        </div>
      </div>
    </Sheet>
  )
}

export function SharePage({ name, folder }: { name: string | null; folder: string }) {
  const old = useShares.getState().facts?.ours.find((s) => s.name === name) ?? null
  const [first] = useState(old)
  const f = useShareForm(first, folder, () => leavePage())
  return (
    <>
      <Bar title={first ? first.name : say('shares.shareFolder')} />
      <Scroll>
        <Group title={say('shares.whichFolder')}><FolderList folder={f.folder} set={f.setFolder} /></Group>
        <Group title={say('shares.whatName')}><Field label={say('bluetooth.name')} value={f.name} onChange={(v) => f.setName(v.slice(0, 40))} problem={f.clean && f.clean !== f.name ? say('shares.willBeCalled', { value: f.clean }) : null} /></Group>
        <Group title={say('shares.whoMayOpen')}>
          {!f.guests && <div className="card list">{f.people.map((p) => (
            <div key={p.name} className="share-person">
              <SwitchRow title={p.name} note={p.about} on={p.on} onChange={() => f.toggle(p.name)} />
              {p.on && (p.asks ? <PasswordField label={say('shares.newPassword')} value={p.password} onChange={(v) => f.setPassword(p.name, v)} /> : <TextButton onClick={() => f.renew(p.name)}>{say('shares.changePassword')}</TextButton>)}
            </div>
          ))}</div>}
          {!f.guests && f.people.some((p) => p.on && p.asks) && <p className="footnote">{say('shares.passwordOnlyHere')}</p>}
          <div className="card list after-map">
            <SwitchRow title={say('shares.withoutPassword')} note={say('shares.withoutPasswordText')} on={f.guests} onChange={f.setGuests} />
            <SwitchRow title={say('shares.mayChange')} note={say('shares.mayChangeText')} on={f.change} onChange={f.setChange} />
          </div>
        </Group>
      </Scroll>
      <footer className="thumb">
        <p className="footnote" role="status">{f.wrong ?? (hasFirewall() ? say('shares.onlyAtHome') : '')}</p>
        <button className="strong wide" disabled={!!f.wrong || f.busy} onClick={() => void f.save()}>{f.busy && <i className="spinner" />}{first ? say('shares.save') : say('shares.shareIt')}</button>
      </footer>
    </>
  )
}

/** Chooses a folder of the device. The one that is open is the one that counts. */
function FolderList({ folder, set }: { folder: string; set: (folder: string) => void }) {
  const info = useApp((s) => s.info!)
  const places = [...mounted(info).map((m) => ({ name: m.name, path: m.volume.mount, icon: m.icon })), ...(info.home ? [{ name: say('shares.myFolder'), path: info.home, icon: 'home' as const }] : [])]
  const now = useFolder(null, folder || null)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => {
    if (!folder) return
    let over = false
    setProblem(null)
    readFolder(null, folder).catch((e) => !over && setProblem(toSshError(e).message))
    return () => { over = true }
  }, [folder])
  const inside = useMemo(() => sortEntries((now?.entries ?? []).filter((e) => opensAs(e) === 'folder' && e.usable && !e.name.startsWith('.')), 'name', false), [now])
  const top = places.find((p) => folder === p.path || folder.startsWith(`${p.path}/`))?.path ?? ''
  const way = crumbs(folder || '/').filter((c) => c.path.length >= Math.max(2, top.length))
  return (
    <>
      <nav className="chips" aria-label={say('sidebar.places')}>{places.map((p) => <button key={p.path} type="button" aria-pressed={p.path === top} onClick={() => set(p.path)}><Icon name={p.icon} size={19} />{p.name}</button>)}</nav>
      {folder && <div className="card list after-map">
        <p className="folder-way">{way.map((c, i) => <button key={c.path} type="button" aria-current={i === way.length - 1 ? 'page' : undefined} onClick={() => set(c.path)}>{c.name}</button>)}</p>
        {problem ? <p className="problem">{problem}</p> : !now ? <Spinner /> : !inside.length ? <p className="footnote">{say('shares.noFoldersInside')}</p>
          : inside.slice(0, 60).map((e) => <Row key={e.name} lead={<Badge icon="folder" tint="amber" />} title={e.name} end={<Next />} onClick={() => set(joinPath(folder, e.name))} />)}
      </div>}
    </>
  )
}
