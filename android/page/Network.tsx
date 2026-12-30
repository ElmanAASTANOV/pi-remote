/** The Wi-Fi of the device, and how it gets to the internet. */
import { useEffect, useState } from 'react'
import { toSshError } from '../../src/backend'
import { useMonitor } from '../../src/monitor'
import { maskOf, readAddress, type ByHand } from '../../src/probe/address'
import type { NetworkCard } from '../../src/probe/read'
import type { Lock, Network, SavedNetwork, WifiDetails } from '../../src/probe/wifi'
import { useApp } from '../../src/store'
import { Icon, WifiIcon, type IconName } from '../../src/ui/icons'
import { usualTime, useWaiting } from '../../src/waiting'
import { aboutNearby, changeNetwork, changeSaved, loadWifi, needsTry, otherNetwork, readPassword, saveNetwork, saveOnlyPassword, showNetwork, turnOn, useWifi, type Asking } from '../../src/wifi'
import { askToForgetWifi, askToTurnWifiOff, chooseNetwork, joinSaved } from './careful'
import { open } from './nav'
import { Badge, Bar, Chips, copy, Facts, Field, FormSheet, Group, IconButton, PasswordField, Row, Scroll, Sheet, showActions, Spinner, SwitchRow, TextButton, type Tint } from './parts'

const day = (at: number) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(at)
const word = (signal: number) => (signal >= 70 ? 'Very good' : signal >= 50 ? 'Good' : signal >= 30 ? 'Fair' : 'Weak')
const CARDS: Record<NetworkCard['kind'], [string, IconName, Tint]> = { wifi: ['Wi-Fi', 'wifi', 'blue'], cable: ['Cable', 'cable', 'green'], other: ['Virtual', 'network', 'slate'] }

