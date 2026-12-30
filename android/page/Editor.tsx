/** Edits a text file of the device. */
import { useEffect, useRef, useState } from 'react'
import { changeMode } from '../../src/actions'
import { backend, toSshError, type Entry } from '../../src/backend'
import { flipRight, fromBox, hasRight, lineEndsOf, modeText, toBox, type LineEnds, type Right, type Who } from '../../src/files'
import { settledAt } from '../../src/folders'
import { ask, fileName, filesChanged, onDevice, tell, useApp } from '../../src/store'
import { leavePage, useBack, useNav } from './nav'
import { Bar, buzz, FormSheet, Scroll, Spinner } from './parts'

interface Loaded { text: string; version: string; ends: LineEnds; locked: string | null; helper: string | null }
let next = -1

/** The shared files ask before unsaved text is lost, for example when you disconnect. They know it from the windows. */
function useUnsaved(path: string, as: string | null, unsaved: boolean) {
  const [id] = useState(() => next--)
  // It has no cleanup, since that also runs when you only look at another page.
  useEffect(() => {
    useApp.setState((s) => {
      const others = s.windows.filter((w) => w.id !== id)
      return { windows: unsaved ? [...others, { id, app: 'editor', path, as, unsaved: true, x: 0, y: 0, width: 0, height: 0, minimized: false, zoomed: false, half: null }] : others }
    })
  }, [id, path, as, unsaved])
}
// Once its page is gone, nothing is left to lose.
useNav.subscribe(({ stacks }) => {
  const { windows } = useApp.getState()
  const kept = windows.filter((w) => w.id >= 0 || Object.values(stacks).some((pages) => pages?.some((p) => p.is === 'editor' && p.path === w.path)))
  if (kept.length < windows.length) useApp.setState({ windows: kept })
})

export function EditorPage({ path, as: first }: { path: string; as: string | null }) {
  const user = useApp((s) => s.info!.user)
  const [as, setAs] = useState(first)
  const [helper, setHelper] = useState<string | null>(null)
  const [file, setFile] = useState<Loaded | null>(null)
  const [text, setText] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [wrap, setWrap] = useState(false)
  const read = useRef<string | null | undefined>(undefined)
  const unsaved = file !== null && text !== file.text
  useUnsaved(path, as, unsaved)

  async function load() {
    setProblem(null)
    setHelper(null)
    try {
      await settledAt(path)
      const got = await onDevice(as, (on) => backend.readText(on, path))
      const ends = lineEndsOf(got.text)
      const locked = !got.writable ? `${as ?? user} may read this file but not change it.` : ends === 'mixed' ? 'This file mixes different line ends. Saving from here would change them all, so it is read only.' : null
      const shown = toBox(got.text)
      setFile({ text: shown, version: got.version, ends, locked, helper: got.helper })
      setText(shown)
    } catch (e) {
      const error = toSshError(e)
      if (as !== null && (error.kind === 'stopped' || error.kind === 'noAdmin')) {
        // No way to act as somebody else, so go on as before.
        if (error.kind === 'noAdmin') tell({ bad: true, text: `${error.message}.` })
        return setAs(null)
      }
      setProblem(error.message)
      if (error.kind === 'denied') setHelper(error.helper ?? 'root')
    }
  }
  // Once per user. Coming back to this page must keep what you typed.
  useEffect(() => {
    if (read.current === as) return
    read.current = as
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `load` is new each time
  }, [as])

  const sure = () => new Promise<boolean>((done) => ask({
    title: `Save ${fileName(path)} as root?`, text: 'A wrong change in a system file can stop the device from working. The app keeps the old version on the device.',
    answers: [{ label: 'Cancel', run: () => done(false) }, { label: 'Save as root', run: () => done(true) }],
  }))
  async function save(force = false): Promise<boolean> {
    if (!file || file.locked || saving) return false
    if (!unsaved && !force) return true
    if (as === 'root' && !force && !(await sure())) return false
    const sent = text // typing may go on while this is on its way
    setSaving(true)
    setProblem(null)
    try {
      await settledAt(path)
      const { version, backup } = await onDevice(as, (on) => backend.writeText(on, path, fromBox(sent, file.ends), file.version, force))
      setFile({ ...file, text: sent, version })
      buzz()
      tell({ text: backup ? `Saved. The old version is in ${backup}` : 'Saved.' })
      filesChanged()
      return true
    } catch (e) {
      const error = toSshError(e)
      if (error.kind === 'changed') ask({
        title: `${fileName(path)} changed on the device`, text: 'Someone or some program changed it after you opened it. Your text has not been saved. Keep mine replaces their version, Load theirs drops yours.',
        answers: [{ label: 'Go back' }, { label: 'Load theirs', run: () => void load() }, { label: 'Keep mine', run: () => void save(true) }],
      })
      else { buzz(40); setProblem(`Not saved. ${error.message}`) }
      return false
    } finally {
      setSaving(false)
    }
  }
  useBack(unsaved, () => ask({
    title: `Save ${fileName(path)}?`, text: 'You changed it. What you do not save is gone.',
    answers: [{ label: "Don't save", run: leavePage }, { label: 'Go back' }, { label: 'Save', run: () => void save().then((done) => done && leavePage()) }],
  }))

  return (
    <>
      <Bar title={fileName(path)} note={[as && `as ${as}`, file && lines(text), unsaved && 'not saved'].filter(Boolean).join(', ')}>
        <button className="text-button" aria-pressed={wrap} onClick={() => setWrap(!wrap)}>{wrap ? 'Long lines' : 'Wrap'}</button>
        {file && !file.locked && <button className="strong save" disabled={!unsaved || saving} onClick={() => void save()}>{saving && <i className="spinner" />}Save</button>}
      </Bar>
      {file?.locked && <div className="strip edit-note"><span>{file.locked}</span>{file.helper && <button className="soft" onClick={() => setAs(file.helper)}>Edit as {file.helper}</button>}</div>}
      {problem && <div className="problem edit-note" role="alert">{problem}{!file && (helper ? <button className="soft" onClick={() => setAs(helper)}>Open as {helper}</button> : <button className="soft" onClick={() => void load()}>Try again</button>)}</div>}
      {file ? <textarea className="edit-box" value={text} readOnly={!!file.locked} wrap={wrap ? 'soft' : 'off'} aria-label={`Text of ${fileName(path)}`} spellCheck={false} autoComplete="off" autoCorrect="off" autoCapitalize="off" onChange={(e) => setText(e.target.value)} />
        : <Scroll>{!problem && <Spinner text={`Reading ${fileName(path)}…`} />}</Scroll>}
    </>
  )
}

