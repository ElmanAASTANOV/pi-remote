import { useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { rich, say } from '../../language'
import { addPart, deletePart, ejectDisk, eraseDisk, formatPart, growPart, mountPart, renamePart, setAlways, unmountPart, useDisks, type NewPart } from '../../disks'
import { bytes, percent } from '../../format'
import { cleanLabel, growsInto, SECTOR, type DiskDetails, type DiskFacts, type DiskPart, type FileSystem, type Gap } from '../../probe/disks'
import { openApp, useApp } from '../../store'
import { Icon } from '../icons'
import { Page, Switch } from '../settings/parts'
import { DiskSign, placeName } from './DiskSign'
import { WhatFills } from './FolderMap'
import { HealthCard } from './HealthCard'

export const KINDS: Record<FileSystem, { name: string; text: string }> = {
  ext4: { name: say('diskView.forThisDevice'), text: say('diskView.ext4SafestLinuxMac') },
  exfat: { name: say('diskView.macWindowsLinux'), text: say('diskView.exfatTakesFilesAny') },
  vfat: { name: say('diskView.everythingAlsoCameras'), text: say('diskView.fat32FilesUp4') },
}
const PLACES: Record<string, string> = { '/': say('diskView.theSystem'), '/boot': say('diskView.startFiles'), '/boot/firmware': say('diskView.startFiles') }
const titleOf = (p: DiskPart) => (p.mount && PLACES[p.mount]) || p.label || (p.mount ? placeName(p.mount) : p.type === 'swap' ? say('diskView.extraMemory') : say('diskView.part', { name: p.name }))

/** One disk from close up: a bar with its parts, and what can be done with each. */
export function DiskView({ name }: { name: string }) {
  const { facts, problem, busy } = useDisks()
  const [chosen, setChosen] = useState<string | null>(null)
  const [erasing, setErasing] = useState(false)
  const main = useApp((s) => s.info!.volumes.find((v) => v.mount === '/'))
  const d = facts?.disks.find((x) => x.name === name)
  const parts = d ? (d.whole ? [d.whole] : d.parts) : []
  const pieces: ({ key: string; size: number; part: DiskPart } | { key: string; size: number; gap: Gap })[] = d ? [
    ...parts.map((part) => ({ key: part.name, size: part.size, part })), ...d.gaps.map((gap) => ({ key: `+${gap.start}`, size: gap.size, gap })),
  ].sort((a, b) => ('part' in a ? a.part.start : a.gap.start) - ('part' in b ? b.part.start : b.gap.start)) : []
  const shown = pieces.find((p) => p.key === chosen) ?? pieces.toSorted((a, b) => Number('gap' in a) - Number('gap' in b) || b.size - a.size)[0]
  const may = !!d && !d.system && !d.readOnly && facts!.canDivide
  return (
    <Page icon="storage" tint="amber" title={d?.label ?? say('diskView.disk')} about={d ? [d.model, bytes(d.size), `/dev/${d.name}`].filter(Boolean).join(', ') : facts ? say('diskView.noLongerThere') : say('diskView.reading')}>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {!facts && !problem && <div className="reading"><span className="spinner" /> {say('diskView.lookingDisk')}</div>}
      {facts && !d && <p className="sh-none"><Icon name="storage" size={26} /><span>{say('diskView.deviceNoLongerShows')}</span></p>}
      {d && (
        <>
          <section className={busy ? 'dk-hero busy' : 'dk-hero'}>
            <header>
              <DiskSign kind={d.kind} />
              <div><small>{d.system ? say('diskView.deviceRunsFrom') : d.whole ? say('diskView.notDivided') : say('diskView.parts', { n: parts.length })}</small><h3>{busy ? busy.text : d.gaps.length ? say('diskView.notUsedByAny', { size: bytes(d.gaps.reduce((n, g) => n + g.size, 0)) }) : say('diskView.fullyUsed')}</h3></div>
              {d.system && <span className="dk-lock"><Icon name="lock" size={14} /> {say('diskView.protected')}</span>}
              {busy && <span className="spinner" />}
            </header>
            <div className="dk-bar" role="listbox" aria-label={say('diskView.partsDisk')}>
              {pieces.map((p, i) => (
                <button key={p.key} type="button" role="option" aria-selected={p === shown} className={'part' in p ? `part-${(parts.indexOf(p.part) % 4) + 1}` : 'dk-gap'} style={{ flexGrow: Math.max(p.size / d.size, 0.1), animationDelay: `${i * 70}ms` } as CSSProperties} onClick={() => setChosen(p.key)}>
                  {'part' in p && p.part.used !== null && <i style={{ transform: `scaleX(${Math.max(0.01, p.part.used / p.size)})` }} />}
                  <span><b>{'part' in p ? titleOf(p.part) : <><Icon name="plus" size={12} /> {say('diskView.free')}</>}</b><small>{bytes(p.size)}</small></span>
                </button>
              ))}
              {!pieces.length && <span className="dk-empty">{say('diskView.noTablePartsErase')}</span>}
            </div>
          </section>
          {d.system && <p className="sh-note"><Icon name="shield" size={16} /><span>{say('diskView.deviceWouldNotStart')}</span></p>}
          {!facts!.canDivide && !d.system && <p className="sh-note"><Icon name="warning" size={16} /><span>{say('diskView.deviceLacksSfdiskOr')}</span></p>}
          {shown && 'part' in shown && <PartPanel key={shown.key} p={shown.part} d={d} f={facts!} may={may} />}
          {shown && 'gap' in shown && <GapPanel key={`${shown.key} ${shown.gap.length}`} gap={shown.gap} d={d} f={facts!} may={may} onMade={() => setChosen(null)} />}
          <HealthCard d={d} />
          {d.system && main && <WhatFills volume={main} />}
          {!d.system && (
            <section className="sh-off dk-all">
              <p><b>{say('diskView.wholeDisk')}</b><small>{erasing ? say('diskView.becomesOneNewPart') : say('diskView.ejectBeforeUnplugSo')}</small></p>
              <button className="pill" disabled={!!busy} onClick={() => void ejectDisk(d)}><Icon name="up" size={13} /> {say('diskView.eject')}</button>
              {may && !erasing && <button className="pill danger" disabled={!!busy || !facts!.kinds.length} onClick={() => setErasing(true)}>{say('diskView.erase')}</button>}
              {erasing && <NewForm f={facts!} button={say('diskView.erase')} close={() => setErasing(false)} onDone={(to) => void eraseDisk(d, to).then((done) => { if (done) { setErasing(false); setChosen(null) } })} />}
            </section>
          )}
        </>
      )}
    </Page>
  )
}

const Fact = ({ name, children }: { name: string; children: ReactNode }) => <div><dt>{name}</dt><dd>{children}</dd></div>

function PartPanel({ p, d, f, may }: { p: DiskPart; d: DiskDetails; f: DiskFacts; may: boolean }) {
  const busy = useDisks((s) => s.busy) !== null
  const [form, setForm] = useState<'format' | 'rename' | null>(null)
  const swap = p.type === 'swap' || p.mount === '[SWAP]'
  const grows = d.readOnly || p === d.whole ? 0 : growsInto(p, f)
  const mine = !d.system && !swap
  const color = p === d.whole ? 1 : (d.parts.indexOf(p) % 4) + 1
  return (
    <section className={`dk-panel part-${color}`}>
      <header>
        <span className="dk-dot" />
        <div><h3>{titleOf(p)}</h3><small>{p.mount && !swap ? say('diskView.openAt', { mount: p.mount }) : swap ? say('diskView.systemUsesWhenMemory') : p.type ? say('diskView.closedFilesDontShow') : say('diskView.notFormatted')}</small></div>
        {p.mount?.startsWith('/') && <button className="pill" onClick={() => openApp('files', true, p.mount!)}><Icon name="folder" size={14} /> {say('diskView.showFiles')}</button>}
        {mine && p.type && (p.mount ? <button className="pill" disabled={busy} onClick={() => void unmountPart(p)}>{say('diskView.close')}</button> : <button className="pill go" disabled={busy} onClick={() => void mountPart(p)}>{say('diskView.open')}</button>)}
      </header>
      <dl>
        <Fact name={say('diskView.size')}>{bytes(p.size)}</Fact>
        {p.used !== null && <Fact name={say('diskView.inUse')}>{bytes(p.used)}, {percent((p.used / p.size) * 100)}</Fact>}
        <Fact name={say('diskView.kind')}>{p.type === 'vfat' ? 'FAT32' : p.type === 'exfat' ? 'exFAT' : (p.type ?? say('diskView.noKind'))}</Fact>
        <Fact name={say('diskView.nameDevice')}>{p.name}</Fact>
      </dl>
      {mine && p.type && <div className="with-switch"><span>{say('diskView.openEachStart')}<small>{say('diskView.deviceStartsWithoutIf')}</small></span><Switch on={p.always} label={say('diskView.openEachStart')} disabled={busy} onChange={(to) => void setAlways(p, to)} /></div>}
      {(may || grows > 0) && !form && (
        <div className="dk-do">
          {grows > 0 && <button className="pill go" disabled={busy} onClick={() => void growPart(p, d, grows)}><Icon name="plus" size={13} /> {say('diskView.addFromBehind', { grows: bytes(grows) })}</button>}
          {may && !swap && <>
            {p.type && <button className="pill" disabled={busy} onClick={() => setForm('rename')}>{say('diskView.rename')}</button>}
            <span />
            <button className="pill danger" disabled={busy || !f.kinds.length} onClick={() => setForm('format')}>{say('diskView.format')}</button>
            {p !== d.whole && <button className="pill danger" disabled={busy} onClick={() => void deletePart(p)}>{say('diskView.delete')}</button>}
          </>}
        </div>
      )}
      {form === 'format' && <NewForm f={f} label={p.label ?? ''} button={say('diskView.format')} close={() => setForm(null)} onDone={(to) => void formatPart(p, to).then((done) => done && setForm(null))} />}
      {form === 'rename' && <NameForm start={p.label ?? ''} close={() => setForm(null)} onDone={(label) => void renamePart(p, label).then((done) => done && setForm(null))} />}
    </section>
  )
}

export const LabelField = ({ value, set, hint }: { value: string; set: (value: string) => void; hint?: string }) => (
  <label className="dk-name"><span>{say('diskView.name')}</span><input className="field" value={value} placeholder={hint} autoFocus={!hint} maxLength={24} spellCheck={false} autoComplete="off" autoCorrect="off" onChange={(e) => set(e.target.value)} />{value && cleanLabel(value) !== value && <small>{say('diskView.diskCalls', { value: cleanLabel(value) || '…' })}</small>}</label>
)

function NameForm({ start, close, onDone }: { start: string; close: () => void; onDone: (label: string) => void }) {
  const [name, setName] = useState(start)
  const busy = useDisks((s) => s.busy) !== null
  const label = cleanLabel(name)
  return (
    <form className="dk-form" onSubmit={(e) => { e.preventDefault(); if (label) onDone(label) }} onKeyDown={(e) => e.key === 'Escape' && close()}>
      <LabelField value={name} set={setName} />
      <div className="dk-do"><span /><button type="button" className="pill" onClick={close}>{say('diskView.cancel')}</button><button className="pill go" disabled={!label || label === start || busy}>{say('diskView.rename2')}</button></div>
    </form>
  )
}

/** Asks for the kind and the name of a new file system. */
function NewForm({ f, label: start = '', button, close, onDone, children }: { f: DiskFacts; label?: string; button: string; close?: () => void; onDone: (to: NewPart) => void; children?: ReactNode }) {
  const [name, setName] = useState(start)
  const [kind, setKind] = useState<FileSystem>(f.kinds[0] ?? 'ext4')
  const busy = useDisks((s) => s.busy) !== null
  const label = cleanLabel(name)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (label) onDone({ kind, label })
  }
  return (
    <form className="dk-form" onSubmit={submit} onKeyDown={(e) => e.key === 'Escape' && close?.()}>
      {children}
      <div className="dk-kinds" role="radiogroup" aria-label={say('diskView.whatItIsFor')}>
        {f.kinds.map((k) => <button key={k} type="button" role="radio" aria-checked={k === kind} onClick={() => setKind(k)}><b>{KINDS[k].name}</b><small>{KINDS[k].text}</small></button>)}
      </div>
      <LabelField value={name} set={setName} />
      <div className="dk-do"><span />{close && <button type="button" className="pill" onClick={close}>{say('diskView.cancel')}</button>}<button className="pill go" disabled={!label || busy}>{button}</button></div>
    </form>
  )
}

