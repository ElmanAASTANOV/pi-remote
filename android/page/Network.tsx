/** The Wi-Fi of the device, and how it gets to the internet. */
import { useEffect, useState } from 'react'
import { dates, digits, say } from '../../src/language'
import { toSshError } from '../../src/backend'
import { maskOf, readAddress, type ByHand } from '../../src/probe/address'
import type { NetworkCard } from '../../src/probe/read'
import type { Lock, Network, SavedNetwork, WifiDetails } from '../../src/probe/wifi'
import { useApp } from '../../src/store'
import { Icon, WifiIcon, type IconName } from '../../src/ui/icons'
import { usualTime, useWaiting } from '../../src/waiting'
import { aboutNearby, changeNetwork, changeSaved, loadWifi, needsTry, otherNetwork, readPassword, saveNetwork, saveOnlyPassword, showNetwork, turnOn, useWifi, type Asking } from '../../src/wifi'
import { askToForgetWifi, askToTurnWifiOff, chooseNetwork, joinSaved } from './careful'
import { openMonitor } from './nav'
import { Badge, Bar, Chips, copy, Facts, Field, FormSheet, Group, IconButton, PasswordField, Row, Scroll, Sheet, showActions, Spinner, SwitchRow, TextButton, type Tint } from './parts'

const DAY = dates({ day: 'numeric', month: 'short', year: 'numeric' })
const day = (at: number) => DAY.format(at)
const word = (signal: number) => (signal >= 70 ? say('network.veryGood') : signal >= 50 ? say('network.good') : signal >= 30 ? say('network.fair') : say('network.weak'))
const CARDS: Record<NetworkCard['kind'], [string, IconName, Tint]> = { wifi: [say('network.wiFi'), 'wifi', 'blue'], cable: [say('network.cable'), 'cable', 'green'], other: [say('network.virtual'), 'network', 'slate'] }

