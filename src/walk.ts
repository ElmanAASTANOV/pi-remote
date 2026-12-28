/** The way through the folders of the Pi to one with a website in it. */
import { useEffect, useState } from 'react'
import { backend, toSshError, type Folder } from './backend'
import { onDevice } from './store'

/** What somebody who looks for a website needs to know of a folder. `ready` has an index.html. */
function seen(folder: Folder) {
  const here = folder.path
  const parts = here.split('/').filter(Boolean)
  const folders = folder.entries.filter((e) => (e.kind === 'folder' || e.targetKind === 'folder') && !e.name.startsWith('.')).sort((a, b) => a.name.localeCompare(b.name))
  const ready = folder.entries.some((e) => e.name === 'index.html')
  return { here, parts, folders, ready }
}

export function useWalk(start: string) {
  const [path, setPath] = useState(start)
  const [folder, setFolder] = useState<ReturnType<typeof seen> | null>(null)
  const [wrong, setWrong] = useState<string | null>(null)
  useEffect(() => {
    let current = true
    onDevice(null, (on) => backend.listFolder(on, path)).then(
      (f) => { if (current) { setFolder(seen(f)); setWrong(null) } },
      (e) => { if (current) setWrong(toSshError(e).message) },
    )
    return () => { current = false }
  }, [path])
  return { folder, wrong, setPath }
}
