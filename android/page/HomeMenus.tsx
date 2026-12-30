/** What lies over the home screen: the menu of an app you hold, and an open group. */
import { useLayoutEffect, useRef, useState } from 'react'
import { useApp } from '../../src/store'
import { change, useServices } from '../../src/services'
import { useMonitor, type MonitorPage } from '../../src/monitor'
import { titleOf } from '../../src/probe/services'
import { Icon, type IconName } from '../../src/ui/icons'
import { APPS, AppSign, isApp, type AppId } from './apps'
import { backUp } from '../../src/backup'
import { buzz } from './buzz'
import { useLayers } from './layers'
import { IN, move, OUT, SPRING } from './move'
import { endApp, open, openApp, useBack, useNav } from './nav'
import { arrange, isGroup, rename, split, takeOut, usePlaces, type GroupId, type Item } from './places'
import { addShell } from './Terminal'

interface Entry { icon: IconName; label: string; run: () => void }
const monitor = (icon: IconName, label: string, page: MonitorPage): Entry => ({ icon, label, run: () => { useMonitor.setState({ page, log: null }); openApp('monitor') } })
/** What people do most with an app, without opening it first. */
function quickOf(app: AppId): Entry[] {
  switch (app) {
    case 'files': return [{ icon: 'home', label: 'Home folder', run: () => openApp('files') }, { icon: 'trash', label: 'Trash', run: () => openApp('trash') }]
    case 'monitor': return [monitor('cpu', 'Processor', 'cpu'), monitor('memory', 'Memory', 'memory'), monitor('list', 'Processes', 'processes')]
    case 'services': {
      const bad = useServices.getState().list?.services.find((s) => (s.phase === 'failed' || s.phase === 'waiting') && s.mine)
      return [{ icon: 'plus', label: 'New service', run: () => open({ is: 'new-service' }) }, ...(bad ? [{ icon: 'refresh' as const, label: `Restart ${titleOf(bad)}`, run: () => void change(bad, 'restart') }] : []), { icon: 'gear', label: 'System services', run: () => open({ is: 'units' }) }]
    }
    case 'terminal': return [{ icon: 'plus', label: 'New shell', run: () => { addShell(); openApp('terminal') } }, ...(useApp.getState().info?.user === 'root' ? [] : [{ icon: 'key' as const, label: 'New shell as root', run: () => { addShell('root'); openApp('terminal') } }])]
    case 'settings': return [{ icon: 'wifi', label: 'Wi-Fi', run: () => open({ is: 'network' }) }, { icon: 'bluetooth', label: 'Bluetooth', run: () => open({ is: 'bluetooth' }) }, { icon: 'picture', label: 'Wallpaper', run: () => open({ is: 'wallpaper' }) }]
    case 'web': return [{ icon: 'lock', label: 'Secure addresses', run: () => open({ is: 'https' }) }]
    case 'schedule': return [{ icon: 'plus', label: 'New job', run: () => open({ is: 'job', kind: 'job', id: null }) }]
    case 'backup': return [{ icon: 'backup', label: 'Back up now', run: () => { void backUp(); openApp('backup') } }]
    case 'trash': return []
  }
}
const close = () => useLayers.setState({ held: null })

export function HoldMenu() {
  const held = useLayers((s) => s.held)
  return held && <Menu key={held} item={held} />
}

