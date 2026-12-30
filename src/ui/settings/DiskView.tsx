import { useEffect, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { addPart, deletePart, ejectDisk, eraseDisk, formatPart, growPart, loadDisks, mountPart, openDisk, renamePart, setAlways, unmountPart, useDisks, type NewPart } from '../../disks'
import { bytes, percent } from '../../format'
import { cleanLabel, growsInto, SECTOR, type DiskDetails, type DiskFacts, type DiskPart, type FileSystem, type Gap } from '../../probe/disks'
import { openApp } from '../../store'
import { Icon } from '../icons'
import { Page, Switch } from './parts'
import { DiskSign, placeName } from './PhysicalDisk'

const KINDS: Record<FileSystem, { name: string; text: string }> = {
  ext4: { name: 'For this device', text: 'ext4. The safest for Linux. A Mac can’t read it' },
  exfat: { name: 'For Mac, Windows and Linux', text: 'exFAT. Takes files of any size' },
  vfat: { name: 'For everything, also cameras', text: 'FAT32. Files up to 4 GB' },
}
const PLACES: Record<string, string> = { '/': 'The system', '/boot': 'Start files', '/boot/firmware': 'Start files' }
const titleOf = (p: DiskPart) => (p.mount && PLACES[p.mount]) || p.label || (p.mount ? placeName(p.mount) : p.type === 'swap' ? 'Extra memory' : `Part ${p.name}`)

/** One disk from close up: a bar with its parts, and what can be done with each. */
export function DiskView({ name }: { name: string }) {
  const { facts, problem, busy } = useDisks()
  const [chosen, setChosen] = useState<string | null>(null)
  const [erasing, setErasing] = useState(false)
  useEffect(() => void loadDisks(), [name])
  const d = facts?.disks.find((x) => x.name === name)
  const parts = d ? (d.whole ? [d.whole] : d.parts) : []
  const pieces: ({ key: string; size: number; part: DiskPart } | { key: string; size: number; gap: Gap })[] = d ? [
    ...parts.map((part) => ({ key: part.name, size: part.size, part })), ...d.gaps.map((gap) => ({ key: `+${gap.start}`, size: gap.size, gap })),
  ].sort((a, b) => ('part' in a ? a.part.start : a.gap.start) - ('part' in b ? b.part.start : b.gap.start)) : []
  const shown = pieces.find((p) => p.key === chosen) ?? pieces.toSorted((a, b) => b.size - a.size)[0]
  const may = !!d && !d.system && !d.readOnly && facts!.canDivide
  return (
    <Page icon="storage" tint="amber" title={d?.label ?? 'Disk'} about={d ? [d.model, bytes(d.size), `/dev/${d.name}`].filter(Boolean).join(', ') : facts ? 'It is no longer there' : 'Reading…'}
      actions={<button className="pill" onClick={() => openDisk(null)}><Icon name="back" size={13} /> Storage</button>}>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {!facts && !problem && <div className="reading"><span className="spinner" /> Looking at the disk…</div>}
      {facts && !d && <p className="sh-none"><Icon name="storage" size={26} /><span>The device no longer shows this disk. If you did not eject it, plug it in again.</span></p>}
      {d && (
        <>
          <section className={busy ? 'dk-hero busy' : 'dk-hero'}>
            <header>
              <svg viewBox="96 76 48 48" aria-hidden="true"><DiskSign kind={d.kind} /></svg>
              <div><small>{d.system ? 'The device runs from it' : d.whole ? 'Not divided' : `${parts.length} ${parts.length === 1 ? 'part' : 'parts'}`}</small><h3>{busy ? busy.text : d.gaps.length ? `${bytes(d.gaps.reduce((n, g) => n + g.size, 0))} not used by any part` : 'Fully used'}</h3></div>
              {d.system && <span className="dk-lock"><Icon name="lock" size={14} /> Protected</span>}
              {busy && <span className="spinner" />}
            </header>
            <div className="dk-bar" role="listbox" aria-label="Parts of the disk">
              {pieces.map((p, i) => (
                <button key={p.key} type="button" role="option" aria-selected={p === shown} className={'part' in p ? `part-${(parts.indexOf(p.part) % 4) + 1}` : 'dk-gap'} style={{ flexGrow: Math.max(p.size / d.size, 0.1), animationDelay: `${i * 70}ms` } as CSSProperties} onClick={() => setChosen(p.key)}>
                  {'part' in p && p.part.used !== null && <i style={{ transform: `scaleX(${Math.max(0.01, p.part.used / p.size)})` }} />}
                  <span><b>{'part' in p ? titleOf(p.part) : <><Icon name="plus" size={12} /> Free</>}</b><small>{bytes(p.size)}</small></span>
                </button>
              ))}
              {!pieces.length && <span className="dk-empty">No table of parts. Erase it to use it.</span>}
            </div>
          </section>
          {d.system && <p className="sh-note"><Icon name="shield" size={16} /><span>The device would not start again without this disk. So here it can only grow, and nothing on it can go.</span></p>}
          {!facts!.canDivide && !d.system && <p className="sh-note"><Icon name="warning" size={16} /><span>This device lacks sfdisk or wipefs, so the app can open and close disks, but not divide them.</span></p>}
          {shown && 'part' in shown && <PartPanel key={shown.key} p={shown.part} d={d} f={facts!} may={may} />}
          {shown && 'gap' in shown && <GapPanel key={`${shown.key} ${shown.gap.length}`} gap={shown.gap} d={d} f={facts!} may={may} onMade={() => setChosen(null)} />}
          {!d.system && (
            <section className="sh-off dk-all">
              <p><b>The whole disk</b><small>{erasing ? 'It becomes one new part' : 'Eject it before you unplug it, so that nothing gets lost'}</small></p>
              <button className="pill" disabled={!!busy} onClick={() => void ejectDisk(d)}><Icon name="up" size={13} /> Eject</button>
              {may && !erasing && <button className="pill danger" disabled={!!busy || !facts!.kinds.length} onClick={() => setErasing(true)}>Erase…</button>}
              {erasing && <NewForm f={facts!} button="Erase…" close={() => setErasing(false)} onDone={(to) => void eraseDisk(d, to).then((done) => { if (done) { setErasing(false); setChosen(null) } })} />}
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
        <div><h3>{titleOf(p)}</h3><small>{p.mount && !swap ? `Open at ${p.mount}` : swap ? 'The system uses it when memory runs short' : p.type ? 'Closed. Its files don’t show until you open it' : 'Not formatted'}</small></div>
        {p.mount?.startsWith('/') && <button className="pill" onClick={() => openApp('files', true, p.mount!)}><Icon name="folder" size={14} /> Show files</button>}
        {mine && p.type && (p.mount ? <button className="pill" disabled={busy} onClick={() => void unmountPart(p)}>Close</button> : <button className="pill go" disabled={busy} onClick={() => void mountPart(p)}>Open</button>)}
      </header>
      <dl>
        <Fact name="Size">{bytes(p.size)}</Fact>
        {p.used !== null && <Fact name="In use">{bytes(p.used)}, {percent((p.used / p.size) * 100)}</Fact>}
        <Fact name="Kind">{p.type === 'vfat' ? 'FAT32' : p.type === 'exfat' ? 'exFAT' : (p.type ?? 'none')}</Fact>
        <Fact name="Name on the device">{p.name}</Fact>
      </dl>
      {mine && p.type && <div className="with-switch"><span>Open at each start<small>The device starts without it if the disk is not there</small></span><Switch on={p.always} label="Open at each start" disabled={busy} onChange={(to) => void setAlways(p, to)} /></div>}
      {(may || grows > 0) && !form && (
        <div className="dk-do">
          {grows > 0 && <button className="pill go" disabled={busy} onClick={() => void growPart(p, d, grows)}><Icon name="plus" size={13} /> Add {bytes(grows)} from behind it…</button>}
          {may && !swap && <>
            {p.type && <button className="pill" disabled={busy} onClick={() => setForm('rename')}>Rename…</button>}
            <span />
            <button className="pill danger" disabled={busy || !f.kinds.length} onClick={() => setForm('format')}>Format…</button>
            {p !== d.whole && <button className="pill danger" disabled={busy} onClick={() => void deletePart(p)}>Delete…</button>}
          </>}
        </div>
      )}
      {form === 'format' && <NewForm f={f} label={p.label ?? ''} button="Format…" close={() => setForm(null)} onDone={(to) => void formatPart(p, to).then((done) => done && setForm(null))} />}
      {form === 'rename' && <NameForm start={p.label ?? ''} close={() => setForm(null)} onDone={(label) => void renamePart(p, label).then((done) => done && setForm(null))} />}
    </section>
  )
}

const LabelField = ({ value, set }: { value: string; set: (value: string) => void }) => (
  <label className="dk-name"><span>Name</span><input className="field" value={value} autoFocus maxLength={24} spellCheck={false} autoComplete="off" autoCorrect="off" onChange={(e) => set(e.target.value)} />{value && cleanLabel(value) !== value && <small>The disk calls it {cleanLabel(value) || '…'}</small>}</label>
)

function NameForm({ start, close, onDone }: { start: string; close: () => void; onDone: (label: string) => void }) {
  const [name, setName] = useState(start)
  const busy = useDisks((s) => s.busy) !== null
  const label = cleanLabel(name)
  return (
    <form className="dk-form" onSubmit={(e) => { e.preventDefault(); if (label) onDone(label) }} onKeyDown={(e) => e.key === 'Escape' && close()}>
      <LabelField value={name} set={setName} />
      <div className="dk-do"><span /><button type="button" className="pill" onClick={close}>Cancel</button><button className="pill go" disabled={!label || label === start || busy}>Rename</button></div>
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
      <div className="dk-kinds" role="radiogroup" aria-label="What it is for">
        {f.kinds.map((k) => <button key={k} type="button" role="radio" aria-checked={k === kind} onClick={() => setKind(k)}><b>{KINDS[k].name}</b><small>{KINDS[k].text}</small></button>)}
      </div>
      <LabelField value={name} set={setName} />
      <div className="dk-do"><span />{close && <button type="button" className="pill" onClick={close}>Cancel</button>}<button className="pill go" disabled={!label || busy}>{button}</button></div>
    </form>
  )
}

/** Free space: how much of it the new part gets. */
function GapPanel({ gap, d, f, may, onMade }: { gap: Gap; d: DiskDetails; f: DiskFacts; may: boolean; onMade: () => void }) {
  const [share, setShare] = useState(100)
  if (!may || d.full) return <section className="dk-panel"><header><span className="dk-dot" /><div><h3>{bytes(gap.size)} free</h3><small>{d.full ?? (d.system ? 'Choose the part before it to make that one larger.' : 'Nothing uses this space.')}</small></div></header></section>
  const length = share === 100 ? gap.length : Math.max(32, Math.round((gap.length * share) / 100 / 2048)) * 2048
  return (
    <section className="dk-panel">
      <header><span className="dk-dot" /><div><h3>Make a new part</h3><small>{bytes(gap.size)} are free here</small></div></header>
      <NewForm f={f} button="Make it" onDone={(to) => void addPart(d, { start: gap.start, length }, to).then((done) => done && onMade())}>
        <label className="dk-size">
          <span>Size <b>{bytes(length * SECTOR)}</b>{share < 100 && <small>{bytes(gap.size - length * SECTOR)} stay free</small>}</span>
          <input type="range" min={1} max={100} value={share} style={{ ['--share' as string]: `${share}%` }} aria-valuetext={bytes(length * SECTOR)} onChange={(e) => setShare(Number(e.target.value))} />
        </label>
      </NewForm>
    </section>
  )
}
