/** The VPNs of the device, the networks it shares with your other devices, and its apps on the internet. Not those of this phone. */
import { useRef, useState, type RefObject } from 'react'
import { rich, say } from '../../src/language'
import { askToRemoveVpn, switchVpn } from './careful'
import { connected, isForeign, KINDS, type Vpn } from '../../src/probe/vpn'
import { isZeroTierId, nameFrom, nameProblem, readVpnFile, type VpnFile } from '../../src/probe/vpnFile'
import { tell } from '../../src/store'
import { Icon } from '../../src/ui/icons'
import { addVpn, joinZeroTier, loadVpns, openLink, setAuto, signIn, useVpn } from '../../src/vpn'
import { canSwitch, carries, factsOf, isOn, lacks, lacksDns, mainOf, missing, sayState, sayWay, SIGNS, sorted } from '../../src/vpnWords'
import { loadTraffic, loadTunnel, openTunnelSteps, useTunnel } from '../../src/tunnel'
import { pasted } from './phone'
import { Bar, copy, Facts, Field, FormSheet, Group, PasswordField, Row, Scroll, showActions, Spinner, Switch, TextButton, useEvery } from './parts'
import { PublicAddresses } from './Tunnel'

const MOST = 200_000
type Adding = { file: VpnFile; name: string } | 'zerotier' | null

export function VpnPage() {
  const { vpns, problem, link, busy } = useVpn()
  // Sooner while somebody signs in elsewhere.
  const signing = useTunnel((s) => s.link !== null && !s.adding)
  useEvery(() => Promise.all([!useVpn.getState().busy && loadVpns(), !useTunnel.getState().busy && loadTunnel().then(() => loadTraffic())]), link || signing ? 3 : 10)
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
    if (chosen.size > MOST) return tell({ bad: true, text: say('vpn.tooLargeFileVpn2') })
    take(await chosen.text(), chosen.name)
  }
  return (
    <>
      <Bar title={say('tunnel.title')} />
      <Scroll onRefresh={() => Promise.all([loadVpns(), loadTunnel().then(() => loadTraffic(true))])}>
        {problem && <p className="problem" role="alert">{problem}</p>}
        {!vpns ? !problem && <Spinner text={say('vpn.askingDeviceAboutVpns')} /> : <Hero on={connected(vpns)} />}
        {link && <SignIn link={link} />}
        {own.length > 0 && <Group title={say('vpn.vpns')}><List all={own} /></Group>}
        {nets.length > 0 && <Group title={say('vpn.virtualNetworks')} note={say('vpn.ownDevicesWhereverThey')}><List all={nets} /></Group>}
        {vpns?.all.length === 0 && <p className="footnote">{say('vpn.deviceHasNoVpn')}</p>}
        {vpns?.hidden && <Group title={say('files.more')} note={say('vpn.deviceShowsSomeVpns')} action={<TextButton onClick={() => void loadVpns(true)}>{say('https.showAll')}</TextButton>}>{null}</Group>}
        {vpns && <PublicAddresses />}
        {lacking.length > 0 && (
          <Group title={say('vpn.moreKinds')} note={say('vpn.deviceLacksProgramThese')}>
            <div className="card list">{lacking.map((m) => <Row key={m.name} title={m.name} note={<code>{m.line}</code>} end={<span className="next"><Icon name="copy" size={18} /></span>} onClick={() => copy(m.line, say('about.lineCopied'))} />)}</div>
          </Group>
        )}
      </Scroll>
      {vpns && <button className="fab wide" disabled={!!busy} onClick={() => chooseWay(input, take, () => setAdding('zerotier'))}><Icon name="plus" size={26} />{say('tunnel.add2')}</button>}
      <input ref={input} type="file" hidden aria-label={say('vpn.fileVpn')} onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = '' }} />
      {adding === 'zerotier' ? <Join onClose={() => setAdding(null)} /> : adding && <Add {...adding} onClose={() => setAdding(null)} />}
    </>
  )
}

