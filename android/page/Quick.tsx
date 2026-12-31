/** The control panel from above. A tap switches, a long press opens the page behind it. */
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent as Touch } from 'react'
import { say } from '../../src/language'
import { change as changeBluetooth, loadBluetooth, useBluetooth } from '../../src/bluetooth'
import { askToStart, loadFirewall, useFirewall } from '../../src/firewall'
import { RATES, setEvery, useMonitor } from '../../src/monitor'
import { loadPeople, usePeople } from '../../src/people'
import { doorsIn } from '../../src/probe/firewall'
import { titleOf } from '../../src/probe/services'
import { connected, isForeign } from '../../src/probe/vpn'
import { change, useServices } from '../../src/services'
import { leaveDevice, refresh, switchUser, useApp } from '../../src/store'
import { Avatar } from '../../src/ui/Avatar'
import { Icon, type IconName } from '../../src/ui/icons'
import { loadVpns, useVpn } from '../../src/vpn'
import { canSwitch, isOn, mainOf } from '../../src/vpnWords'
import { loadWifi, turnOn, useWifi } from '../../src/wifi'
import { buzz } from './buzz'
import { askToRestart, askToShutDown, askToTurnBluetoothOff, askToTurnFirewallOff, askToTurnWifiOff, switchVpn } from './careful'
import { useGlance } from './glance'
import { pulls, showQuick, useLayers } from './layers'
import { move, OUT, whileMoving } from './move'
import { open, openApp, openMonitor, useBack, type Page } from './nav'
import { IconButton, showActions, usePress } from './parts'
import { chooseLook, useLook } from './theme'
import { useNews, useUpdates } from './versions'

export function powerActions() {
  const { info, device } = useApp.getState()
  showActions({
    title: info!.host, note: device!.name,
    items: [
      { label: say('files.readAgain'), icon: 'refresh', run: () => void refresh() },
      { label: say('power.restart2'), icon: 'power', note: say('quick.backMinuteOrTwo'), run: askToRestart },
      { label: say('power.shutDown2'), icon: 'power', note: say('quick.needBeThereStart'), bad: true, run: askToShutDown },
      null,
      { label: say('quick.otherDevices'), icon: 'leave', note: say('quick.disconnectsFromOne'), run: leaveDevice },
    ],
  })
}
const model = (text: string | null) => text?.replace(/ Rev [\d.]+$/, '') ?? null

