/** The shared files open windows, as on a desktop. A phone has none, so each wish for one becomes a page. */
import { useApp, type AppName } from '../../src/store'

export function openWindows(show: (app: AppName, path: string | null, as: string | null) => void) {
  useApp.subscribe(({ windows }) => {
    // Those of the text editor stay, see useUnsaved.
    const wishes = windows.filter((w) => w.id >= 0 || !w.unsaved)
    if (!wishes.length) return
    useApp.setState({ windows: windows.filter((w) => !wishes.includes(w)) })
    for (const w of wishes) if (w.id >= 0) show(w.app, w.path, w.as)
  })
}
