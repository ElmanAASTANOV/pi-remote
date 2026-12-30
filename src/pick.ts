/** Lets the user choose a file on the device for an app, or a place and a name for a new one. Both apps show it in their own way. */
import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { toSshError } from './backend'
import type { Picked, PickWish } from './box'
import { joinPath, nameProblem, opensAs, parentOf, sortEntries } from './files'
import { readFolder, useFolder } from './folders'
import { fileName, useApp } from './store'

interface Asked extends PickWish { answer: (picked: Picked | null) => void }
export const usePicking = create<{ asked: Asked | null }>(() => ({ asked: null }))
useApp.subscribe((now, before) => { if (now.device !== before.device) usePicking.getState().asked?.answer(null) })

export function pickFile(wish: PickWish): Promise<Picked | null> {
  usePicking.getState().asked?.answer(null)
  return new Promise((done) => {
    const asked: Asked = { ...wish, answer: (picked) => { if (usePicking.getState().asked === asked) usePicking.setState({ asked: null }); done(picked) } }
    usePicking.setState({ asked })
  })
}

/** `path` is where the file is now, or would be. */
export function usePick({ path, ending, as, answer }: Asked) {
  const bare = (name: string) => (ending && name.toLowerCase().endsWith(ending.toLowerCase()) ? name.slice(0, -ending.length) : name)
  const [folder, setFolder] = useState(parentOf(path))
  const [name, setName] = useState(bare(fileName(path)))
  const [problem, setProblem] = useState<{ folder: string; text: string } | null>(null)
  const now = useFolder(as, folder)

  useEffect(() => {
    let over = false
    setProblem(null)
    readFolder(as, folder).catch((e) => !over && setProblem({ folder, text: toSshError(e).message }))
    return () => { over = true }
  }, [as, folder])

  const file = `${name.trim()}${ending}`
  const there = now?.entries.find((e) => e.name === file)
  const wrong = name.trim() ? nameProblem(file) : 'Give the file a name'
  const why = wrong ?? (there && opensAs(there) !== 'file' ? `${file} is a folder.` : now && !now.writable && !there ? 'You may not write in this folder.' : null)
  const off = !!why || !now || !!problem
  const to = joinPath(folder, file)
  return {
    folder, setFolder, file, name, setName, bare, now, off, bad: !!why,
    shown: now ? sortEntries(now.entries.filter((e) => e.usable && !e.name.startsWith('.') && (opensAs(e) === 'folder' || (opensAs(e) === 'file' && bare(e.name) !== e.name))), 'name', false) : [],
    /** Why the folder can't be read. */
    unread: problem?.folder === folder ? problem.text : null,
    says: why ?? (there ? `${file} is there. The app will use it as it is.` : `A new file at ${to}.`),
    does: there ? 'Use this file' : 'Create file',
    save: () => { if (!off) answer({ path: to, exists: !!there }) },
    close: () => answer(null),
  }
}