export function NetworkPage() {
  const network = useApp((s) => s.info!.network)
  const { wifi, busy, problem, search, joining, details } = useWifi()
  const card = network?.cards.find((c) => c.kind === 'wifi')
  const hasWifi = !!network?.wifi || !!card
  useEffect(() => { if (hasWifi) void loadWifi() }, [hasWifi])
  if (!network) return <><Bar title={say('find.wiFiNetwork')} /><p className="problem inset">{say('network.deviceSaysNothingAbout')}</p></>
  // Until the device answers, show what the app knew when it connected.
  const now = wifi ? wifi.active : network.wifi
  const active = wifi?.active
  const about = aboutNearby({ wifi, search, busy })
  const inUse = wifi?.saved.find((s) => s.id === wifi.activeId)
  const live = inUse && details[inUse.id]?.live
  const others = network.cards.filter((c) => c !== card)
  const saved = new Set(wifi?.saved.map((s) => s.name))
  return (
    <>
      <Bar title={say('find.wiFiNetwork')}><IconButton icon="gauge" label={say('network.showTraffic')} onClick={() => openMonitor('network')} /></Bar>
      <Scroll onRefresh={() => (hasWifi ? loadWifi(true) : Promise.resolve())}>
        {problem && <p className="problem" role="alert">{problem}</p>}
        {hasWifi && (
          <section className={now ? 'hero blue' : 'hero none'}>
            <Waves signal={joining ? 0 : (now?.signal ?? 0)} busy={joining !== null} />
            <h2>{joining ? say('wifiMenu.joining', { joining }) : (now?.name ?? (wifi && !wifi.on ? say('wifi.wiFiOff') : say('network.notConnected')))}</h2>
            {joining ? <p>{say('network.deviceMayBeOut')}</p>
              : now ? <p>{say('network.signal', { signal: word(now.signal), signal2: now.signal })}</p>
                : wifi && !wifi.on ? <button className="strong" onClick={() => void turnOn()}>{say('wifi.turnWiFi')}</button> : <p>{say('wifi.chooseNetworkBelow')}</p>}
            {active && !joining && <p className="tags">{[active.security || say('network.openOthersCanRead'), active.band, active.channel > 0 && say('wifi.channel', { channel: active.channel }), active.rate].filter(Boolean).map((t) => <span key={String(t)}>{t}</span>)}</p>}
            {inUse && !joining && <button className="soft" onClick={() => showNetwork('details', inUse)}><Icon name="lock" size={20} />{say('network.passwordSettings')}</button>}
          </section>
        )}
        {wifi?.known && wifi.on && !joining && <div className="card list after-map"><SwitchRow title={say('network.wiFi')} note={say('wifiMenu.on')} on onChange={() => void askToTurnWifiOff()} /></div>}
        {wifi && !wifi.known && <p className="strip"><Icon name="warning" size={20} />{say('wifi.deviceDoesNotUse')}</p>}
        {hasWifi && !wifi && busy && <Spinner text={say('wifi.readingNetworksAroundDevice')} />}
        {wifi?.known && (
          <>
            <Group title={say('network.inReach')} action={<TextButton busy={busy === 'scanning'} disabled={busy !== null} onClick={() => void loadWifi(true)}>{say('bar.search')}</TextButton>}>
              <div className="card list">
                {wifi.nearby.map((n) => <Near key={n.name} network={n} saved={saved.has(n.name)} joining={joining === n.name} off={joining !== null} />)}
                {about && <Row title={about.title} note={about.note} />}
              </div>
            </Group>
            <Group title={say('wifi.savedDevice')} action={<TextButton onClick={() => otherNetwork(false)}>{say('backup.add')}</TextButton>}>
              <div className="card list">
                {wifi.saved.map((n) => <Saved key={n.id} network={n} active={n.id === wifi.activeId} off={joining !== null} />)}
                {!wifi.saved.length && <Row title={say('https.noneYet')} note={say('network.canAddOneBefore')} />}
              </div>
            </Group>
          </>
        )}
        <Way router={network.router} by={network.cards.find((c) => c.up && c.ipv4.length > 0 && c.kind !== 'other')?.kind} />
        {others.map((c) => {
          const [name, icon, tint] = CARDS[c.kind]
          return (
            <Group key={c.name} title={name}>
              <div className="card"><Row lead={<Badge icon={icon} tint={tint} />} title={c.name} note={c.up ? say('network.connected') : say('network.notConnected')} /></div>
              {(c.ipv4.length > 0 || c.mac) && <Facts facts={[...c.ipv4.map((a) => [say('devicePicker.address'), a, true] as [string, string, boolean]), ...c.ipv6.map((a) => [say('network.ipv6'), a, true] as [string, string, boolean]), [say('hardware.hardware'), c.mac, true]]} />}
            </Group>
          )
        })}
        <Group title={say('web.addresses')}>
          <Facts facts={[
            ...(card ? [[say('wifi.ipAddress'), live?.address ?? card.ipv4[0], true], ...card.ipv6.map((a) => [say('network.ipv6'), a, true]), [say('hardware.hardware'), card.mac, true]] as [string, string, boolean][] : []),
            [say('network.router'), network.router, true], ...network.dns.map((d, i) => [i ? say('network.otherDnsServer') : say('network.dnsServer'), d, true] as [string, string, boolean]),
          ]} />
        </Group>
      </Scroll>
    </>
  )
}

/** The signal as large bows. While the device joins a network, they light up one after the other. */
function Waves({ signal, busy }: { signal: number; busy: boolean }) {
  return (
    <svg className={busy ? 'waves busy' : 'waves'} viewBox="0 0 120 92" aria-hidden="true">
      {[1, 30, 50, 70].map((from, i) => i === 0
        ? <circle key={i} cx="60" cy="80" r="7" className={signal >= from ? 'on' : ''} />
        : <path key={i} d={`M${60 - 18.8 * i} ${80 - 14.4 * i} A${22 * i + 4} ${22 * i + 4} 0 0 1 ${60 + 18.8 * i} ${80 - 14.4 * i}`} className={signal >= from ? 'on' : ''} />)}
    </svg>
  )
}

