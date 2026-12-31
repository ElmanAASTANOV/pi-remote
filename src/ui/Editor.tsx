import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { say } from '../language'
import { backend, toSshError } from '../backend'
import { settledAt } from '../folders'
import { fromBox, lineEndsOf, toBox, type LineEnds } from '../files'
import { ask, changeWindow, fileName, filesChanged, onDevice, savers, tell, useApp, type Win } from '../store'
import { shortcut } from '../system'

interface Loaded {
  /** The text as last read or saved, the way the text box holds it. */
  text: string
  version: string
  ends: LineEnds
  locked: string | null
  /** Who may change it, if the user this window acts as may not. */
  helper: string | null
}

export function Editor({ win, active }: { win: Win; active: boolean }) {
  const user = useApp((s) => s.info!.user)
  const { as } = win
  const [helper, setHelper] = useState<string | null>(null)
  const [file, setFile] = useState<Loaded | null>(null)
  const [text, setText] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const path = win.path!
  const unsaved = file !== null && text !== file.text

  async function load() {
    setProblem(null)
    setHelper(null)
    try {
      await settledAt(path)
      const read = await onDevice(as, (on) => backend.readText(on, path))
      const ends = lineEndsOf(read.text)
      const locked = !read.writable
        ? say('editor.mayReadFileBut', { as: as ?? user })
        : ends === 'mixed'
          ? say('editor.fileMixesDifferentLine')
          : null
      const shown = toBox(read.text)
      setFile({ text: shown, version: read.version, ends, locked, helper: read.helper })
      setText(shown)
    } catch (e) {
      const error = toSshError(e)
      if (as !== null && (error.kind === 'stopped' || error.kind === 'noAdmin')) {
        // No way to act as somebody else, so go on as before.
        if (error.kind === 'noAdmin') tell({ bad: true, text: `${error.message}.` })
        return changeWindow(win.id, { as: null })
      }
      setProblem(error.message)
      if (error.kind === 'denied') setHelper(error.helper ?? 'root')
    }
  }
  // Once per window and user. After a rename the text on screen is still the right one.
  useEffect(() => void load(), [as])
  const actAs = (who: string) => changeWindow(win.id, { as: who })

  useEffect(() => {
    if (unsaved !== win.unsaved) changeWindow(win.id, { unsaved })
  }, [unsaved, win.unsaved, win.id])
  useEffect(() => {
    if (active && file) box.current?.focus()
  }, [active, file === null])

  async function save(force = false): Promise<boolean> {
    if (!file || file.locked || saving) return false
    if (!unsaved && !force) return true
    if (as === 'root' && !force && !(await confirmRoot())) return false
    const sent = text // typing may go on while this is on its way
    setSaving(true)
    setProblem(null)
    try {
      await settledAt(path)
      const { version, backup } = await onDevice(as, (on) => backend.writeText(on, path, fromBox(sent, file.ends), file.version, force))
      setFile({ ...file, text: sent, version })
      if (backup) tell({ text: say('editor.savedOldVersion', { backup }) })
      filesChanged()
      return true
    } catch (e) {
      const error = toSshError(e)
      if (error.kind === 'changed') {
        ask({
          title: say('editor.changedDevice', { path: fileName(path) }),
          text: say('editor.someoneOrSomeProgram'),
          answers: [
            { label: say('editor.keepMine'), run: () => void save(true) },
            { label: say('editor.loadTheirs'), run: () => void load() },
            { label: say('editor.goBack') },
          ],
        })
      } else {
        setProblem(say('editor.notSaved', { message: error.message }))
      }
      return false
    } finally {
      setSaving(false)
    }
  }
  const confirmRoot = () => new Promise<boolean>((done) =>
    ask({
      title: say('editor.saveAsRoot', { path: fileName(path) }),
      text: say('editor.wrongChangeSystemFile'),
      answers: [{ label: say('editor.cancel'), is: 'safe', run: () => done(false) }, { label: say('editor.saveAsRoot2'), run: () => done(true) }],
    }))
  useEffect(() => {
    savers.set(win.id, save)
    return () => void savers.delete(win.id)
  })

  function onKey(e: KeyboardEvent) {
    if (e.key === 's' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      void save()
    }
    if (e.key === 'Tab' && !e.shiftKey && !file?.locked) {
      e.preventDefault()
      document.execCommand('insertText', false, '\t') // the only way that keeps undo working
    }
  }

  const lines = text.split('\n').length
  return (
    <div className="editor" onKeyDown={onKey}>
      {file?.locked && <p className="note strip">{file.locked}{file.helper && <button onClick={() => actAs(file.helper!)}>{say('editor.editAs', { helper: file.helper })}</button>}</p>}
      {problem && (
        <p className="problem strip" role="alert">{problem}{!file && (helper ? <button onClick={() => actAs(helper)}>{say('editor.openAs', { helper })}</button> : <button onClick={() => void load()}>{say('editor.tryAgain')}</button>)}</p>
      )}
      {file ? (
        <textarea ref={box} value={text} onChange={(e) => setText(e.target.value)} readOnly={!!file.locked} aria-label={say('editor.textOf', { path: fileName(path) })}
          spellCheck={false} autoCorrect="off" autoCapitalize="off" wrap="off" />
      ) : (
        <div className="reading">{!problem && <><span className="spinner" /> {say('editor.reading', { path: fileName(path) })}</>}</div>
      )}
      <footer>
        <span className="path">{path}</span>
        {as && <span className={as === 'root' ? 'as-root' : ''}>{say('editor.as', { as })}</span>}
        {file && <span>{say('editor.lines', { n: lines })}{file.ends === '\r\n' ? `, ${say('editor.windowsLineEnds')}` : ''}</span>}
        <button disabled={!unsaved || saving || !!file?.locked} onClick={() => void save()} title={say('editor.save', { shortcut: shortcut('S') })}>{saving && <span className="spinner" />}{saving ? say('editor.saving') : unsaved ? say('editor.save2') : say('editor.saved')}</button>
      </footer>
    </div>
  )
}