function Menu({ item }: { item: Item }) {
  const isOpen = useNav((s) => isApp(item) && s.order.includes(item))
  const box = useRef<HTMLDivElement>(null)
  const shade = useRef<HTMLButtonElement>(null)
  useBack(true, close)
  useLayoutEffect(() => {
    const sign = document.querySelector(`.home [data-item="${item}"] .sign`)
    const menu = box.current!
    if (!sign) return close()
    const r = sign.getBoundingClientRect()
    const left = Math.max(14, Math.min(innerWidth - menu.offsetWidth - 14, r.x - 40))
    const above = r.y - menu.offsetHeight - 14 > 40
    Object.assign(menu.style, { left: `${left}px`, top: `${above ? r.y - menu.offsetHeight - 14 : r.bottom + 26}px`, transformOrigin: `${r.x + r.width / 2 - left}px ${above ? '100%' : '0'}` })
    void move(shade.current, [{ opacity: 0 }, { opacity: 1 }], 220, 'ease')
    void move(menu, [{ transform: 'scale(.3)', opacity: 0 }, { transform: 'none', opacity: 1 }], 420, SPRING)
    const rows = [...menu.children]
    rows.forEach((k, i) => void move(k, [{ transform: 'translateY(14px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 320, OUT, 60 + (rows.length - i) * 26))
    void move(sign, [{ transform: 'scale(.88)' }, { transform: 'scale(1.14)' }, { transform: 'none' }], 460, SPRING)
  }, [item])
  const entries: (Entry | null)[] = isGroup(item)
    ? [{ icon: 'open', label: 'Open the group', run: () => useLayers.setState({ group: item }) }, { icon: 'leave', label: 'Take all apps out', run: () => arrange(split(usePlaces.getState(), item)) }]
    : isApp(item) ? [...quickOf(item), null, { icon: 'icons', label: 'Put in a group', run: () => useLayers.setState({ joining: item }) }, ...(isOpen ? [{ icon: 'close' as const, label: 'Close the app', run: () => endApp(item) }] : [])] : []
  return (
    <div className="hold">
      <button ref={shade} className="hold-shade" aria-label="Close" onClick={close} />
      <div ref={box} className="hold-menu" role="menu" aria-label={isApp(item) ? APPS[item] : 'Group'}>
        {entries.filter((e, i) => e || i > 0).map((e, i) => (e ? <button key={e.label} role="menuitem" onClick={() => { buzz(6); close(); e.run() }}><Icon name={e.icon} size={21} />{e.label}</button> : <hr key={i} />))}
      </div>
    </div>
  )
}

export function GroupPanel() {
  const group = useLayers((s) => s.group)
  const there = usePlaces((s) => group !== null && !!s.groups[group])
  // It stays for a moment, to shrink back into its place.
  const [shown, setShown] = useState<GroupId | null>(null)
  if (group && there && shown !== group) setShown(group)
  if (!shown) return null
  return <Group key={shown} id={shown} open={group === shown && there} onGone={() => setShown(null)} />
}

function Group({ id, open: on, onGone }: { id: GroupId; open: boolean; onGone: () => void }) {
  const known = usePlaces((s) => s.groups[id])
  // As it was, once the last but one app has left it.
  const last = useRef(known!)
  if (known) last.current = known
  const { name, apps } = last.current
  const [text, setText] = useState(name)
  const [taking, setTaking] = useState(false)
  const panel = useRef<HTMLDivElement>(null)
  const shade = useRef<HTMLButtonElement>(null)
  const leave = () => useLayers.setState({ group: null })
  useBack(on, leave)
  const save = () => { arrange(rename(usePlaces.getState(), id, text)); setText(usePlaces.getState().groups[id]?.name ?? text) }
  const shut = useRef({ save, onGone })
  shut.current = { save, onGone }
  useLayoutEffect(() => {
    const p = panel.current!
    const sign = document.querySelector(`.home [data-item="${id}"] .sign`)?.getBoundingClientRect()
    const r = p.getBoundingClientRect()
    const small = sign && { transform: `translate(${sign.x - r.x}px, ${sign.y - r.y}px) scale(${sign.width / r.width}, ${sign.height / r.height})`, opacity: on ? 0.3 : 0, borderRadius: '60px' }
    const from = small || { transform: 'scale(.6)', opacity: 0, borderRadius: '60px' }
    if (on) {
      void move(p, [from, { transform: 'none', opacity: 1, borderRadius: '38px' }], 460, SPRING)
      void move(shade.current, [{ opacity: 0 }, { opacity: 1 }], 260, 'ease')
      p.querySelectorAll('[data-inside]').forEach((b, i) => void move(b, [{ transform: 'scale(.5)', opacity: 0 }, { transform: 'none', opacity: 1 }], 420, SPRING, 70 + i * 40))
      return
    }
    shut.current.save()
    void move(shade.current, [{ opacity: 1 }, { opacity: 0 }], 220, 'ease')
    void move(p, [{ transform: 'none', opacity: 1 }, from], 240, IN).then(() => shut.current.onGone())
  }, [on, id])
  return (
    <div className={on ? 'group-layer' : 'group-layer is-off'}>
      <button ref={shade} className="hold-shade" aria-label="Close" onClick={leave} />
      <div ref={panel} className="group-panel" role="dialog" aria-label={`Group ${name}`}>
        <header>
          <label><input value={text} maxLength={16} aria-label="Name of the group" autoComplete="off" spellCheck={false} enterKeyHint="done" onChange={(e) => setText(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} /><Icon name="edit" size={18} /></label>
          <button className="soft" onClick={() => setTaking(!taking)}>{taking ? 'Done' : 'Take out'}</button>
        </header>
        <div className={taking ? 'group-apps taking' : 'group-apps'}>
          {apps.map((app) => (
            <button key={app} data-inside={app} aria-label={taking ? `Take ${APPS[app]} out` : APPS[app]} onClick={(e) => {
              const { x, y, width: w, height: h } = e.currentTarget.querySelector('.sign')!.getBoundingClientRect()
              if (!taking) return openApp(app, { x, y, w, h })
              buzz(8)
              arrange(takeOut(usePlaces.getState(), app))
              if (!usePlaces.getState().groups[id]) leave()
            }}><span className="sign"><AppSign app={app} />{taking && <i className="out-sign"><Icon name="leave" size={15} /></i>}</span>{APPS[app]}</button>
          ))}
        </div>
        <p>{taking ? 'Tap an app to put it on the home screen' : 'Hold an app and drag it out'}</p>
      </div>
    </div>
  )
}