function Way({ router, by }: { router: string | null; by?: NetworkCard['kind'] }) {
  const host = useApp((s) => s.info!.host)
  const usual = usualTime(useWaiting((s) => s.answers))
  const nodes: [IconName, string, string, boolean][] = [
    ['phone', say('bluetooth.phone'), '', true],
    ['board', host, usual === null ? '' : usual < 1000 ? `${Math.max(1, Math.round(usual))} ms` : `${digits(usual / 1000, 1)} s`, true],
    ['router', say('network.router'), by ? CARDS[by][0] : '', !!router],
    ['network', say('network.internet'), '', !!router],
  ]
  return (
    <Group title={say('network.wayInternet')}>
      <ol className="way card">
        {nodes.map(([icon, name, wire, on], i) => (
          <li key={i} className={on ? 'on' : ''}>{i > 0 && <span className="wire" aria-hidden="true">{wire && <small>{wire}</small>}<i /></span>}<span className="way-sign"><Icon name={icon} size={24} /></span><b>{name}</b></li>
        ))}
      </ol>
    </Group>
  )
}

function Near({ network: n, saved, joining, off }: { network: Network; saved: boolean; joining: boolean; off: boolean }) {
  const ask = () => showActions({ title: n.name, note: [n.security || say('network.openAll'), n.band, `${n.signal}%`].filter(Boolean).join(', '), items: [
    { label: say('network.joinIt'), icon: 'wifi', run: () => chooseNetwork(n.name, n.security) },
    ...(saved ? [] : [{ label: say('network.onlySave'), note: say('network.deviceCanJoinLater'), icon: 'download' as const, run: () => chooseNetwork(n.name, n.security, false) }]),
  ] })
  return (
    <button className="row" disabled={off && !joining} onClick={() => (saved ? chooseNetwork(n.name, n.security) : ask())}>
      <span className="row-sign"><WifiIcon signal={n.signal} size={22} /></span>
      <span className="row-text"><b>{n.name}</b><small>{[n.security || say('network.openAll'), n.band].filter(Boolean).join(', ')}</small></span>
      {joining ? <i className="spinner" /> : saved ? <span className="tag">{say('editor.saved')}</span> : n.security ? <Icon name="lock" size={18} /> : null}
    </button>
  )
}

function Saved({ network: n, active, off }: { network: SavedNetwork; active: boolean; off: boolean }) {
  const more = () => showActions({ title: n.name, note: active ? say('network.inUse') : n.lastUsed ? say('network.lastUsed', { lastUsed: day(n.lastUsed) }) : say('network.neverUsed'), items: [
    ...(active ? [] : [{ label: say('network.joinIt'), icon: 'wifi' as const, disabled: off, run: () => joinSaved(n) }]),
    { label: say('network.passwordSettings'), icon: 'lock', run: () => showNetwork('details', n) },
    { label: say('store.change'), icon: 'edit', disabled: off, run: () => showNetwork('change', n) },
    { label: n.auto ? say('network.stopJoiningByItself') : say('network.joinByItself'), icon: 'refresh', run: () => void changeSaved(n, n.auto ? 'manual' : 'auto') },
    null,
    { label: say('bluetooth.forget2'), icon: 'trash', bad: true, disabled: off, run: () => askToForgetWifi(n) },
  ] })
  return (
    <button className="row" onClick={more}>
      <span className={active ? 'row-sign on' : 'row-sign'}><Icon name={active ? 'check' : 'wifi'} size={21} /></span>
      <span className="row-text"><b>{n.name}</b><small>{[active ? say('network.inUse') : n.lastUsed ? say('network.lastUsed', { lastUsed: day(n.lastUsed) }) : say('network.neverUsed'), !n.auto && say('network.notByItself')].filter(Boolean).join(', ')}</small></span>
      <span className="next"><Icon name="dots" size={20} /></span>
    </button>
  )
}