/** It always hangs above the screen, so that it follows the finger at once. */
export function QuickLayer() {
  const on = useLayers((s) => s.quick)
  const info = useApp((s) => s.info!)
  const layer = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const scrim = useRef<HTMLButtonElement>(null)
  const drag = useRef<{ y: number; last: number; at: number; v: number; way: number; on: boolean } | null>(null)
  useBack(on, () => showQuick(false))
  useLayoutEffect(() => {
    let part = 0
    /** Out of sight, however high it grows meanwhile. */
    const SHUT = 'translateY(calc(-100% - 20px))'
    const set = (to: number) => {
      part = to
      scrim.current!.style.visibility = to > 0 ? 'visible' : 'hidden'
      panel.current!.style.transform = to === 1 ? 'none' : to < 1 ? `translateY(calc((-100% - 20px) * ${1 - to}))` : `translateY(${(to - 1) * 90}px)`
      scrim.current!.style.opacity = String(Math.min(1, to))
    }
    set(0)
    pulls.quick = {
      set,
      run(open, ms = 440) {
        const from = part
        const [was, seen] = [panel.current!.style.transform, scrim.current!.style.opacity]
        if (!open && !from) return
        set(open ? 1 : 0.0001)
        const all = [move(panel.current, [{ transform: from ? was : SHUT }, { transform: open ? 'none' : SHUT }], ms, OUT), move(scrim.current, [{ opacity: from ? seen : 0 }, { opacity: open ? 1 : 0 }], ms * 0.7, 'ease')]
        void whileMoving(all).then(() => { if (part < 0.01) set(0) })
      },
    }
    return () => { delete pulls.quick }
  }, [])
  // If all of it fits, there is nothing to scroll, and the finger may push it away from anywhere.
  const body = useRef<HTMLDivElement>(null)
  const [fits, setFits] = useState(true)
  // The device is asked only once the panel stands, since each answer draws a part of it anew.
  const [still, setStill] = useState(false)
  useEffect(() => {
    if (!on) return setStill(false)
    const timer = setTimeout(() => setStill(true), 520)
    return () => clearTimeout(timer)
  }, [on])
  useEffect(() => {
    if (!on) return
    const b = body.current!
    const look = () => setFits(b.scrollHeight <= b.clientHeight + 1)
    look()
    const watch = new ResizeObserver(look)
    for (const e of [b, ...b.children]) watch.observe(e)
    return () => watch.disconnect()
  }, [on])
  const letGo = () => {
    const d = drag.current
    drag.current = null
    if (d?.on) showQuick(!(d.v < -0.35 || d.way < -120), 340)
  }
  const touch = {
    onPointerDown: (e: Touch) => { drag.current = { y: e.clientY, last: 0, at: performance.now(), v: 0, way: 0, on: false } },
    onPointerMove: (e: Touch<HTMLElement>) => {
      const d = drag.current
      if (!d) return
      const way = e.clientY - d.y
      if (!d.on) {
        if (Math.abs(way) < 10) return
        d.on = true
        d.y = e.clientY
        e.currentTarget.setPointerCapture(e.pointerId)
        return
      }
      const now = performance.now()
      if (now > d.at) { d.v = 0.7 * ((way - d.last) / (now - d.at)) + 0.3 * d.v; d.last = way; d.at = now }
      d.way = way
      pulls.quick!.set(Math.max(0.001, 1 + way / (way > 0 ? 900 : panel.current!.offsetHeight)))
    },
    onPointerUp: letGo,
    onPointerCancel: letGo,
  }
  const address = info.network?.cards.find((c) => c.up && c.ipv4.length && c.kind !== 'other')?.ipv4[0]?.replace(/\/.*/, '')
  return (
    <div ref={layer} className="quick" inert={!on}>
      <button ref={scrim} className="quick-shade" aria-label={say('quick.close')} onClick={() => showQuick(false)} {...touch} />
      <div ref={panel} className="quick-panel" role="dialog" aria-label={say('home.controlPanel')}>
        <div ref={body} className={fits ? 'quick-body fits' : 'quick-body'} {...(fits && touch)}>
          <header {...(!fits && touch)}>
            <div><h2>{info.host}</h2><small>{[model(info.model), address].filter(Boolean).join(', ')}</small></div>
            <IconButton icon="gear" label={say('apps.settings')} className="round" onClick={() => openApp('settings')} />
            <IconButton icon="power" label={say('quick.restartOrShutDown')} className="round" onClick={powerActions} />
          </header>
          {still && <Read />}
          <div className="tiles-grid"><Wifi /><Bluetooth /><Firewall /><Vpn /><Dark /><Every /></div>
          <p className="quick-hint">{say('quick.tapSwitchHoldPage')}</p>
          <Who />
          <Notices />
        </div>
        <div className="quick-grip" {...touch}><i /></div>
      </div>
    </div>
  )
}

/** Whoever opens the panel again soon sees what it read before. A change made in the app shows at once anyway. */
const FRESH = 30_000
let read = { of: '', at: 0 }
/** Reads what the tiles say as the panel comes out. */
function Read() {
  const live = useApp((s) => s.live && !s.away)
  const of = useApp((s) => `${s.device?.id} ${s.info?.user} ${s.info?.bootedAt}`)
  useEffect(() => {
    if (!live) return
    const fresh = read.of === of && Date.now() - read.at < FRESH
    if (!fresh) read = { of, at: Date.now() }
    if (!fresh || !useWifi.getState().wifi) void loadWifi()
    if (!fresh || !useBluetooth.getState().bluetooth) void loadBluetooth()
    if (!fresh || !useFirewall.getState().firewall) void loadFirewall()
    if (!useVpn.getState().vpns) void loadVpns()
    if (!usePeople.getState().people) void loadPeople()
  }, [live, of])
  return null
}

function Tile({ icon, title, note, on, busy, off, page, run }: { icon: IconName; title: string; note: string; on: boolean; busy?: boolean; /** There is nothing to switch, only to look at. */ off?: boolean; page: Page | (() => void); run?: () => void }) {
  const show = () => { if (typeof page === 'function') page(); else open(page) }
  const press = usePress(() => { buzz(8); if (off || !run) show(); else if (!busy) run() }, show)
  return (
    <button type="button" className="tile" aria-pressed={off ? undefined : on} aria-label={say('quick.holdPage', { title, note })} {...press}>
      {busy ? <i className="spinner" /> : <Icon name={icon} size={24} />}<span><b>{title}</b><small>{note}</small></span>
    </button>
  )
}

