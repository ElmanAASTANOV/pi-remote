/** One file or folder: what is in it, where it lies, and who may do what with it. */
import { useEffect, useState } from 'react'
import { say } from '../../src/language'
import { renameItem, saveToMac, sendItems, trashItems } from '../../src/actions'
import type { Entry } from '../../src/backend'
import { hasRight, joinPath, modeText, mountOf, opensAs, type Who } from '../../src/files'
import { readFolder, useFolder } from '../../src/folders'
import { bytes, deviceTime } from '../../src/format'
import { kindOf } from '../../src/kinds'
import { addPins, removePin, usePins, usualPins } from '../../src/pins'
import { canPeek, usePeek } from '../../src/preview'
import { openerOf } from '../../src/programs'
import { useApp } from '../../src/store'
import { EntryIcon, Icon } from '../../src/ui/icons'
import { RightsSheet } from './Editor'
import { noteOf, Thumb } from './FileItems'
import { carry, goInto, type As } from './carry'
import { remember } from './lately'
import { back, open } from './nav'
import { Bar, copy, Facts, Group, IconButton, NameSheet, Row, Scroll, showActions, Spinner, type Action } from './parts'

export const duplicate = (folder: string, names: string[], as: As) => void sendItems('copy', folder, names, folder, as)

/** The favourites of this device, as they change. */
export function usePinsHere() {
  const id = useApp((s) => s.device?.id ?? '')
  const home = useApp((s) => s.home)
  const own = usePins((s) => s.all[id])
  return { pins: own ?? usualPins(home), own: !!own, home }
}

/** All you can do with one item. `gone` runs when it has another name or place. */
export function useItemMenu(folder: string, as: As, { openIt, mark, gone, details = false }: { openIt?: (e: Entry) => void; mark?: (e: Entry) => void; gone?: () => void; /** Offers the page with its details. */ details?: boolean }) {
  const [renames, setRenames] = useState<Entry | null>(null)
  const { pins } = usePinsHere()
  const menu = (e: Entry) => {
    const path = joinPath(folder, e.name)
    const isFolder = opensAs(e) === 'folder'
    const item = (label: string, icon: Action['icon'], run: () => void): Action => ({ label, icon, run, disabled: !e.usable })
    showActions({
      title: e.name, note: noteOf(e), lead: <span className="sheet-icon"><Thumb folder={folder} entry={e} as={as} /></span>,
      items: [
        ...(openIt ? [item(say('fileDetails.open'), 'open', () => openIt(e))] : []),
        ...(openIt && !isFolder && openerOf(e.name) ? [item(say('programs.openAsText'), 'edit', () => open({ is: 'editor', path, as }))] : []),
        item(say('desktopItems.copy'), 'copy', () => carry('copy', folder, [e.name], as)),
        item(say('fileDetails.move'), 'cut', () => carry('move', folder, [e.name], as)),
        item(say('desktopItems.duplicate'), 'newFile', () => duplicate(folder, [e.name], as)),
        item(say('bluetooth.rename'), 'edit', () => setRenames(e)),
        item(say('backup.savePhone'), 'download', () => void saveToMac(folder, [e], as)),
        ...(isFolder ? [pins.includes(path) ? item(say('fileDetails.removeFromFavourites'), 'close', () => removePin(path)) : item(say('fileDetails.addFavourites'), 'plus', () => addPins([path]))] : []),
        item(say('fileDetails.copyPath'), 'link', () => copy(path, say('fileDetails.pathCopied'))),
        ...(details ? [item(say('fileDetails.details'), 'panel', () => open({ is: 'details', folder, entry: e, as }))] : []),
        ...(mark ? [item(say('fileDetails.markSeveral'), 'check', () => mark(e))] : []),
        null,
        { ...item(say('carry.moveTrash'), 'trash', () => { void trashItems(folder, [e.name], as); gone?.() }), bad: true },
      ],
    })
  }
  const sheet = renames && <NameSheet title={say(opensAs(renames) === 'folder' ? 'fileDetails.renameFolder' : 'fileDetails.renameFile')} start={renames.name} button={say('bluetooth.rename')} onClose={() => setRenames(null)} check={(n) => {
    const wrong = renameItem(folder, renames.name, n, as)
    if (!wrong && n !== renames.name) gone?.()
    return wrong
  }} />
  return { menu, sheet }
}

/** The entry as it is now. It may have changed since the page opened, for example in the editor. */
function useNow(folder: string, entry: Entry, as: As) {
  const version = useApp((s) => s.filesVersion)
  const known = useFolder(as, folder)?.entries
  useEffect(() => void readFolder(as, folder).catch(() => {}), [as, folder, version])
  return known?.find((x) => x.name === entry.name) ?? entry
}

const WHO: { id: Who; name: (e: Entry) => string }[] = [{ id: 'owner', name: (e) => e.owner }, { id: 'group', name: (e) => say('permissions.group', { group: e.group }) }, { id: 'others', name: () => say('fileDetails.allOthers') }]
const sayRights = (e: Entry, who: Who) => {
  const [look, change, run] = (['read', 'write', 'run'] as const).map((r) => hasRight(e.mode, who, r))
  if (look) return say(change ? 'fileDetails.lookChange' : 'fileDetails.look')
  const folder = opensAs(e) === 'folder'
  if (run) return say(change ? (folder ? 'fileDetails.changeEnter' : 'fileDetails.changeRun') : folder ? 'fileDetails.enter' : 'fileDetails.run')
  return say(change ? 'fileDetails.change' : 'fileDetails.nothing')
}