// ---- its sheets. They lie over any page, since the device may ask for a password after you left this one.

const LOCKS: Record<Lock, string> = { open: say('wifiFacts.noneOpenAll'), password: say('wifiFacts.passwordWpa2OrWpa3'), wpa3: say('wifiFacts.passwordOnlyWpa3'), company: say('wifiFacts.userNamePassword'), wep: say('wifiFacts.wepNotSafe') }
const close = () => useWifi.setState({ asking: null })
type Of<W extends Asking['what']> = Extract<Asking, { what: W }>

export function WifiSheets() {
  const asking = useWifi((s) => s.asking)
  const details = useWifi((s) => (asking && 'id' in asking ? s.details[asking.id] : undefined))
  if (!asking) return null
  if (asking.what === 'new') return <New key={asking.name} asking={asking} />
  if (asking.what === 'password') return <Again key={asking.id} asking={asking} />
  if (!details) return <Sheet label={asking.name} onClose={close}><Spinner text={say('wifi.readingSettings')} /></Sheet>
  return asking.what === 'details' ? <Details id={asking.id} details={details} /> : <Change key={asking.id} id={asking.id} details={details} />
}

const tooShort = (password: string) => (password.length < 8 ? say('network.wiFiPasswordHas') : null)

function Again({ asking: { id, name, problem } }: { asking: Of<'password'> }) {
  const [text, setText] = useState('')
  return (
    <FormSheet title={say('wifi.passwordFor', { name })} button={say('network.join')} other={say('vpn.onlySave')} start={problem} onClose={close} run={(b) => tooShort(text) ?? saveOnlyPassword(id, name, text, b === 'main')}>
      <PasswordField value={text} onChange={setText} focus />
    </FormSheet>
  )
}

interface Settings { auto: boolean; hidden: boolean; priority: number; manual: boolean; address: string; mask: string; router: string; dns: string }
const settingsOf = (d: Partial<Pick<WifiDetails, 'auto' | 'hidden' | 'priority' | 'byHand' | 'live'>>): Settings => {
  const [address, size] = d.byHand?.address.split('/') ?? []
  return {
    auto: d.auto ?? true, hidden: d.hidden ?? false, priority: d.priority ?? 0, manual: !!d.byHand,
    address: address ?? d.live?.address ?? '', mask: size ? maskOf(Number(size)) : (d.live?.mask ?? '255.255.255.0'), router: d.byHand?.router ?? d.live?.router ?? '', dns: (d.byHand?.dns ?? d.live?.dns ?? []).join(', '),
  }
}
const addressOf = (v: Settings): ByHand | string | null => (v.manual ? readAddress(v) : null)

function MoreSettings({ v, set }: { v: Settings; set: (part: Partial<Settings>) => void }) {
  return (
    <>
      <div className="card list">
        <SwitchRow title={say('wifi.joinByItself')} note={say('network.wheneverReach')} on={v.auto} onChange={(auto) => set({ auto })} />
        <SwitchRow title={say('wifi.hiddenNetwork')} note={say('network.doesNotShowName')} on={v.hidden} onChange={(hidden) => set({ hidden })} />
        <SwitchRow title={say('network.addressByHand')} note={v.manual ? say('network.chooseBelow') : say('network.routerGivesOne')} on={v.manual} onChange={(manual) => set({ manual })} />
      </div>
      <div><p className="label">{say('network.ifSeveralAreReach')}</p>
        <Chips label={say('wifi.order')} value={String(v.priority)} onChange={(p) => set({ priority: Number(p) })} options={[{ value: '10', name: say('wifiFacts.beforeOthers') }, { value: '0', name: say('textSize.normal') }, { value: '-10', name: say('wifiFacts.afterOthers') }, ...([10, 0, -10].includes(v.priority) ? [] : [{ value: String(v.priority), name: say('network.number', { priority: v.priority }) }])]} />
      </div>
      {v.manual && (
        <>
          <Field label={say('devicePicker.address')} value={v.address} onChange={(address) => set({ address })} hint="192.168.1.50" kind="decimal" />
          <Field label={say('wifi.subnetMask')} value={v.mask} onChange={(mask) => set({ mask })} kind="decimal" />
          <Field label={say('network.router')} value={v.router} onChange={(router) => set({ router })} hint="192.168.1.1" kind="decimal" />
          <Field label={say('wifi.dnsServers')} value={v.dns} onChange={(dns) => set({ dns })} hint={say('wifi.theRouter')} />
        </>
      )}
    </>
  )
}