/** Free space: how much of it the new part gets. */
function GapPanel({ gap, d, f, may, onMade }: { gap: Gap; d: DiskDetails; f: DiskFacts; may: boolean; onMade: () => void }) {
  const [share, setShare] = useState(100)
  if (!may || d.full) return <section className="dk-panel"><header><span className="dk-dot" /><div><h3>{say('diskView.free2', { size: bytes(gap.size) })}</h3><small>{d.full ?? (d.system ? say('diskView.choosePartBeforeMake') : say('diskView.nothingUsesSpace'))}</small></div></header></section>
  const length = share === 100 ? gap.length : Math.max(32, Math.round((gap.length * share) / 100 / 2048)) * 2048
  return (
    <section className="dk-panel">
      <header><span className="dk-dot" /><div><h3>{say('diskView.makeNewPart')}</h3><small>{say('diskView.areFreeHere', { size: bytes(gap.size) })}</small></div></header>
      <NewForm f={f} button={say('diskView.makeIt')} onDone={(to) => void addPart(d, { start: gap.start, length }, to).then((done) => done && onMade())}>
        <label className="dk-size">
          <span>{rich('diskView.size2', { length: bytes(length * SECTOR) })}{share < 100 && <small>{say('diskView.stayFree', { size: bytes(gap.size - length * SECTOR) })}</small>}</span>
          <input type="range" min={1} max={100} value={share} style={{ ['--share' as string]: `${share}%` }} aria-valuetext={bytes(length * SECTOR)} onChange={(e) => setShare(Number(e.target.value))} />
        </label>
      </NewForm>
    </section>
  )
}
