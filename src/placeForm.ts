/** What both apps ask when you choose where the tasks are kept: the folder on the device, and the name of the file. */
import { useEffect, useState } from 'react'
import { toSshError } from './backend'
import { joinPath, nameProblem, opensAs, parentOf, sortEntries } from './files'
import { readFolder, useFolder } from './folders'
import { fileName } from './store'
import { keepTasksIn } from './tasks'

const isNotes = (name: string) => /\.md$/i.test(name)
function freeName(taken: string[]) {
  let n = 1
  const name = () => (n === 1 ? 'Tasks' : `Tasks ${n}`)
  while (taken.some((t) => t.toLowerCase() === `${name()}.md`.toLowerCase())) n++
  return name()
}

export interface PlaceWish { board: string; path: string; as: string | null; /** False while there is no file yet. */ made: boolean; close: () => void }

export function usePlaceForm({ board, path, as, made, close }: PlaceWish) {
  /** A new file without tasks, or the one you have in another place. */
  const [fresh, setFresh] = useState(!made)
  const [folder, setFolder] = useState(parentOf(path))
  const [name, setName] = useState(fileName(path).replace(/\.md$/i, ''))
  const [problem, setProblem] = useState<{ folder: string; text: string } | null>(null)
  const [refused, setRefused] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const now = useFolder(as, folder)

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


  return {
    fresh, choose, folder, setFolder, file, to, busy, save, shown, now,
    /** Why the folder can't be read. */
    unread: problem?.folder === folder ? problem.text : null,
    name, setName: (to: string) => { setRefused(null); setName(to) },
    why, off: busy || !!why || !now || !!problem,
    says: why ?? (same ? 'Your tasks are here now.' : there ? `${file} is there already. You will see the tasks in it${made ? ', and your other file stays as it is' : ''}.` : !fresh ? `Your tasks move to ${to}.` : made ? `A new file without tasks. Yours stay in ${path}.` : `A new file at ${to}.`),
    does: use ? 'Use this file' : fresh ? 'Create file' : 'Keep them here',
  }
}