function Wifi() {
  const info = useApp((s) => s.info!)
  const { wifi, joining } = useWifi()
  const has = !!info.network?.wifi || info.network?.cards.some((c) => c.kind === 'wifi')
  const name = wifi ? wifi.active?.name : info.network?.wifi?.name
  const on = wifi?.known ? wifi.on : !!name
  if (!has) return <Tile icon="cable" title={say('bluetooth.network')} note={say('quick.byCable')} on={false} off page={{ is: 'network' }} />
  return <Tile icon="wifi" title={say('names.wiFi')} note={joining ? say('quick.joining', { joining }) : !on ? say('wifiMenu.off') : (name ?? say('quick.notConnected'))} on={on} busy={!!joining} off={!!wifi && !wifi.known} page={{ is: 'network' }} run={() => void (on ? askToTurnWifiOff() : turnOn())} />
}

function Bluetooth() {
  const { bluetooth, busy } = useBluetooth()
  const radio = bluetooth?.adapter
  const used = bluetooth?.devices.filter((d) => d.connected) ?? []
  const note = !bluetooth ? say('desktop.reading') : !radio ? say('quick.notHere') : !radio.on ? say('wifiMenu.off') : used.length === 1 ? used[0]!.name : used.length ? say('quick.connected', { n: used.length }) : say('wifiMenu.on')
  return <Tile icon="bluetooth" title={say('bluetooth.bluetooth')} note={note} on={!!radio?.on} busy={!!busy['']} off={!radio} page={{ is: 'bluetooth' }} run={() => (radio!.on ? askToTurnBluetoothOff() : void changeBluetooth('on', null))} />
}

function Firewall() {
  const { firewall: f, until } = useFirewall()
  const ports = f ? doorsIn(f).filter((d) => d.open.length > 0 || d.fixed.length > 0).length : 0
  const note = !f ? say('desktop.reading') : f.other ? say('quick.by', { other: f.other }) : until ? say('quick.tryingOut') : f.on ? say('firewall.onWithPorts', { n: ports }) : say('wifiMenu.off')
  return <Tile icon="shield" title={say('gates.firewall')} note={note} on={!!f?.on} busy={!!until} off={!f || !!f.other} page={{ is: 'firewall' }} run={() => { if (f!.on) void askToTurnFirewallOff(); else { showQuick(false); open({ is: 'firewall' }); askToStart() } }} />
}

function Vpn() {
  const { vpns, busy } = useVpn()
  const on = connected(vpns)
  const now = mainOf(on)
  // One tap can only mean one of them.
  const mine = vpns?.all.filter((v) => canSwitch(v) && !isForeign(v)) ?? []
  const one = now && canSwitch(now) ? now : !on.length && mine.length === 1 ? mine[0] : undefined
  const note = busy?.what === 'up' ? say('bluetooth.connecting') : !vpns ? say('desktop.reading') : now ? `${now.name}${on.length > 1 ? ` +${on.length - 1}` : ''}` : vpns.all.length ? say('wifiMenu.off') : say('https.noneYet')
  return <Tile icon="vpn" title="VPN" note={note} on={!!now} busy={!!busy} off={!now && !one} page={{ is: 'vpn' }} {...(one && { run: () => void switchVpn(one, !isOn(one)) })} />
}

function Dark() {
  const { dark, look } = useLook()
  return <Tile icon="halfMoon" title={say('looks.dark')} note={look === 'auto' ? say(dark ? 'quick.onAsPhone' : 'quick.offAsPhone') : dark ? say('wifiMenu.on') : say('wifiMenu.off')} on={dark} page={{ is: 'look' }} run={() => chooseLook(dark ? 'light' : 'dark')} />
}

function Every() {
  const { every, paused } = useMonitor()
  return <Tile icon={paused ? 'pause' : 'refresh'} title={say('quick.readEvery')} note={paused ? say('logView.paused') : every === 1 ? say('quick.second') : say('quick.seconds', { every })} on={!paused} page={{ is: 'monitor' }} run={() => { if (paused) useMonitor.setState({ paused: false }); else setEvery(RATES[(RATES.indexOf(every) + 1) % RATES.length]!) }} />
}