export function NetworkPage() {
  const network = useApp((s) => s.info!.network)
  const { wifi, busy, problem, search, joining, details } = useWifi()
  const card = network?.cards.find((c) => c.kind === 'wifi')
  const hasWifi = !!network?.wifi || !!card
  useEffect(() => { if (hasWifi) void loadWifi() }, [hasWifi])
  if (!network) return <><Bar title="Wi-Fi and network" /><p className="problem inset">The device says nothing about its network.</p></>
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
      <Bar title="Wi-Fi and network"><IconButton icon="gauge" label="Show traffic" onClick={() => { useMonitor.setState({ page: 'network', log: null }); open({ is: 'monitor' }) }} /></Bar>
      <Scroll onRefresh={() => (hasWifi ? loadWifi(true) : Promise.resolve())}>
        {problem && <p className="problem" role="alert">{problem}</p>}
        {hasWifi && (
          <section className={now ? 'hero blue' : 'hero none'}>
            <Waves signal={joining ? 0 : (now?.signal ?? 0)} busy={joining !== null} />
            <h2>{joining ? `Joining ${joining}…` : (now?.name ?? (wifi && !wifi.on ? 'Wi-Fi is off' : 'Not connected'))}</h2>
            {joining ? <p>The device may be out of reach for a moment. If this phone can't find it again, it goes back.</p>
              : now ? <p>{word(now.signal)} signal, {now.signal}%</p>
                : wifi && !wifi.on ? <button className="strong" onClick={() => void turnOn()}>Turn Wi-Fi on</button> : <p>Choose a network below.</p>}
            {active && !joining && <p className="tags">{[active.security || 'Open, others can read along', active.band, active.channel > 0 && `Channel ${active.channel}`, active.rate].filter(Boolean).map((t) => <span key={String(t)}>{t}</span>)}</p>}
            {inUse && !joining && <button className="soft" onClick={() => showNetwork('details', inUse)}><Icon name="lock" size={20} />Password and settings</button>}
          </section>
        )}
        {wifi?.known && wifi.on && !joining && <div className="card list after-map"><SwitchRow title="Wi-Fi" note="On" on onChange={() => void askToTurnWifiOff()} /></div>}
        {wifi && !wifi.known && <p className="strip"><Icon name="warning" size={20} />This device does not use NetworkManager, so the app can't list or change its networks.</p>}
        {hasWifi && !wifi && busy && <Spinner text="Reading the networks around the device…" />}
        {wifi?.known && (
          <>
            <Group title="In reach" action={<TextButton busy={busy === 'scanning'} disabled={busy !== null} onClick={() => void loadWifi(true)}>Search</TextButton>}>
              <div className="card list">
                {wifi.nearby.map((n) => <Near key={n.name} network={n} saved={saved.has(n.name)} joining={joining === n.name} off={joining !== null} />)}
                {about && <Row title={about.title} note={about.note} />}
              </div>
            </Group>
            <Group title="Saved on the device" action={<TextButton onClick={() => otherNetwork(false)}>Add</TextButton>}>
              <div className="card list">
                {wifi.saved.map((n) => <Saved key={n.id} network={n} active={n.id === wifi.activeId} off={joining !== null} />)}
                {!wifi.saved.length && <Row title="None yet" note="You can add one before it is in reach." />}
              </div>
            </Group>
          </>
        )}
        <Way router={network.router} by={network.cards.find((c) => c.up && c.ipv4.length > 0 && c.kind !== 'other')?.kind} />
        {others.map((c) => {
          const [name, icon, tint] = CARDS[c.kind]
          return (
            <Group key={c.name} title={name}>
              <div className="card"><Row lead={<Badge icon={icon} tint={tint} />} title={c.name} note={c.up ? 'Connected' : 'Not connected'} /></div>
              {(c.ipv4.length > 0 || c.mac) && <Facts facts={[...c.ipv4.map((a) => ['Address', a, true] as [string, string, boolean]), ...c.ipv6.map((a) => ['IPv6', a, true] as [string, string, boolean]), ['Hardware', c.mac, true]]} />}
            </Group>
          )
        })}
        <Group title="Addresses">
          <Facts facts={[
            ...(card ? [['IP address', live?.address ?? card.ipv4[0], true], ...card.ipv6.map((a) => ['IPv6', a, true]), ['Hardware', card.mac, true]] as [string, string, boolean][] : []),
            ['Router', network.router, true], ...network.dns.map((d, i) => [i ? 'Other DNS server' : 'DNS server', d, true] as [string, string, boolean]),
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
    ['phone', 'Phone', '', true],
    ['board', host, usual === null ? '' : usual < 1000 ? `${Math.max(1, Math.round(usual))} ms` : `${(usual / 1000).toFixed(1)} s`, true],
    ['router', 'Router', by ? CARDS[by][0] : '', !!router],
    ['network', 'Internet', '', !!router],
  ]
  return (
    <Group title="The way to the internet">
      <ol className="way card">
        {nodes.map(([icon, name, wire, on], i) => (
          <li key={i} className={on ? 'on' : ''}>{i > 0 && <span className="wire" aria-hidden="true">{wire && <small>{wire}</small>}<i /></span>}<span className="way-sign"><Icon name={icon} size={24} /></span><b>{name}</b></li>
        ))}
      </ol>
    </Group>
  )
}

function Near({ network: n, saved, joining, off }: { network: Network; saved: boolean; joining: boolean; off: boolean }) {
  const ask = () => showActions({ title: n.name, note: [n.security || 'Open to all', n.band, `${n.signal}%`].filter(Boolean).join(', '), items: [
    { label: 'Join it', icon: 'wifi', run: () => chooseNetwork(n.name, n.security) },
    ...(saved ? [] : [{ label: 'Only save it', note: 'The device can join it later', icon: 'download' as const, run: () => chooseNetwork(n.name, n.security, false) }]),
  ] })
  return (
    <button className="row" disabled={off && !joining} onClick={() => (saved ? chooseNetwork(n.name, n.security) : ask())}>
      <span className="row-sign"><WifiIcon signal={n.signal} size={22} /></span>
      <span className="row-text"><b>{n.name}</b><small>{[n.security || 'Open to all', n.band].filter(Boolean).join(', ')}</small></span>
      {joining ? <i className="spinner" /> : saved ? <span className="tag">Saved</span> : n.security ? <Icon name="lock" size={18} /> : null}
    </button>
  )
}

function Saved({ network: n, active, off }: { network: SavedNetwork; active: boolean; off: boolean }) {
  const more = () => showActions({ title: n.name, note: active ? 'In use' : n.lastUsed ? `Last used ${day(n.lastUsed)}` : 'Never used', items: [
    ...(active ? [] : [{ label: 'Join it', icon: 'wifi' as const, disabled: off, run: () => joinSaved(n) }]),
    { label: 'Password and settings', icon: 'lock', run: () => showNetwork('details', n) },
    { label: 'Change', icon: 'edit', disabled: off, run: () => showNetwork('change', n) },
    { label: n.auto ? 'Stop joining it by itself' : 'Join it by itself', icon: 'refresh', run: () => void changeSaved(n, n.auto ? 'manual' : 'auto') },
    null,
    { label: 'Forget', icon: 'trash', bad: true, disabled: off, run: () => askToForgetWifi(n) },
  ] })
  return (
    <button className="row" onClick={more}>
      <span className={active ? 'row-sign on' : 'row-sign'}><Icon name={active ? 'check' : 'wifi'} size={21} /></span>
      <span className="row-text"><b>{n.name}</b><small>{[active ? 'In use' : n.lastUsed ? `Last used ${day(n.lastUsed)}` : 'Never used', !n.auto && 'not by itself'].filter(Boolean).join(', ')}</small></span>
      <span className="next"><Icon name="dots" size={20} /></span>
    </button>
  )
}

// ---- its sheets. They lie over any page, since the device may ask for a password after you left this one.

const LOCKS: Record<Lock, string> = { open: 'None, open to all', password: 'Password, WPA2 or WPA3', wpa3: 'Password, only WPA3', company: 'User name and password', wep: 'WEP, not safe' }
const close = () => useWifi.setState({ asking: null })
type Of<W extends Asking['what']> = Extract<Asking, { what: W }>

export function WifiSheets() {
  const asking = useWifi((s) => s.asking)
  const details = useWifi((s) => (asking && 'id' in asking ? s.details[asking.id] : undefined))
  if (!asking) return null
  if (asking.what === 'new') return <New key={asking.name} asking={asking} />
  if (asking.what === 'password') return <Again key={asking.id} asking={asking} />
  if (!details) return <Sheet label={asking.name} onClose={close}><Spinner text="Reading its settings…" /></Sheet>
  return asking.what === 'details' ? <Details id={asking.id} details={details} /> : <Change key={asking.id} id={asking.id} details={details} />
}

const tooShort = (password: string) => (password.length < 8 ? 'A Wi-Fi password has at least 8 characters.' : null)

function Again({ asking: { id, name, problem } }: { asking: Of<'password'> }) {
  const [text, setText] = useState('')
  return (
    <FormSheet title={`Password for ${name}`} button="Join" other="Only save" start={problem} onClose={close} run={(b) => tooShort(text) ?? saveOnlyPassword(id, name, text, b === 'main')}>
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
        <SwitchRow title="Join by itself" note="Whenever it is in reach" on={v.auto} onChange={(auto) => set({ auto })} />
        <SwitchRow title="Hidden network" note="It does not show its name" on={v.hidden} onChange={(hidden) => set({ hidden })} />
        <SwitchRow title="Address by hand" note={v.manual ? 'You choose it below' : 'The router gives one'} on={v.manual} onChange={(manual) => set({ manual })} />
      </div>
      <div><p className="label">If several are in reach</p>
        <Chips label="Order" value={String(v.priority)} onChange={(p) => set({ priority: Number(p) })} options={[{ value: '10', name: 'Before others' }, { value: '0', name: 'Normal' }, { value: '-10', name: 'After others' }, ...([10, 0, -10].includes(v.priority) ? [] : [{ value: String(v.priority), name: `Number ${v.priority}` }])]} />
      </div>
      {v.manual && (
        <>
          <Field label="Address" value={v.address} onChange={(address) => set({ address })} hint="192.168.1.50" kind="decimal" />
          <Field label="Subnet mask" value={v.mask} onChange={(mask) => set({ mask })} kind="decimal" />
          <Field label="Router" value={v.router} onChange={(router) => set({ router })} hint="192.168.1.1" kind="decimal" />
          <Field label="DNS servers" value={v.dns} onChange={(dns) => set({ dns })} hint="The router" />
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
    <FormSheet title={known ? `${join ? 'Join' : 'Set up'} ${asking.name}` : 'New network'} button={join ? 'Join' : 'Save'} other={join ? 'Only save' : 'Save and join'} onClose={close}
      text={kind === 'open' ? 'Without a password, others in reach can read what the device sends.' : join ? "If this phone can't reach the device on the new network within a minute, the device goes back by itself." : 'The device keeps these settings and joins as soon as the network is in reach.'}
      run={(b) => {
        const byHand = addressOf(v)
        const wrong = !title ? 'Type the name of the network.' : new TextEncoder().encode(title).length > 32 ? 'The name of a network has 32 characters at most.' : kind === 'open' ? null : tooShort(password)
        if (wrong || typeof byHand === 'string') return wrong ?? (byHand as string)
        return saveNetwork({ name: title, password: kind === 'open' ? '' : password, onlyWpa3: kind === 'wpa3', hidden: v.hidden, auto: v.auto, priority: v.priority, byHand }, (b === 'main') === join)
      }}>
      {!known && <Field label="Name" value={name} onChange={setName} focus />}
      {!known && <Chips label="Security" value={kind} onChange={setKind} options={[{ value: 'wpa2', name: 'WPA2 or WPA3' }, { value: 'wpa3', name: 'Only WPA3' }, { value: 'open', name: 'None' }]} />}
      {kind !== 'open' && <PasswordField value={password} onChange={setPassword} focus={!!known} />}
      <button type="button" className={more ? 'text-button unfold open' : 'text-button unfold'} aria-expanded={more} onClick={() => setMore(!more)}><Icon name="chevron" size={18} />More settings</button>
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
    <FormSheet title={`Change ${details.name}`} button="Save" onClose={close} run={() => (password && tooShort(password)) || (edit ? changeNetwork(id, details, edit, !goBack) : (byHand as string))}>
      {(details.lock === 'password' || details.lock === 'wpa3') && <PasswordField value={password} onChange={setPassword} hint="As it is" />}
      <MoreSettings v={v} set={(part) => setV({ ...v, ...part })} />
      {edit && needsTry(details, edit) && <div className="card list"><SwitchRow title="Go back if it fails" note="The device joins anew and has a minute to answer" on={goBack} onChange={setGoBack} /></div>}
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
          ['Security', LOCKS[d.lock]], ['User name', d.user, true], ['Joins by itself', d.auto ? 'Yes' : 'No'], ['Hidden', d.hidden && 'Yes'], ['Last used', live ? 'Now' : d.lastUsed ? day(d.lastUsed) : 'Never'], ['Saved as', d.label !== d.name && d.label],
          ...(radio ? [['Signal', `${radio.signal}%`], ['Band', `${radio.band}${radio.channel > 0 ? `, channel ${radio.channel}` : ''}`], ['Top speed', radio.rate], ["Router's radio", radio.station, true]] as [string, string, boolean?][] : []),
          ['Address', byHand ? 'Set by hand' : 'From the router'], ['IP address', live?.address ?? byHand?.address.split('/')[0], true], ['Subnet mask', live?.mask ?? (byHand && maskOf(Number(byHand.address.split('/')[1]))), true],
          ['Router', live?.router ?? byHand?.router, true], ...(live?.dns ?? byHand?.dns ?? []).map((a, i) => [i ? 'Other DNS server' : 'DNS server', a, true] as [string, string, boolean]), ['Hardware', live?.hardware, true],
        ]} />
        <div className="answers"><button className="harm" onClick={() => { close(); askToForgetWifi(saved) }}>Forget</button><button className="strong" onClick={() => showNetwork('change', saved)}>Change</button></div>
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
      setNote(!text ? 'The device has no password saved for it.' : /^[0-9a-f]{64}$/i.test(text) ? 'The device keeps only this key, made from the password. The key works in its place.' : null)
    } catch (e) {
      const { kind, message } = toSshError(e)
      if (kind !== 'stopped') setNote(message)
    }
    setBusy(false)
  }
  return (
    <div className="card secret">
      <Icon name="lock" size={22} /><span><small>Password</small><code>{password ?? '••••••••••'}</code></span>
      {busy ? <i className="spinner" /> : password === null ? <TextButton onClick={() => void show()}>Show</TextButton> : <><IconButton icon="copy" label="Copy the password" onClick={() => copy(password, 'Password copied')} /><TextButton onClick={() => setPassword(null)}>Hide</TextButton></>}
      {note && <small role="status">{note}</small>}
    </div>
  )
}
