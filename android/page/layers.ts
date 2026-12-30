/** What lies over the home screen or an app and goes away again: the control panel from above, the search from below, the open apps. */
import { create } from 'zustand'
import type { AppId } from './apps'
import { buzz } from './buzz'
import type { GroupId, Item } from './places'

interface Layers {
  quick: boolean
  find: boolean
  recents: boolean
  /** The group that is open. */
  group: GroupId | null
  /** The one whose menu is open. */
  held: Item | null
  /** Waits for a tap on the app or group that this one goes to. */
  joining: AppId | null
}
const NOTHING: Layers = { quick: false, find: false, recents: false, group: null, held: null, joining: null }
export const useLayers = create<Layers>(() => NOTHING)

/** A sheet that the finger pulls along. `part` is how far it is out, 0 to 1. */
export interface Pull { set: (part: number) => void; run: (open: boolean, ms?: number) => void }
export const pulls: { quick?: Pull; find?: Pull } = {}

export function showQuick(quick: boolean, ms?: number) {
  if (quick && !useLayers.getState().quick) buzz(8)
  useLayers.setState({ quick, held: null })
  pulls.quick?.run(quick, ms)
}
export function showFind(find: boolean, ms?: number) {
  useLayers.setState({ find, held: null })
  pulls.find?.run(find, ms)
}
export const showRecents = () => { buzz(10); useLayers.setState({ recents: true, held: null, group: null, joining: null }) }

/** An app comes to the front. All that lay over the home screen makes room. */
export function clearLayers() {
  const { quick, find } = useLayers.getState()
  if (quick) showQuick(false, 260)
  if (find) showFind(false, 260)
  useLayers.setState({ recents: false, group: null, held: null, joining: null })
}
export const resetLayers = () => useLayers.setState(NOTHING)
