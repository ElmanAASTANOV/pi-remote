import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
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
        ? `${as ?? user} may read this file but not change it.`
        : ends === 'mixed'
          ? 'This file mixes different line ends. Saving from here would change them all, so it is read only.'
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
      if (backup) tell({ text: `Saved. The old version is in ${backup}` })
      filesChanged()
      return true
    } catch (e) {
      const error = toSshError(e)
      if (error.kind === 'changed') {
        ask({
          title: `${fileName(path)} changed on the device`,
          text: 'Someone or some program changed it after you opened it. Your text has not been saved. Keep mine replaces their version, Load theirs drops yours.',
          answers: [
            { label: 'Keep mine', run: () => void save(true) },
            { label: 'Load theirs', run: () => void load() },
            { label: 'Go back' },
          ],
        })
      } else {
        setProblem(`Not saved. ${error.message}`)
      }
      return false
    } finally {
      setSaving(false)
    }
  }
  const confirmRoot = () => new Promise<boolean>((done) =>
    ask({
      title: `Save ${fileName(path)} as root?`,
      text: 'A wrong change in a system file can stop the device from working. The app keeps the old version on the device.',
      answers: [{ label: 'Cancel', run: () => done(false) }, { label: 'Save as root', run: () => done(true) }],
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
      {file?.locked && <p className="note strip">{file.locked}{file.helper && <button onClick={() => actAs(file.helper!)}>Edit as {file.helper}</button>}</p>}
      {problem && (
        <p className="problem strip" role="alert">{problem}{!file && (helper ? <button onClick={() => actAs(helper)}>Open as {helper}</button> : <button onClick={() => void load()}>Try again</button>)}</p>
      )}
      {file ? (
        <textarea ref={box} value={text} onChange={(e) => setText(e.target.value)} readOnly={!!file.locked} aria-label={`Text of ${fileName(path)}`}
          spellCheck={false} autoCorrect="off" autoCapitalize="off" wrap="off" />
      ) : (
        <div className="reading">{!problem && <><span className="spinner" /> Reading {fileName(path)}…</>}</div>
      )}
      <footer>
        <span className="path">{path}</span>
        {as && <span className={as === 'root' ? 'as-root' : ''}>as {as}</span>}
        {file && <span>{lines} {lines === 1 ? 'line' : 'lines'}{file.ends === '\r\n' ? ', Windows line ends' : ''}</span>}
        <button disabled={!unsaved || saving || !!file?.locked} onClick={() => void save()} title={`Save (${shortcut('S')})`}>{saving && <span className="spinner" />}{saving ? 'Saving…' : unsaved ? 'Save' : 'Saved'}</button>
      </footer>
    </div>
  )
}
