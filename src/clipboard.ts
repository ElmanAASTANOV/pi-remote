/** What you copied or cut in a Files window or on the desktop. Only names are kept, so a copy costs the device nothing until you paste. */
import { create } from 'zustand'
import { say } from './language'
import { sendItems } from './actions'
import { isWithin, joinPath } from './files'
import { tell, useApp } from './store'

export interface Clip {
  device: string
  folder: string
  names: string[]
  as: string | null
  /** They move when you paste. Until then they stay where they are. */
  cut: boolean
}

export const useClip = create<{ clip: Clip | null }>(() => ({ clip: null }))
const { getState: get, setState: set } = useClip

useApp.subscribe((now, before) => {
  if (now.device?.id !== before.device?.id) set({ clip: null })
})

export function keepForPaste(folder: string, names: string[], as: string | null, cut: boolean) {
  const device = useApp.getState().device?.id
  if (device && names.length) set({ clip: { device, folder, names, as, cut } })
}

/** Takes back a cut, so that nothing moves. Says if there was one. */
export function dropCut(): boolean {
  if (!get().clip?.cut) return false
  set({ clip: null })
  return true
}

/** Both folders have to allow it. Root may do so in any case. */
export const together = (one: string | null, other: string | null) => (one === 'root' || other === 'root' ? 'root' : (other ?? one))

/** `move` takes even what you only copied away from its old place, as ⌥⌘V does on a Mac. */
export function paste(to: string, as: string | null, move = false, placed?: (names: string[]) => void) {
  const { clip } = get()
  if (!clip) return
  const goes = move || clip.cut
  if (clip.names.some((n) => isWithin(to, joinPath(clip.folder, n)))) return tell({ bad: true, text: say('clipboard.folderCantGoInto') })
  if (goes) set({ clip: null })
  void sendItems(goes ? 'move' : 'copy', clip.folder, clip.names, to, together(clip.as, as), placed)
}

export const pasteLabel = (clip: Clip | null) => (!clip ? say('clipboard.paste') : clip.names.length === 1 ? say('clipboard.paste2', { names: short(clip.names[0]!) }) : say('clipboard.pasteItems', { n: clip.names.length }))
export const short = (name: string) => (name.length > 26 ? `${name.slice(0, 15)}…${name.slice(-9)}` : name)