function Rights({ e, path, as }: { e: Entry; path: string; as: As }) {
  const [sheet, setSheet] = useState(false)
  if (e.kind === 'link') return null
  return (
    <Group title={say('fileDetails.whoMayDoWhat')} note={modeText(e.mode)}>
      <button className="card list rights" onClick={() => setSheet(true)}>
        {WHO.map((w) => <div key={w.id} className="row"><span className="row-text"><b>{w.name(e)}</b></span><span className={hasRight(e.mode, w.id, 'write') ? 'pill good' : 'pill'}>{sayRights(e, w.id)}</span></div>)}
      </button>
      {sheet && <RightsSheet entry={e} path={path} as={as} onClose={() => setSheet(false)} />}
    </Group>
  )
}

const useFacts = (e: Entry, folder: string): Parameters<typeof Facts>[0]['facts'] => {
  const info = useApp((s) => s.info!)
  const path = joinPath(folder, e.name)
  const disk = info.volumes.find((v) => v.mount === mountOf(path, info.volumes.map((v) => v.mount)))
  return [
    [say('fileDetails.where'), folder, true],
    [say('details.pointsTo'), e.kind === 'link' && (e.target ?? 'nothing')],
    [say('details.changed'), deviceTime(e.modified, info.clock, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })],
    [say('fileDetails.freeDisk'), disk && say('details.of', { free: bytes(disk.free), size: bytes(disk.size) })],
  ]
}

export function DetailsPage({ folder, entry, as }: { folder: string; entry: Entry; as: As }) {
  const e = useNow(folder, entry, as)
  const path = joinPath(folder, e.name)
  const isFolder = opensAs(e) === 'folder'
  const inside = useFolder(as, isFolder ? path : null)
  const { pins } = usePinsHere()
  const { menu, sheet } = useItemMenu(folder, as, { openIt: (x) => (isFolder ? goInto(path, as) : open({ is: 'file', folder, entry: x, as })), gone: back })
  useEffect(() => { if (isFolder && e.usable) void readFolder(as, path).catch(() => {}) }, [as, path, isFolder, e.usable])
  const files = inside?.entries.filter((x) => opensAs(x) === 'file') ?? []
  const facts = useFacts(e, folder)
  const isPin = pins.includes(path)
  return (
    <>
      <Bar title={say('fileDetails.details')}><IconButton icon="dots" label={say('files.more')} onClick={() => menu(e)} /></Bar>
      <Scroll>
        <header className="file-head"><Thumb folder={folder} entry={e} as={as} /><h2>{e.name}</h2>
          <p>{isFolder ? (inside ? [say('files.items', { n: inside.entries.length }), files.length > 0 && say('details.inFiles', { size: bytes(files.reduce((sum, x) => sum + x.size, 0)) })].filter(Boolean).join(', ') : kindOf(e).name) : `${kindOf(e).name}, ${bytes(e.size)}`}</p>
        </header>
        <Facts facts={facts} />
        <Rights e={e} path={path} as={as} />
        <div className="card list after-map">
          {isFolder && <Row lead={<Icon name={isPin ? 'close' : 'plus'} size={20} />} title={isPin ? say('fileDetails.removeFromFavourites') : say('fileDetails.addFavourites')} onClick={() => (isPin ? removePin(path) : addPins([path]))} />}
          <Row lead={<Icon name="newFile" size={20} />} title={say('desktopItems.duplicate')} onClick={() => duplicate(folder, [e.name], as)} />
        </div>
      </Scroll>
      {sheet}
    </>
  )
}

export function FilePage({ folder, entry, as }: { folder: string; entry: Entry; as: As }) {
  const e = useNow(folder, entry, as)
  const peek = usePeek(folder, e, as)
  const [broken, setBroken] = useState(false)
  const path = joinPath(folder, e.name)
  const { menu, sheet } = useItemMenu(folder, as, { gone: back })
  const facts = useFacts(e, folder)
  useEffect(() => remember(path, as), [path, as])
  const shows = peek.is === 'picture' && !broken
  return (
    <>
      <Bar title={e.name} note={`${kindOf(e).name}, ${bytes(e.size)}`}>
        {(peek.is === 'text' || e.size === 0) && <IconButton icon="edit" label={say('fileDetails.edit')} onClick={() => open({ is: 'editor', path, as })} />}
        <IconButton icon="download" label={say('backup.savePhone')} onClick={() => void saveToMac(folder, [e], as)} />
        <IconButton icon="dots" label={say('files.more')} onClick={() => menu(e)} />
      </Bar>
      <Scroll className="file-page">
        {shows && <img className="shown-picture" src={peek.url} alt={e.name} decoding="async" onError={() => setBroken(true)} />}
        {peek.is === 'text' && <pre className="shown-text">{peek.text}{peek.more && '\n…'}</pre>}
        {peek.is === 'loading' && <div className="shown-wait"><Spinner text={say('fileDetails.fetchingIt')} /></div>}
        {peek.is === 'failed' && <p className="problem">{peek.why}</p>}
        {(peek.is === 'none' || broken || !canPeek(e)) && <div className="shown-icon"><EntryIcon entry={e} /><p>{say('fileDetails.appCantShowKind')}</p></div>}
        <Facts facts={facts} />
        <Rights e={e} path={path} as={as} />
        {!shows && !peek.is.match(/text|loading/) && e.size < 1_000_000 && <button className="text-button" onClick={() => open({ is: 'editor', path, as })}>{say('programs.openAsText')}</button>}
      </Scroll>
      {sheet}
    </>
  )
}
