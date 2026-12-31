/** An app from the Store fills the whole page, in its closed box. The way to the home screen lies on top of it. */
import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { say } from '../../src/language'
import { useThere } from '../../src/apps'
import { pickFile } from '../../src/pick'
import { takesFile } from '../../src/programs'
import { openApp as openWindow, tell, useApp } from '../../src/store'
import type { IconName } from '../../src/ui/icons'
import { useBox } from '../../src/useBox'
import { isOurs, nameOf } from './apps'
import { buzz } from './buzz'
import { handWith, openApp, useBack, useNav } from './nav'
import { give } from '../../src/appFiles'
import { Empty, HomeButton, showActions, Spinner } from './parts'
import { useLook } from './theme'

/** Long enough to save a file on a slow line. */
const SOON = 20_000
let next = -1_000_000

/** These tell the frame how the page around it looks: which colours, and what the bars of Android cover. */
function useVars(): Record<string, string> {
  const dark = useLook((s) => s.dark)
  const read = () => { const s = getComputedStyle(document.documentElement); return { '--top': s.getPropertyValue('--top') || '0px', '--bottom': s.getPropertyValue('--bottom') || '0px' } }
  const [bars, setBars] = useState(read)
  useEffect(() => {
    const look = () => setBars((old) => { const now = read(); return now['--top'] === old['--top'] && now['--bottom'] === old['--bottom'] ? old : now })
    const eye = new MutationObserver(look)
    eye.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] })
    return () => eye.disconnect()
  }, [])
  return { ...bars, 'color-scheme': dark ? 'dark' : 'light' }
}

export function AppPage({ id, as, active, leaves, onSaved }: { id: string; as: string | null; active: boolean; /** It was ended, and stays only until it is saved. */ leaves: boolean; onSaved: () => void }) {
  const app = useThere((s) => s.apps.find((a) => a.id === id))
  const known = useThere((s) => s.known)
  const [unsaved, setUnsaved] = useState(false)
  const [sum, setSum] = useState(app?.sum)
  useEffect(() => { if (app?.sum && !unsaved) setSum(app.sum) }, [app?.sum, unsaved])
  // The shared files know from the windows what would be lost, for example when you disconnect.
  const [win] = useState(() => next--)
  useEffect(() => {
    useApp.setState((s) => {
      const others = s.leaving.filter((w) => w.id !== win)
      return { leaving: unsaved ? [...others, { id: win, app: id, path: null, as, unsaved: true, x: 0, y: 0, width: 0, height: 0, minimized: false, zoomed: false, half: null }] : others }
    })
    if (!leaves) return
    if (!unsaved) return onSaved()
    const late = setTimeout(() => tell({ bad: true, text: say('app.lastChangeNotSaved', { id: nameOf(id) }), action: { label: say('appWindow.showIt'), run: () => openApp(id) } }), SOON)
    return () => clearTimeout(late)
  }, [unsaved, leaves])
  useEffect(() => () => useApp.setState((s) => ({ leaving: s.leaving.filter((w) => w.id !== win) })), [win])

  if (!app || !sum) return <><header className="bar"><HomeButton /><div className="bar-title"><h1>{nameOf(id)}</h1></div></header>{known ? <Empty icon="warning" title={say('services.notDevice')} text={say('app.storeMayHave')}><button className="soft" onClick={() => openApp('store')}>{say('appWindow.openStore')}</button></Empty> : <Spinner text={say('certificateParts.oneMoment')} />}</>
  return <Frame key={sum} id={id} as={as} sum={sum} active={active} leaves={leaves} onUnsaved={setUnsaved} />
}

/** Files for apps that are not on the screen yet. */
const waiting = new Map<string, string>()
/** Shows a file in an app, which opens or comes to the front. */
handWith((id, path) => {
  // The app has one page, for the one whose home screen this is.
  const { device, as } = useApp.getState()
  give(device!.id, as, id, path)
  const take = takesFile.get(id)
  if (take) take(path)
  else waiting.set(id, path)
})

function Frame({ id, as, sum, active, leaves, onUnsaved }: { id: string; as: string | null; sum: string; active: boolean; leaves: boolean; onUnsaved: (on: boolean) => void }) {
  const [layers, setLayers] = useState(0)
  const vars = useVars()
  const [opened, setOpened] = useState(() => waiting.get(id) ?? null)
  const { place, box, problem, again } = useBox({
    id, as, sum, phone: true, opened, seen: active, active, leaves, vars,
    room: () => ({
      menu: (items, { title, note }) => new Promise((done) => {
        showActions({ title: title ?? nameOf(id), note, onClose: () => done(null), items: items.map((i, n) => i && { label: i.label, note: i.note, bad: i.bad, disabled: i.disabled, icon: i.on ? 'check' : ((i.icon ?? 'chevron') as IconName), run: () => done(n) }) })
      }),
      pick: pickFile,
      open: (path) => openWindow('editor', false, path, as),
      unsaved: onUnsaved,
      layers: setLayers,
      buzz,
    }),
  })
  useBack(active && layers > 0, () => box.current?.back())
  useEffect(() => () => onUnsaved(false), [])
  useEffect(() => {
    waiting.delete(id)
    const take = (path: string) => { if (box.current) box.current.file(path); else setOpened(path) }
    takesFile.set(id, take)
    return () => { if (takesFile.get(id) === take) takesFile.delete(id) }
  }, [id])
  return (
    <>
      <div className="app-frame" ref={place}>{!problem && <Spinner />}</div>
      <span className={layers ? 'app-home under' : 'app-home'}><HomeButton /></span>
      {problem && <Empty icon="warning" title={say('app.doesNotOpen')} text={problem}><button className="soft" onClick={again}>{say('appWindow.tryAgain')}</button></Empty>}
    </>
  )
}

/** The frames there are. Each belongs to the user it was opened for. An ended one stays until all is saved. */
export const useFrames = create<{ all: { id: string; as: string | null; leaves: boolean }[] }>(() => ({ all: [] }))
export const frameSaved = (id: string, as: string | null) => useFrames.setState(({ all }) => ({ all: all.filter((f) => f.id !== id || f.as !== as || !f.leaves) }))
useNav.subscribe(({ app, order }) => {
  const { as } = useApp.getState()
  const { all } = useFrames.getState()
  const now = all.map((f) => ({ ...f, leaves: !order.includes(f.id) || (f.leaves && !(f.id === app && f.as === as)) || (f.id === app && f.as !== as) }))
  for (const id of order) if (!isOurs(id) && !now.some((f) => f.id === id && !f.leaves)) now.push({ id, as, leaves: false })
  if (JSON.stringify(now) !== JSON.stringify(all)) useFrames.setState({ all: now })
})
useApp.subscribe((now, before) => { if (now.device !== before.device) useFrames.setState({ all: [] }) })