function New({ asking }: { asking: Of<'new'> }) {
  const { known, join } = asking
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [kind, setKind] = useState<'wpa2' | 'wpa3' | 'open'>(known?.open ? 'open' : known?.onlyWpa3 ? 'wpa3' : 'wpa2')
  const [more, setMore] = useState(false)
  const [v, setV] = useState(() => settingsOf({ hidden: !known && join }))
  const title = known ? asking.name : name.trim()
  return (
    <FormSheet title={known ? `${join ? say('network.join') : say('shop.setUp')} ${asking.name}` : say('wifi.newNetwork')} button={join ? say('network.join') : say('site.save')} other={join ? say('vpn.onlySave') : say('wifi.saveJoin')} onClose={close}
      text={kind === 'open' ? say('wifi.withoutPasswordOthersReach') : join ? say('network.ifPhoneCantReach') : say('network.deviceKeepsTheseSettings')}
      run={(b) => {
        const byHand = addressOf(v)
        const wrong = !title ? say('network.typeNameNetwork') : new TextEncoder().encode(title).length > 32 ? say('network.nameNetworkHas32') : kind === 'open' ? null : tooShort(password)
        if (wrong || typeof byHand === 'string') return wrong ?? (byHand as string)
        return saveNetwork({ name: title, password: kind === 'open' ? '' : password, onlyWpa3: kind === 'wpa3', hidden: v.hidden, auto: v.auto, priority: v.priority, byHand }, (b === 'main') === join)
      }}>
      {!known && <Field label={say('bluetooth.name')} value={name} onChange={setName} focus />}
      {!known && <Chips label={say('wifi.security')} value={kind} onChange={setKind} options={[{ value: 'wpa2', name: say('wifi.wpa2OrWpa3') }, { value: 'wpa3', name: say('wifi.onlyWpa3') }, { value: 'open', name: say('network.none2') }]} />}
      {kind !== 'open' && <PasswordField value={password} onChange={setPassword} focus={!!known} />}
      <button type="button" className={more ? 'text-button unfold open' : 'text-button unfold'} aria-expanded={more} onClick={() => setMore(!more)}><Icon name="chevron" size={18} />{say('wifi.moreSettings')}</button>
      {more && <MoreSettings v={v} set={(part) => setV({ ...v, ...part })} />}
    </FormSheet>
  )
}

function Change({ id, details }: { id: string; details: WifiDetails }) {
  const [v, setV] = useState(() => settingsOf(details))
  const [password, setPassword] = useState('')
  const [goBack, setGoBack] = useState(true)
  const byHand = addressOf(v)
  const edit = typeof byHand === 'string' ? null : { password: password || null, auto: v.auto, hidden: v.hidden, priority: v.priority, byHand }
  return (
    <FormSheet title={say('serviceForm.change', { name: details.name })} button={say('site.save')} onClose={close} run={() => (password && tooShort(password)) || (edit ? changeNetwork(id, details, edit, !goBack) : (byHand as string))}>
      {(details.lock === 'password' || details.lock === 'wpa3') && <PasswordField value={password} onChange={setPassword} hint={say('wifi.asItIs')} />}
      <MoreSettings v={v} set={(part) => setV({ ...v, ...part })} />
      {edit && needsTry(details, edit) && <div className="card list"><SwitchRow title={say('network.goBackIfFails')} note={say('network.deviceJoinsAnewHas')} on={goBack} onChange={setGoBack} /></div>}
    </FormSheet>
  )
}

