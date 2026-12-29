import { useEffect, useRef, useState } from 'react'
import { toSshError } from '../backend'
import { crumbs, joinPath, nameProblem, opensAs, parentOf, sortEntries } from '../files'
import { readFolder, useFolder } from '../folders'
import { fileName } from '../store'
import { keepTasksIn } from '../tasks'
import { EntryIcon, Icon } from './icons'

const isNotes = (name: string) => /\.md$/i.test(name)
function freeName(taken: string[]) {
  let n = 1
  const name = () => (n === 1 ? 'Tasks' : `Tasks ${n}`)
  while (taken.some((t) => t.toLowerCase() === `${name()}.md`.toLowerCase())) n++
  return name()
}

/** Chooses the folder on the device, and the name of the file, that hold the tasks. `made` is false while there is no file yet. */
export function TaskPlace({ board, path, usual, as, made, close }: { board: string; path: string; usual: string; as: string | null; made: boolean; close: () => void }) {
  /** A new file without tasks, or the one you have in another place. */
  const [fresh, setFresh] = useState(!made)
  const [folder, setFolder] = useState(parentOf(path))
  const [name, setName] = useState(fileName(path).replace(/\.md$/i, ''))
  const [problem, setProblem] = useState<{ folder: string; text: string } | null>(null)
  const [refused, setRefused] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const now = useFolder(as, folder)
  // A click gives a button no focus in Safari's engine, so the sheet takes it, and hears the keys.
  const sheet = useRef<HTMLFormElement>(null)
  useEffect(() => sheet.current?.focus(), [])

  useEffect(() => {
    let over = false
    setProblem(null)
    setRefused(null)
    readFolder(as, folder).catch((e) => !over && setProblem({ folder, text: toSshError(e).message }))
    return () => { over = true }
  }, [as, folder])

  const file = `${name.trim()}.md`
  const to = joinPath(folder, file)
  const same = made && to === path
  const there = now?.entries.find((e) => e.name === file)
  const wrong = name.trim() ? nameProblem(file) : 'Give the file a name'
  const use = !!there && !same
  const why = wrong ?? refused ?? (there && opensAs(there) !== 'file' ? `${file} is a folder.` : now && !now.writable && !there ? 'You may not write in this folder.' : null)
  const shown = now ? sortEntries(now.entries.filter((e) => e.usable && !e.name.startsWith('.') && (opensAs(e) === 'folder' || (opensAs(e) === 'file' && isNotes(e.name)))), 'name', false) : []

  function choose(empty: boolean) {
    if (empty === fresh) return
    setFresh(empty)
    setRefused(null)
    setName(empty ? freeName(now?.entries.map((e) => e.name) ?? []) : fileName(path).replace(/\.md$/i, ''))
  }

  async function save() {
    if (busy || why || !now || problem) return
    if (same) return close()
    setBusy(true)
    const trouble = await keepTasksIn(board, to, use ? 'use' : fresh ? 'new' : 'move')
    setBusy(false)
    if (trouble) setRefused(trouble)
    else close()
  }

  return (
    <div className="tk-veil" onPointerDown={(e) => e.target === e.currentTarget && !busy && close()}>
      <form ref={sheet} tabIndex={-1} className="tk-sheet tk-place" role="dialog" aria-modal="true" aria-label="Where to keep your tasks" onSubmit={(e) => { e.preventDefault(); void save() }} onKeyDown={(e) => { if (e.key === 'Escape' && !busy) { e.stopPropagation(); close() } }}>
        <h2>{made ? 'Where to keep your tasks' : 'Your task file'}</h2>
        <p>{made ? 'All of them are in one Markdown file on the device.' : 'Make a new Markdown file, or choose one that you have.'}</p>
        {made && (
          <div className="tk-states tk-two" role="radiogroup" aria-label="Which file" style={{ '--at': fresh ? 1 : 0 } as React.CSSProperties}>
            <i />
            <button type="button" role="radio" aria-checked={!fresh} onClick={() => choose(false)}><Icon name="file" size={16} />The file I have</button>
            <button type="button" role="radio" aria-checked={fresh} onClick={() => choose(true)}><Icon name="plus" size={16} />New empty file</button>
          </div>
        )}
        <nav className="tk-way" aria-label="Folder">
          <span>{crumbs(folder).map((c, i, all) => <span key={c.path} style={{ display: 'contents' }}>{i > 1 && <i>/</i>}<button type="button" disabled={i === all.length - 1} onClick={() => setFolder(c.path)}>{c.name}</button></span>)}</span>
          {to !== usual && <button type="button" className="home" onClick={() => { setFolder(parentOf(usual)); setName(fileName(usual).replace(/\.md$/, '')) }}><Icon name="home" size={15} />Usual place</button>}
        </nav>
        <div className="tk-folders">
          {problem?.folder === folder ? <p>{problem.text}</p> : !now ? <p><span className="spinner" />Reading…</p> : !shown.length ? <p>No folders in here</p> : shown.map((e) => {
            const isFolder = opensAs(e) === 'folder'
            return <button key={e.name} type="button" aria-pressed={isFolder ? undefined : e.name === file} onClick={() => (isFolder ? setFolder(joinPath(folder, e.name)) : (setRefused(null), setName(e.name.replace(/\.md$/i, ''))))}><EntryIcon entry={e} /><span>{e.name}</span>{isFolder && <Icon name="chevron" size={13} />}</button>
          })}
        </div>
        <label className="tk-name">File name<input value={name} onChange={(e) => { setRefused(null); setName(e.target.value) }} aria-label="File name" spellCheck={false} autoComplete="off" /><span>.md</span></label>
        <p className={why ? 'tk-says bad' : 'tk-says'} role="status">{why ?? (same ? 'Your tasks are here now.' : there ? `${file} is there already. You will see the tasks in it${made ? ', and your other file stays as it is' : ''}.` : !fresh ? `Your tasks move to ${to}.` : made ? `A new file without tasks. Yours stay in ${path}.` : `A new file at ${to}.`)}</p>
        <footer>
          <button type="button" disabled={busy} onClick={close}>Cancel</button>
          <button className="tk-new" disabled={busy || !!why || !now || !!problem}>{busy ? 'One moment…' : use ? 'Use this file' : fresh ? 'Create file' : 'Keep them here'}</button>
        </footer>
      </form>
    </div>
  )
}
