/** Lets the user choose a file on the device for an app, or a place and a name for a new one. Both apps show it in their own way. */
import { useEffect, useMemo, useState } from 'react'
import { create } from 'zustand'
import { say } from './language'
import { toSshError, type Entry } from './backend'
import type { Picked, PickWish } from './box'
import { joinPath, nameProblem, opensAs, parentOf, sortEntries } from './files'
import { useFilesView } from './filesView'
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

const endsIn = (name: string, endings: string[]) => endings.some((e) => name.toLowerCase().endsWith(e.toLowerCase()) && name.length > e.length)

/** The folders on the way, and the files that the app can take. */
export const fitsOf = (entries: Entry[], endings: string[], hidden: boolean) =>
  entries.filter((e) => e.usable && (hidden || !e.name.startsWith('.')) && (opensAs(e) === 'folder' || (opensAs(e) === 'file' && endsIn(e.name, endings))))

/** `path` is where the file is now, or would be. With several endings it may also be a folder to begin in, and only files that are there count. */
export function usePick({ path, endings, as, answer }: Asked) {
  const ending = endings.length === 1 ? endings[0]! : ''
  const only = endings.length > 1
  const bare = (name: string) => (ending && name.toLowerCase().endsWith(ending.toLowerCase()) ? name.slice(0, -ending.length) : name)
  const isFile = !only || endsIn(fileName(path), endings)
  const [folder, setFolder] = useState(isFile ? parentOf(path) : path)
  const [name, setName] = useState(isFile ? bare(fileName(path)) : '')
  const [problem, setProblem] = useState<{ folder: string; text: string } | null>(null)
  const now = useFolder(as, folder)
  const hidden = useFilesView((s) => s.hidden)
  const entries = now?.entries
  const fits = useMemo(() => fitsOf(entries ?? [], endings, hidden), [entries, hidden])

  useEffect(() => {
    let over = false
    setProblem(null)
    readFolder(as, folder).catch((e) => !over && setProblem({ folder, text: toSshError(e).message }))
    return () => { over = true }
  }, [as, folder])

  const file = `${name.trim()}${ending}`
  const there = now?.entries.find((e) => e.name === file)
  const wrong = only && !there ? say('pick.chooseFile') : name.trim() ? nameProblem(file) : say('pick.giveFileName')
  const why = wrong ?? (there && opensAs(there) !== 'file' ? say('pick.isAFolder', { file }) : now && !now.writable && !there ? say('pick.mayNotWriteFolder') : null)
  const off = !!why || !now || !!problem
  const to = joinPath(folder, file)
  return {
    folder, setFolder, file, name, setName, bare, now, off, only, ending, bad: !!why && !(only && !there),
    /** What can be chosen here, and in the usual order. */
    fits, shown: useMemo(() => sortEntries(fits, 'name', false), [fits]),
    /** Files that are here too, but that the app can't take. */
    others: (entries ?? []).filter((e) => (hidden || !e.name.startsWith('.')) && opensAs(e) === 'file' && !endsIn(e.name, endings)).length,
    /** Why the folder can't be read. */
    unread: problem?.folder === folder ? problem.text : null,
    says: why ?? (only ? joinPath(folder, file) : there ? say('pick.thereAppWillUse', { file }) : say('pick.newFile', { to })),
    does: only ? say('pick.open') : there ? say('pick.useFile') : say('pick.createFile'),
    save: () => { if (!off) answer({ path: to, exists: !!there }) },
    close: () => answer(null),
  }
}
