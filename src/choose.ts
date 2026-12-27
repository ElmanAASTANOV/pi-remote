/** Asks for files and folders of this computer. */
import { backend, toSshError } from './backend'
import { ask, tell } from './store'
import { isMac } from './system'

/** One window takes both on a Mac. Linux and Windows have one for each, so there a question comes first. */
export function chooseHere(text: string, use: (paths: string[]) => Promise<void>, failed = (e: unknown) => tell({ bad: true, text: toSshError(e).message })) {
  const choose = (folders: boolean) => void backend.chooseFiles(folders).then(use).catch(failed)
  if (isMac) return choose(false)
  ask({ title: 'What do you want to choose?', text, answers: [{ label: 'Cancel' }, { label: 'Files', run: () => choose(false) }, { label: 'A folder', run: () => choose(true) }] })
}