const lines = (text: string) => { const n = text.split('\n').length; return n === 1 ? '1 line' : `${n} lines` }

const WHO: { id: Who; name: (e: Entry) => string }[] = [{ id: 'owner', name: (e) => `${e.owner}, the owner` }, { id: 'group', name: (e) => `Group ${e.group}` }, { id: 'others', name: () => 'Everyone else' }]

/** Who may do what with a file or folder. */
export function RightsSheet({ entry, path, as, onClose }: { entry: Entry; path: string; as: string | null; onClose: () => void }) {
  const signedIn = useApp((s) => s.info!.user)
  const [mode, setMode] = useState(entry.mode)
  const user = as ?? signedIn
  const mine = entry.owner === user || user === 'root'
  // An owner without a name shows as a number, and sudo can't act as that.
  const helper = mine ? as : /^\d+$|^UNKNOWN$/.test(entry.owner) ? 'root' : entry.owner
  const folder = entry.kind === 'folder'
  const name = (r: Right) => (r === 'read' ? 'Read' : r === 'write' ? 'Write' : folder ? 'Enter' : 'Run')
  return (
    <FormSheet title={`Rights of ${entry.name}`} text={mine ? <code>{modeText(mode)} ({mode})</code> : `They belong to ${entry.owner}, so the app changes them as ${helper}.`} button={mine ? 'Save' : `Save as ${helper}`} off={mode === entry.mode} onClose={onClose}
      run={() => changeMode(path, mode, helper).then(() => null, (e) => toSshError(e).message)}>
      {WHO.map((w) => (
        <div key={w.id}><p className="label">{w.name(entry)}</p>
          <div className="days three" role="group" aria-label={w.name(entry)}>{(['read', 'write', 'run'] as const).map((r) => <button key={r} type="button" aria-pressed={hasRight(mode, w.id, r)} onClick={() => { buzz(6); setMode(flipRight(mode, w.id, r)) }}>{name(r)}</button>)}</div>
        </div>
      ))}
      {hasRight(mode, 'others', 'write') && <p className="problem">Everyone on the device can change this.</p>}
      {!hasRight(mode, 'owner', folder ? 'run' : 'read') && <p className="problem">The owner can't open it any more.</p>}
    </FormSheet>
  )
}