const chooseWay = (input: RefObject<HTMLInputElement | null>, take: (text: string, from: string) => void, join: () => void) => showActions({
  title: say('tunnel.addWhat'), note: say('vpn.getFileFromVpnCompany'),
  items: [
    { label: say('vpn.chooseFile2'), icon: 'file', note: say('vpn.confWireguardOvpnOpenvpn'), run: () => input.current?.click() },
    { label: say('vpn.pasteText'), icon: 'copy', note: say('vpn.copyAllFirst'), run: () => void pasted().then((text) => take(text.slice(0, MOST), ''), () => tell({ bad: true, text: say('terminal.phoneDidNotLet') })) },
    ...(useVpn.getState().vpns?.has.includes('zerotier-cli') ? [{ label: say('vpn.joinZerotierNetwork'), icon: 'mesh' as const, note: say('vpn.withNumber'), run: join }] : []),
    ...(useTunnel.getState().tunnel?.fits ? [{ label: 'Cloudflare Tunnel', icon: 'cloud' as const, note: say('tunnel.invite'), run: () => void openTunnelSteps() }] : []),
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
      <h2>{next ? say('vpn.connecting', { name: next.name }) : first ? first.name : say('vpn.notConnected')}</h2>
      <p role="status">{next ? say('vpn.keepAppOpenIf') : first ? sayWay(first) : say('vpn.deviceGoesStraightInternet')}</p>
      {!next && first && (address || on.length > 1) && (
        <div className="tags">
          {address && <button type="button" aria-label={say('vpn.copy2', { address })} onClick={() => copy(address, say('https.addressCopied'))}>{address}<Icon name="copy" size={15} /></button>}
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
  const turn = (to: boolean) => void switchVpn(v, to)
  const tone = doing || v.state === 'off' ? '' : v.state === 'failed' || v.silent ? ' bad' : v.state === 'on' ? ' good' : ''
  const more = () => showActions({ title: v.name, note: factsOf(v) || undefined, lead: <span className="row-sign"><Icon name={SIGNS[v.kind]} size={24} /></span>, items: [
    ...(canSwitch(v) ? [{ label: isOn(v) ? say('vpn.disconnect') : say('site.connect'), icon: isOn(v) ? 'leave' as const : 'enter' as const, disabled: !!busy, run: () => turn(!isOn(v)) }] : []),
    ...(v.auto === null ? [] : [{ label: v.auto ? say('vpn.dontConnectEachStart') : say('vpn.connectEachStart'), icon: 'power' as const, note: v.auto || v.state === 'on' ? undefined : say('vpn.connectFirst'), disabled: !!busy || (!v.auto && v.state !== 'on'), run: () => void setAuto(v, !v.auto) }]),
    ...v.addresses.slice(0, 2).map((a) => ({ label: say('vpn.copy', { name: a }), icon: 'copy' as const, run: () => copy(a, say('https.addressCopied')) })),
    null,
    isForeign(v) ? { label: say('vpn.onlySee2'), icon: 'lock' as const, note: say('vpn.anotherProgramDeviceLooks'), disabled: true, run: () => {} }
      : { label: v.kind === 'tailscale' ? say('vpn.signOut2') : v.kind === 'zerotier' ? say('vpn.leave3') : say('vpn.remove3'), icon: 'trash' as const, bad: true, disabled: !!busy || v.state === 'signIn', run: () => askToRemoveVpn(v) },
  ] })
  return (
    <div className="row split-row">
      <button type="button" className="row" onClick={more}>
        <span className={`row-sign${tone}`}><Icon name={SIGNS[v.kind]} size={22} /></span>
        <span className="row-text"><b>{v.name}</b><small>{v.auto || v.via ? say(v.auto && v.via ? 'vpn.stateAutoVia' : v.auto ? 'vpn.stateAuto' : 'vpn.stateVia', { state: sayState(v, doing) }) : sayState(v, doing)}</small><small>{factsOf(v)}</small></span>
        {!canSwitch(v) && v.state !== 'signIn' && <span className="next"><Icon name="dots" size={20} /></span>}
      </button>
      {doing && <i className="spinner" />}
      {v.state === 'signIn' && <TextButton disabled={!!busy} onClick={() => void signIn()}>{say('password.signIn')}</TextButton>}
      {canSwitch(v) && <Switch on={doing === 'up' || (doing !== 'down' && isOn(v))} label={say('vpn.connect', { name: v.name })} disabled={!!busy} onChange={turn} />}
    </div>
  )
}

const SignIn = ({ link }: { link: string }) => (
  <section className="strip"><Icon name="mesh" size={24} /><span><span>{say('vpn.signPageTailscaleBrowser')}</span><button className="soft" onClick={() => openLink(link)}>{say('vpn.openPageAgain')}</button></span></section>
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
    const wrong = nameProblem(name, vpns?.all.map((v) => v.name) ?? []) ?? (file.login && !user.trim() ? say('vpn.typeUserNameVpn') : file.login && !password ? say('vpn.typePasswordVpn') : null)
    if (wrong) return wrong
    return addVpn(name, file, { user: user.trim(), password }, button !== 'other', onClose)
  }
  return (
    <FormSheet title={say('vpn.addKind', { kind: KINDS[file.kind] })} button={say('vpn.saveConnect')} other={say('vpn.onlySave')} off={!!lack} onClose={onClose} run={save}>
      <Field label={say('vpn.name')} value={name} hint="Berlin" onChange={(t) => setName(t.slice(0, 15))} focus={!start} />
      {file.login && <><Field label={say('vpn.userName')} value={user} onChange={setUser} /><PasswordField value={password} onChange={setPassword} /></>}
      <Facts facts={[[say('vpn.server'), file.server], [say('vpn.carries'), carries(file)], ['DNS', file.dns.join(', ')], [say('vpn.keys'), say('vpn.onlyRootDeviceCan')]]} />
      {file.left.length > 0 && (
        <details className="left-out"><summary>{say('vpn.leftOut', { n: file.left.length })}</summary>
          <small>{say('vpn.leftWhy', { n: file.left.length })}</small><pre>{file.left.join('\n')}</pre></details>
      )}
      {(lack || noDns) && <p className="problem">{rich(lack ? 'vpn.lacksProgram' : 'vpn.lacksDns', { command: `sudo apt install ${lack ?? 'openresolv'}` })}</p>}
      {!lack && <p className="hint">{say('vpn.ifPhoneCantReach')}</p>}
    </FormSheet>
  )
}

function Join({ onClose }: { onClose: () => void }) {
  const [network, setNetwork] = useState('')
  const join = () => (isZeroTierId(network) ? joinZeroTier(network) : say('vpn.numberNetworkHas16'))
  return (
    <FormSheet title={say('vpn.joinZerotierNetwork')} text={say('vpn.seeNumberPageZerotier')} button={say('vpn.join')} onClose={onClose} run={join}>
      <Field label={say('vpn.numberNetwork')} value={network} hint="8056c2e21c000001" onChange={(t) => setNetwork(t.trim().slice(0, 16))} focus />
    </FormSheet>
  )
}