/** Files, the Terminal and the Trash are those of whoever is chosen here. */
function Who() {
  const people = usePeople((s) => s.people)
  const { info, as, switching } = useApp()
  const me = info!.user
  const now = as ?? me
  const all = [...new Set([me, ...(people?.all.filter((p) => p.canSignIn && p.name !== 'root').map((p) => p.name) ?? []), ...(as ? [as] : []), 'root'])]
  if (all.length < 2) return null
  return (
    <div className="who-row" role="radiogroup" aria-label={say('quick.whoUsesAppNow')}>
      {all.map((name) => <button key={name} role="radio" aria-checked={now === name} disabled={!!switching} onClick={() => { buzz(8); void switchUser(name) }}>{switching === name ? <i className="spinner" /> : <Avatar name={name} about={people?.all.find((p) => p.name === name)?.about ?? ''} size={28} />}{name}</button>)}
    </div>
  )
}

interface Note { key: string; icon: IconName; tone: 'warn' | 'bad' | 'accent' | 'good'; title: string; text: string; does: string; run: () => void }
/** What somebody should know. Each of them has one button that leads on. */
export function useNotices(): Note[] {
  const power = useGlance((s) => s.now?.power)
  const heat = useGlance((s) => s.now?.heat ?? null)
  const disk = useGlance((s) => s.now?.disk)
  const list = useServices((s) => s.list?.services)
  const monitor = (page: 'cpu' | 'storage') => () => openMonitor(page)
  const update = useNews()
  const ready = useUpdates((s) => s.step === 'ready')
  const notes: Note[] = []
  if (power?.weakNow || power?.weakBefore) notes.push({ key: 'power', icon: 'warning', tone: power.weakNow ? 'bad' : 'warn', title: say('quick.weakPowerSupply'), text: power.weakNow ? say('quick.givesTooLittleRight') : say('quick.gaveTooLittleSince'), does: say('dockApps.show'), run: monitor('cpu') })
  if (heat !== null && heat >= 78) notes.push({ key: 'heat', icon: 'heat', tone: 'bad', title: `${Math.round(heat)} °C`, text: say('quick.slowsItselfDown80'), does: say('dockApps.show'), run: monitor('cpu') })
  if (disk && disk.used / (disk.used + disk.free) > 0.92) notes.push({ key: 'disk', icon: 'storage', tone: 'warn', title: say('quick.littleRoomLeft'), text: say('quick.percentStorageAreFree', { free: Math.round((disk.free / (disk.used + disk.free)) * 100) }), does: say('quick.look'), run: () => open({ is: 'storage' }) })
  for (const s of list ?? []) {
    if (s.phase === 'failed' || s.phase === 'waiting') notes.push({ key: `bad:${s.name}`, icon: 'heart', tone: 'bad', title: titleOf(s), text: s.message ?? (s.phase === 'failed' ? say('quick.stoppedByItself') : say('quick.startsAgainSoon')), does: say('quick.look'), run: () => open({ is: 'service', name: s.name }) })
    else if (s.changed && s.phase === 'running') notes.push({ key: `old:${s.name}`, icon: 'refresh', tone: 'accent', title: titleOf(s), text: say('quick.runsWithOldSettings'), does: say('power.restart2'), run: () => void change(s, 'restart') })
  }
  if (update) notes.push({ key: 'update', icon: 'download', tone: 'accent', title: say('updateCard.piRemoteOut', { version: update.version }), text: ready ? say('quick.hereWaitsYes') : say('quick.newVersionApp'), does: say('dockApps.show'), run: () => open({ is: 'updates' }) })
  return notes
}
function Notices() {
  const notes = useNotices()
  return (
    <section>
      <h3>{say('quick.notices')}<small>{notes.length ? notes.length : ''}</small></h3>
      <div className="card notices">
        {notes.map((n) => <div key={n.key} className={`notice ${n.tone}`}><span><Icon name={n.icon} size={21} /></span><p><b>{n.title}</b><small>{n.text}</small></p><button onClick={() => { buzz(6); n.run() }}>{n.does}</button></div>)}
        {!notes.length && <div className="notice good"><span><Icon name="check" size={21} /></span><p><b>{say('quick.nothingDo')}</b><small>{say('quick.allWellDevice')}</small></p></div>}
      </div>
    </section>
  )
}
