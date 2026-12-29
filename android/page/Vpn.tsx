/** The VPNs of the device, and the networks it shares with your other devices. Not those of this phone. */
import { useRef, useState, type RefObject } from 'react'
import { askToRemoveVpn } from './careful'
import { connected, isForeign, KINDS, type Vpn } from '../../src/probe/vpn'
import { isZeroTierId, nameFrom, nameProblem, readVpnFile, type VpnFile } from '../../src/probe/vpnFile'
import { tell } from '../../src/store'
import { Icon } from '../../src/ui/icons'
import { addVpn, connect, disconnect, joinZeroTier, loadVpns, openLink, setAuto, signIn, useVpn } from '../../src/vpn'
import { canSwitch, carries, factsOf, isOn, lacks, lacksDns, mainOf, missing, sayState, sayWay, SIGNS, sorted } from '../../src/vpnWords'
import { pasted } from './phone'
import { Bar, copy, Facts, Field, FormSheet, Group, PasswordField, Row, Scroll, showActions, Spinner, Switch, TextButton, useEvery } from './parts'

const MOST = 200_000
type Adding = { file: VpnFile; name: string } | 'zerotier' | null

export function VpnPage() {
  const { vpns, problem, link, busy } = useVpn()
  // Sooner while somebody signs in elsewhere.
  useEvery(() => { if (!useVpn.getState().busy) return loadVpns() }, link ? 3 : 10)
  const [adding, setAdding] = useState<Adding>(null)
  const input = useRef<HTMLInputElement>(null)
  const { own, nets } = sorted(vpns)
  const lacking = vpns ? missing(vpns) : []
  function take(text: string, from: string) {
    const file = readVpnFile(text)
    if (typeof file === 'string') return tell({ bad: true, text: `${file}.` })
    setAdding({ file, name: nameFrom(from) })
  }
  async function choose(chosen: File | undefined) {
    if (!chosen) return
    if (chosen.size > MOST) return tell({ bad: true, text: 'This is too large for the file of a VPN.' })
    take(await chosen.text(), chosen.name)
  }
  return (
    <>
      <Bar title="VPN" />
      <Scroll onRefresh={() => loadVpns()}>
        {problem && <p className="problem" role="alert">{problem}</p>}
        {!vpns ? !problem && <Spinner text="Asking the device about its VPNs…" /> : <Hero on={connected(vpns)} />}
        {link && <SignIn link={link} />}
        {own.length > 0 && <Group title="VPNs"><List all={own} /></Group>}
        {nets.length > 0 && <Group title="Virtual networks" note="Your own devices, wherever they are"><List all={nets} /></Group>}
        {vpns?.all.length === 0 && <p className="footnote">The device has no VPN yet. Add one with the file from a VPN company, from work or from your own server.</p>}
        {vpns?.hidden && <Group title="More" note="The device shows some VPNs only to an administrator." action={<TextButton onClick={() => void loadVpns(true)}>Show all</TextButton>}>{null}</Group>}
        {lacking.length > 0 && (
          <Group title="More kinds" note="The device lacks the program for these. Tap one to copy the line that installs it, then paste it in the Terminal.">
            <div className="card list">{lacking.map((m) => <Row key={m.name} title={m.name} note={<code>{m.line}</code>} end={<span className="next"><Icon name="copy" size={18} /></span>} onClick={() => copy(m.line, 'Line copied')} />)}</div>
          </Group>
        )}
      </Scroll>
      {vpns && <button className="fab wide" disabled={!!busy} onClick={() => chooseWay(input, take, () => setAdding('zerotier'))}><Icon name="plus" size={26} />Add VPN</button>}
      <input ref={input} type="file" hidden aria-label="File of the VPN" onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = '' }} />
      {adding === 'zerotier' ? <Join onClose={() => setAdding(null)} /> : adding && <Add {...adding} onClose={() => setAdding(null)} />}
    </>
  )
}

