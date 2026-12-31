/** Edits a text file of the device. */
import { useEffect, useRef, useState } from 'react'
import { say } from '../../src/language'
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
      const locked = !got.writable ? say('editor.mayReadFileBut', { as: as ?? user }) : ends === 'mixed' ? say('editor.fileMixesDifferentLine') : null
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
    title: say('editor.saveAsRoot', { path: fileName(path) }), text: say('editor.wrongChangeSystemFile'),
    answers: [{ label: say('editor.cancel'), run: () => done(false) }, { label: say('editor.saveAsRoot2'), run: () => done(true) }],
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
      tell({ text: backup ? say('editor.savedOldVersion', { backup }) : say('services.saved') })
      filesChanged()
      return true
    } catch (e) {
      const error = toSshError(e)
      if (error.kind === 'changed') ask({
        title: say('editor.changedDevice', { path: fileName(path) }), text: say('editor.someoneOrSomeProgram'),
        answers: [{ label: say('editor.goBack') }, { label: say('editor.loadTheirs'), run: () => void load() }, { label: say('editor.keepMine'), run: () => void save(true) }],
      })
      else { buzz(40); setProblem(say('editor.notSaved', { message: error.message })) }
      return false
    } finally {
      setSaving(false)
    }
  }
  useBack(unsaved, () => ask({
    title: say('editor.save3', { path: fileName(path) }), text: say('editor.changedWhatDoNot'),
    answers: [{ label: say('store.dontSave'), run: leavePage }, { label: say('editor.goBack') }, { label: say('editor.save2'), run: () => void save().then((done) => done && leavePage()) }],
  }))

  return (
    <>
      <Bar title={fileName(path)} note={[as && say('editor.asUser', { user: as }), file && lines(text), unsaved && say('editor.unsaved')].filter(Boolean).join(', ')}>
        <button className="text-button" aria-pressed={wrap} onClick={() => setWrap(!wrap)}>{wrap ? say('editor.longLines') : say('editor.wrap')}</button>
        {file && !file.locked && <button className="strong save" disabled={!unsaved || saving} onClick={() => void save()}>{saving && <i className="spinner" />}{say('editor.save2')}</button>}
      </Bar>
      {file?.locked && <div className="strip edit-note"><span>{file.locked}</span>{file.helper && <button className="soft" onClick={() => setAs(file.helper)}>{say('editor.editAs', { helper: file.helper })}</button>}</div>}
      {problem && <div className="problem edit-note" role="alert">{problem}{!file && (helper ? <button className="soft" onClick={() => setAs(helper)}>{say('editor.openAs', { helper })}</button> : <button className="soft" onClick={() => void load()}>{say('editor.tryAgain')}</button>)}</div>}
      {file ? <textarea className="edit-box" value={text} readOnly={!!file.locked} wrap={wrap ? 'soft' : 'off'} aria-label={say('editor.textOf', { path: fileName(path) })} spellCheck={false} autoComplete="off" autoCorrect="off" autoCapitalize="off" onChange={(e) => setText(e.target.value)} />
        : <Scroll>{!problem && <Spinner text={say('editor.reading', { path: fileName(path) })} />}</Scroll>}
    </>
  )
}

const lines = (text: string) => { const n = text.split('\n').length; return say('editor.lines', { n }) }

const WHO: { id: Who; name: (e: Entry) => string }[] = [{ id: 'owner', name: (e) => say('editor.theOwner', { owner: e.owner }) }, { id: 'group', name: (e) => say('permissions.group', { group: e.group }) }, { id: 'others', name: () => say('permissions.everyoneElse') }]

/** Who may do what with a file or folder. */
export function RightsSheet({ entry, path, as, onClose }: { entry: Entry; path: string; as: string | null; onClose: () => void }) {
  const signedIn = useApp((s) => s.info!.user)
  const [mode, setMode] = useState(entry.mode)
  const user = as ?? signedIn
  const mine = entry.owner === user || user === 'root'
  // An owner without a name shows as a number, and sudo can't act as that.
  const helper = mine ? as : /^\d+$|^UNKNOWN$/.test(entry.owner) ? 'root' : entry.owner
  const folder = entry.kind === 'folder'
  const name = (r: Right) => (r === 'read' ? say('editor.read') : r === 'write' ? say('monitor.write') : folder ? say('permissions.enter') : say('permissions.run'))
  return (
    <FormSheet title={say('editor.rightsOf', { name: entry.name })} text={mine ? <code>{modeText(mode)} ({mode})</code> : say('editor.theyBelongSoApp', { owner: entry.owner, helper })} button={mine ? say('editor.save2') : say('actions.saveAs', { helper })} off={mode === entry.mode} onClose={onClose}
      run={() => changeMode(path, mode, helper).then(() => null, (e) => toSshError(e).message)}>
      {WHO.map((w) => (
        <div key={w.id}><p className="label">{w.name(entry)}</p>
          <div className="days three" role="group" aria-label={w.name(entry)}>{(['read', 'write', 'run'] as const).map((r) => <button key={r} type="button" aria-pressed={hasRight(mode, w.id, r)} onClick={() => { buzz(6); setMode(flipRight(mode, w.id, r)) }}>{name(r)}</button>)}</div>
        </div>
      ))}
      {hasRight(mode, 'others', 'write') && <p className="problem">{say('permissions.everyoneDeviceCanChange')}</p>}
      {!hasRight(mode, 'owner', folder ? 'run' : 'read') && <p className="problem">{say('editor.ownerCantOpenAny')}</p>}
    </FormSheet>
  )
}