function Details({ id, details: d }: { id: string; details: WifiDetails }) {
  const { wifi } = useWifi()
  const { live, byHand } = d
  const radio = live ? wifi?.active : null
  const saved = wifi?.saved.find((s) => s.id === id) ?? { id, name: d.name, label: null, auto: d.auto, lastUsed: d.lastUsed }
  return (
    <Sheet label={d.name} onClose={close}>
      <div className="sheet-form">
        <h2>{d.name}</h2>
        {d.lock !== 'open' && <Secret id={id} />}
        <Facts facts={[
          [say('wifi.security'), LOCKS[d.lock]], [say('vpn.userName'), d.user, true], [say('wifiFacts.joinsByItself'), d.auto ? say('wifiFacts.yes') : say('bluetooth.no')], [say('wifiFacts.hidden'), d.hidden && say('wifiFacts.yes')], [say('wifiFacts.lastUsed'), live ? say('wifiFacts.now') : d.lastUsed ? day(d.lastUsed) : say('ssh.never')], [say('wifiFacts.savedAs'), d.label !== d.name && d.label],
          ...(radio ? [[say('bluetooth.signal'), `${radio.signal}%`], [say('wifiFacts.band'), radio.channel > 0 ? say('network.bandChannel', { band: radio.band, channel: radio.channel }) : radio.band], [say('wifiFacts.topSpeed'), radio.rate], [say('wifiFacts.routersRadio'), radio.station, true]] as [string, string, boolean?][] : []),
          [say('devicePicker.address'), byHand ? say('network.setByHand') : say('wifi.fromRouter')], [say('wifi.ipAddress'), live?.address ?? byHand?.address.split('/')[0], true], [say('wifi.subnetMask'), live?.mask ?? (byHand && maskOf(Number(byHand.address.split('/')[1]))), true],
          [say('network.router'), live?.router ?? byHand?.router, true], ...(live?.dns ?? byHand?.dns ?? []).map((a, i) => [i ? say('network.otherDnsServer') : say('network.dnsServer'), a, true] as [string, string, boolean]), [say('hardware.hardware'), live?.hardware, true],
        ]} />
        <div className="answers"><button className="harm" onClick={() => { close(); askToForgetWifi(saved) }}>{say('bluetooth.forget2')}</button><button className="strong" onClick={() => showNetwork('change', saved)}>{say('store.change')}</button></div>
      </div>
    </Sheet>
  )
}

/** Dots, until somebody asks. Then the device is asked, and the answer goes away again after a minute. */
function Secret({ id }: { id: string }) {
  const [password, setPassword] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  useEffect(() => {
    if (password === null) return
    const timer = setTimeout(() => setPassword(null), 60_000)
    return () => clearTimeout(timer)
  }, [password])
  async function show() {
    setBusy(true)
    setNote(null)
    try {
      const text = await readPassword(id)
      setPassword(text || null)
      setNote(!text ? say('network.deviceHasNoPassword') : /^[0-9a-f]{64}$/i.test(text) ? say('network.deviceKeepsOnlyKey') : null)
    } catch (e) {
      const { kind, message } = toSshError(e)
      if (kind !== 'stopped') setNote(message)
    }
    setBusy(false)
  }
  return (
    <div className="card secret">
      <Icon name="lock" size={22} /><span><small>{say('devicePicker.password')}</small><code>{password ?? '••••••••••'}</code></span>
      {busy ? <i className="spinner" /> : password === null ? <TextButton onClick={() => void show()}>{say('dockApps.show')}</TextButton> : <><IconButton icon="copy" label={say('network.copyPassword')} onClick={() => copy(password, say('network.passwordCopied'))} /><TextButton onClick={() => setPassword(null)}>{say('network.hide')}</TextButton></>}
      {note && <small role="status">{note}</small>}
    </div>
  )
}
