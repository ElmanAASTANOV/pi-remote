/** Asks for files and folders of this computer. */
import { say } from './language'
import { backend, toSshError } from './backend'
import { ask, tell } from './store'
import { isMac } from './system'

/** One window takes both on a Mac. Linux and Windows have one for each, so there a question comes first. */
export function chooseHere(text: string, use: (paths: string[]) => Promise<void>, failed = (e: unknown) => tell({ bad: true, text: toSshError(e).message })) {
  const choose = (folders: boolean) => void backend.chooseFiles(folders).then(use).catch(failed)
  if (isMac) return choose(false)
  ask({ title: say('choose.whatDoWantChoose'), text, answers: [{ label: say('choose.cancel') }, { label: say('choose.files'), run: () => choose(false) }, { label: say('choose.aFolder'), run: () => choose(true) }] })
}
