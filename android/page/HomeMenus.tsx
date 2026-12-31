/** What lies over the home screen: the menu of an app you hold, and an open group. */
import { useLayoutEffect, useRef, useState } from 'react'
import { say } from '../../src/language'
import { useApp } from '../../src/store'
import { change, useServices } from '../../src/services'
import type { MonitorPage } from '../../src/monitor'
import { titleOf } from '../../src/probe/services'
import { Icon, type IconName } from '../../src/ui/icons'
import { nameOf, AppSign, isApp, type AppId } from './apps'
import { useThere } from '../../src/apps'
import { backUp } from '../../src/backup'
import { getApp, stopApp, updateOf } from '../../src/shop'
import { buzz } from './buzz'
import { useLayers } from './layers'
import { move, moveAway, OUT, SPRING, whileMoving } from './move'
import { endApp, open, openApp, openMonitor, useBack, useNav } from './nav'
import { arrange, isGroup, rename, split, takeOut, usePlaces, type GroupId, type Item } from './places'
import { addShell } from './Terminal'

interface Entry { icon: IconName; label: string; run: () => void }
const monitor = (icon: IconName, label: string, page: MonitorPage): Entry => ({ icon, label, run: () => openMonitor(page) })
/** What people do most with an app, without opening it first. */
function quickOf(app: AppId): Entry[] {
  switch (app) {
    case 'files': return [{ icon: 'home', label: say('homeMenus.homeFolder'), run: () => openApp('files') }, { icon: 'trash', label: say('desktop.trash'), run: () => openApp('trash') }]
    case 'monitor': return [monitor('cpu', say('about.processor'), 'cpu'), monitor('memory', say('homeMenus.memory'), 'memory'), monitor('list', say('monitor.processes'), 'processes')]
    case 'services': {
      const bad = useServices.getState().list?.services.find((s) => (s.phase === 'failed' || s.phase === 'waiting') && s.mine)
      return [{ icon: 'plus', label: say('serviceForm.newService'), run: () => open({ is: 'new-service' }) }, ...(bad ? [{ icon: 'refresh' as const, label: say('homeMenus.restart', { bad: titleOf(bad) }), run: () => void change(bad, 'restart') }] : []), { icon: 'gear', label: say('services.systemServices'), run: () => open({ is: 'units' }) }]
    }
    case 'terminal': return [{ icon: 'plus', label: say('homeMenus.newShell'), run: () => { addShell(); openApp('terminal') } }, ...(useApp.getState().info?.user === 'root' ? [] : [{ icon: 'key' as const, label: say('homeMenus.newShellAsRoot'), run: () => { addShell('root'); openApp('terminal') } }])]
    case 'settings': return [{ icon: 'wifi', label: say('names.wiFi'), run: () => open({ is: 'network' }) }, { icon: 'bluetooth', label: say('bluetooth.bluetooth'), run: () => open({ is: 'bluetooth' }) }, { icon: 'picture', label: say('looks.wallpaper'), run: () => open({ is: 'wallpaper' }) }]
    case 'store': return []
    case 'disks': return [{ icon: 'plus', label: say('setUp.setUpNewDisk'), run: () => open({ is: 'set-up-disk' }) }, { icon: 'network', label: say('shares.sharedFolders'), run: () => open({ is: 'shares' }) }]
    case 'web': return [{ icon: 'lock', label: say('find.secureAddresses'), run: () => open({ is: 'https' }) }]
    case 'names': return [{ icon: 'network', label: say('homeMenus.webAddresses'), run: () => open({ is: 'web' }) }]
    case 'logs': return []
    case 'schedule': return [{ icon: 'plus', label: say('jobForm.newJob'), run: () => open({ is: 'job', kind: 'job', id: null }) }]
    case 'backup': return [{ icon: 'backup', label: say('backup.backUpNow'), run: () => { void backUp(); openApp('backup') } }]
    case 'trash': return []
    default: {
      const [coming, newer] = [useThere.getState().coming[app], updateOf(app)]
      if (coming) return coming.state === 'failed' ? [{ icon: 'refresh', label: say('appWindow.tryAgain'), run: () => void getApp(app) }, { icon: 'close', label: say('dockApps.forgetIt'), run: () => stopApp(app) }] : [{ icon: 'close', label: say('devicePicker.stop'), run: () => stopApp(app) }]
      return [{ icon: newer ? 'download' : 'store', label: newer ? say('dockApps.updateStore', { version: newer.version }) : say('dockApps.showStore'), run: () => open({ is: 'store-app', id: app }, 'store') }]
    }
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
    void move(menu, [{ transform: 'scale(.5)', opacity: 0 }, { transform: 'none', opacity: 1 }], 420, SPRING)
    void move(sign, [{ transform: 'scale(.88)' }, { transform: 'scale(1.14)' }, { transform: 'none' }], 460, SPRING)
  }, [item])
  const entries: (Entry | null)[] = isGroup(item)
    ? [{ icon: 'open', label: say('homeMenus.openGroup'), run: () => useLayers.setState({ group: item }) }, { icon: 'leave', label: say('homeMenus.takeAllAppsOut'), run: () => arrange(split(usePlaces.getState(), item)) }]
    : isApp(item) ? [...quickOf(item), null, { icon: 'icons', label: say('homeMenus.putGroup'), run: () => useLayers.setState({ joining: item }) }, ...(isOpen ? [{ icon: 'close' as const, label: say('homeMenus.closeApp'), run: () => endApp(item) }] : [])] : []
  return (
    <div className="hold">
      <button ref={shade} className="hold-shade" aria-label={say('homeMenus.close')} onClick={close} />
      <div ref={box} className="hold-menu" role="menu" aria-label={isApp(item) ? nameOf(item) : say('homeMenus.group')}>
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
    // It keeps its shape, so that nothing has to be drawn anew on the way.
    const small = sign ? `translate(${sign.x + sign.width / 2 - r.x - r.width / 2}px, ${sign.y + sign.height / 2 - r.y - r.height / 2}px) scale(${sign.width / r.width})` : 'scale(.6)'
    if (on) {
      void whileMoving([move(p, [{ transform: small, opacity: 0 }, { opacity: 1, offset: 0.25 }, { transform: 'none', opacity: 1 }], 440, OUT), move(shade.current, [{ opacity: 0 }, { opacity: 1 }], 300, 'ease')])
      return
    }
    shut.current.save()
    void whileMoving([moveAway(shade.current, [{ opacity: 1 }, { opacity: 0 }], 300, 'ease'), moveAway(p, [{ transform: 'none', opacity: 1 }, { opacity: 1, offset: 0.5 }, { transform: small, opacity: 0 }], 340, OUT)]).then(() => shut.current.onGone())
  }, [on, id])
  return (
    <div className={on ? 'group-layer' : 'group-layer is-off'}>
      <button ref={shade} className="hold-shade" aria-label={say('homeMenus.close')} onClick={leave} />
      <div ref={panel} className="group-panel" role="dialog" aria-label={say('homeMenus.group2', { name })}>
        <header>
          <label><input value={text} maxLength={16} aria-label={say('homeMenus.nameGroup')} autoComplete="off" spellCheck={false} enterKeyHint="done" onChange={(e) => setText(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} /><Icon name="edit" size={18} /></label>
          <button className="soft" onClick={() => setTaking(!taking)}>{taking ? say('bluetooth.done') : say('homeMenus.takeOut')}</button>
        </header>
        <div className={taking ? 'group-apps taking' : 'group-apps'}>
          {apps.map((app) => (
            <button key={app} data-inside={app} aria-label={taking ? say('homeMenus.takeOut2', { app: nameOf(app) }) : nameOf(app)} onClick={(e) => {
              const { x, y, width: w, height: h } = e.currentTarget.querySelector('.sign')!.getBoundingClientRect()
              if (!taking) return openApp(app, { x, y, w, h })
              buzz(8)
              arrange(takeOut(usePlaces.getState(), app))
              if (!usePlaces.getState().groups[id]) leave()
            }}><span className="sign"><AppSign app={app} />{taking && <i className="out-sign"><Icon name="leave" size={15} /></i>}</span>{nameOf(app)}</button>
          ))}
        </div>
        <p>{taking ? say('homeMenus.tapAppPutHome') : say('homeMenus.holdAppDragOut')}</p>
      </div>
    </div>
  )
}