const chooseWay = (input: RefObject<HTMLInputElement | null>, take: (text: string, from: string) => void, join: () => void) => showActions({
  title: 'Add a VPN', note: 'You get a file from a VPN company, from work or from your own server.',
  items: [
    { label: 'Choose the file', icon: 'file', note: '.conf for WireGuard, .ovpn for OpenVPN', run: () => input.current?.click() },
    { label: 'Paste its text', icon: 'copy', note: 'Copy all of it first', run: () => void pasted().then((text) => take(text.slice(0, MOST), ''), () => tell({ bad: true, text: 'The phone did not let the app paste.' })) },
    ...(useVpn.getState().vpns?.has.includes('zerotier-cli') ? [{ label: 'Join a ZeroTier network', icon: 'mesh' as const, note: 'With its number', run: join }] : []),
  ],
})

/** The way from the device through the tunnel, the same as in the desktop app. */
function Hero({ on }: { on: Vpn[] }) {
  const next = useVpn((s) => (s.busy?.what === 'up' ? s.vpns?.all.find((v) => v.id === s.busy!.id) : undefined))
  const first = mainOf(on)
  const shown = next ?? first
  const address = first?.addresses[0]
  return (
    <section className={first ? 'vpn-hero' : 'vpn-hero none'}>
      <div className={next ? 'vpn-way busy' : first ? 'vpn-way on' : 'vpn-way'} aria-hidden="true">
        <span><Icon name="board" size={32} /></span><i /><b><Icon name="lock" size={19} /></b><i /><span><Icon name={shown ? SIGNS[shown.kind] : 'network'} size={32} /></span>
      </div>
      <small>{shown ? KINDS[shown.kind] : 'VPN'}{!next && first?.card && <span className="card-name">{first.card}</span>}</small>
      <h2>{next ? `Connecting ${next.name}…` : first ? first.name : 'Not connected'}</h2>
      <p role="status">{next ? 'Keep the app open. If this phone can’t reach the device any more, the device disconnects again by itself.' : first ? sayWay(first) : 'The device goes straight to the internet.'}</p>
      {!next && first && (address || on.length > 1) && (
        <div className="tags">
          {address && <button type="button" aria-label={`Copy ${address}`} onClick={() => copy(address, 'Address copied')}>{address}<Icon name="copy" size={15} /></button>}
          {on.filter((v) => v !== first).map((v) => <span key={v.id}><Icon name={SIGNS[v.kind]} size={15} />{v.name}</span>)}
        </div>
      )}
    </section>
  )
}

const List = ({ all }: { all: Vpn[] }) => <div className="card list">{all.map((v) => <Line key={v.id} vpn={v} />)}</div>

/** The switch connects. A tap beside it shows the rest. */
function Line({ vpn: v }: { vpn: Vpn }) {
  const busy = useVpn((s) => s.busy)
  const doing = busy?.id === v.id ? busy.what : null
  const turn = (to: boolean) => void (to ? connect(v) : disconnect(v))
  const tone = doing || v.state === 'off' ? '' : v.state === 'failed' || v.silent ? ' bad' : v.state === 'on' ? ' good' : ''
  const more = () => showActions({ title: v.name, note: factsOf(v) || undefined, lead: <span className="row-sign"><Icon name={SIGNS[v.kind]} size={24} /></span>, items: [
    ...(canSwitch(v) ? [{ label: isOn(v) ? 'Disconnect' : 'Connect', icon: isOn(v) ? 'leave' as const : 'enter' as const, disabled: !!busy, run: () => turn(!isOn(v)) }] : []),
    ...(v.auto === null ? [] : [{ label: v.auto ? 'Don’t connect at each start' : 'Connect at each start', icon: 'power' as const, note: v.auto || v.state === 'on' ? undefined : 'Connect it first', disabled: !!busy || (!v.auto && v.state !== 'on'), run: () => void setAuto(v, !v.auto) }]),
    ...v.addresses.slice(0, 2).map((a) => ({ label: `Copy ${a}`, icon: 'copy' as const, run: () => copy(a, 'Address copied') })),
    null,
    isForeign(v) ? { label: 'Only to see', icon: 'lock' as const, note: 'Another program on the device looks after it', disabled: true, run: () => {} }
      : { label: v.kind === 'tailscale' ? 'Sign out' : v.kind === 'zerotier' ? 'Leave' : 'Remove', icon: 'trash' as const, bad: true, disabled: !!busy || v.state === 'signIn', run: () => askToRemoveVpn(v) },
  ] })
  return (
    <div className="row split-row">
      <button type="button" className="row" onClick={more}>
        <span className={`row-sign${tone}`}><Icon name={SIGNS[v.kind]} size={22} /></span>
        <span className="row-text"><b>{v.name}</b><small>{sayState(v, doing)}{v.auto && '. Connects at each start'}{v.via && '. This phone comes in here'}</small><small>{factsOf(v)}</small></span>
        {!canSwitch(v) && v.state !== 'signIn' && <span className="next"><Icon name="dots" size={20} /></span>}
      </button>
      {doing && <i className="spinner" />}
      {v.state === 'signIn' && <TextButton disabled={!!busy} onClick={() => void signIn()}>Sign in</TextButton>}
      {canSwitch(v) && <Switch on={doing === 'up' || (doing !== 'down' && isOn(v))} label={`Connect ${v.name}`} disabled={!!busy} onChange={turn} />}
    </div>
  )
}

const SignIn = ({ link }: { link: string }) => (
  <section className="strip"><Icon name="mesh" size={24} /><span><span>Sign in on the page of Tailscale in your browser. Then come back, and the device connects by itself.</span><button className="soft" onClick={() => openLink(link)}>Open the page again</button></span></section>
)

/** The key in the file is never shown, and gone with the sheet. */
function Add({ file, name: start, onClose }: { file: VpnFile; name: string; onClose: () => void }) {
  const vpns = useVpn((s) => s.vpns)
  const [name, setName] = useState(start)
  const [user, setUser] = useState('')
  const [password, setPassword] = useState('')
  const lack = lacks(file, vpns)
  const noDns = !lack && lacksDns(file, vpns)
  function save(button: string) {
    const wrong = nameProblem(name, vpns?.all.map((v) => v.name) ?? []) ?? (file.login && !user.trim() ? 'Type your user name for this VPN' : file.login && !password ? 'Type your password for this VPN' : null)
    if (wrong) return wrong
    return addVpn(name, file, { user: user.trim(), password }, button !== 'other', onClose)
  }
  return (
    <FormSheet title={`Add ${KINDS[file.kind]}`} button="Save and connect" other="Only save" off={!!lack} onClose={onClose} run={save}>
      <Field label="Name" value={name} hint="Berlin" onChange={(t) => setName(t.slice(0, 15))} focus={!start} />
      {file.login && <><Field label="User name" value={user} onChange={setUser} /><PasswordField value={password} onChange={setPassword} /></>}
      <Facts facts={[['Server', file.server], ['Carries', carries(file)], ['DNS', file.dns.join(', ')], ['Keys', 'Only root on the device can read them']]} />
      {file.left.length > 0 && (
        <details className="left-out"><summary>{file.left.length === 1 ? 'One setting' : `${file.left.length} settings`} will be left out</summary>
          <small>The device would run commands as root or read other files for {file.left.length === 1 ? 'it' : 'these'}, or the app does not know {file.left.length === 1 ? 'it' : 'them'}. Most VPNs work without.</small><pre>{file.left.join('\n')}</pre></details>
      )}
      {(lack || noDns) && <p className="problem">{lack ? 'The device lacks the program for this.' : 'This VPN brings its own DNS server, and the device lacks a program for that.'} Type in the Terminal: <code>sudo apt install {lack ?? 'openresolv'}</code></p>}
      {!lack && <p className="hint">If this phone can’t reach the device once it is connected, the device disconnects again by itself.</p>}
    </FormSheet>
  )
}

function Join({ onClose }: { onClose: () => void }) {
  const [network, setNetwork] = useState('')
  const join = () => (isZeroTierId(network) ? joinZeroTier(network) : 'The number of a network has 16 digits and letters from a to f')
  return (
    <FormSheet title="Join a ZeroTier network" text="You see its number on the page of ZeroTier, where its owner also lets the device in." button="Join" onClose={onClose} run={join}>
      <Field label="Number of the network" value={network} hint="8056c2e21c000001" onChange={(t) => setNetwork(t.trim().slice(0, 16))} focus />
    </FormSheet>
  )
}
