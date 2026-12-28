import { useState, type FormEvent } from 'react'
import { isZeroTierId, nameFrom, nameProblem, readVpnFile, type VpnFile } from '../probe/vpnFile'
import { COMPUTER } from '../system'
import { addVpn, joinZeroTier, useVpn } from '../vpn'
import { Icon } from './icons'

const plain = { autoComplete: 'off', autoCapitalize: 'off', autoCorrect: 'off', spellCheck: false } as const
const close = () => useVpn.setState({ adding: false })
const MOST = 200_000

export function VpnSheet() {
  const adding = useVpn((s) => s.adding)
  return adding ? <div className="veil"><Add /></div> : null
}

/** Adds a VPN from its file, or joins a network of ZeroTier. The key in the file is never shown, and gone with the sheet. */
function Add() {
  const vpns = useVpn((s) => s.vpns)
  const [file, setFile] = useState<VpnFile | null>(null)
  const [name, setName] = useState('')
  const [pasting, setPasting] = useState(false)
  const [network, setNetwork] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const taken = vpns?.all.map((v) => v.name) ?? []
  const lacks = file?.kind === 'openvpn' && !vpns?.has.includes('openvpn') ? 'openvpn' : file?.kind === 'wireguard' && !vpns?.has.includes('nmcli') && !vpns?.has.includes('wg-quick') ? 'wireguard-tools' : null
  const noDns = !!file?.dns.length && !vpns?.has.includes('nmcli') && !vpns?.has.includes('resolvconf')

  function take(text: string, from: string) {
    const read = readVpnFile(text)
    if (typeof read === 'string') return setProblem(read)
    setProblem(null)
    setFile(read)
    setPasting(false)
    setName((n) => n || nameFrom(from))
  }
  async function choose(chosen: File | undefined) {
    if (!chosen) return
    if (chosen.size > MOST) return setProblem('This is too large for the file of a VPN')
    take(await chosen.text(), chosen.name)
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const form = e.currentTarget
    const field = (id: string) => (form.elements.namedItem(id) as HTMLInputElement | null)?.value ?? ''
    const what = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') ?? 'connect'
    let answer: Promise<string | null>
    if (network !== null) {
      if (!isZeroTierId(network)) return setProblem('The number of a network has 16 digits and letters from a to f')
      answer = joinZeroTier(network)
    } else {
      if (!file) return setProblem('Choose the file of the VPN')
      const wrong = nameProblem(name, taken) ?? (file.login && !field('user').trim() ? 'Type your user name for this VPN' : file.login && !field('password') ? 'Type your password for this VPN' : null)
      if (wrong) return setProblem(wrong)
      answer = addVpn(name, file, { user: field('user').trim(), password: field('password') }, what === 'connect')
    }
    setProblem(null)
    setBusy(what)
    const refused = await answer
    if (!refused) return // the sheet is gone
    setProblem(refused)
    setBusy(null)
  }

  return (
    <form className="sheet fields vp-add" role="dialog" aria-labelledby="vpn-title" onSubmit={(e) => void submit(e)} onKeyDown={(e) => { if (e.key === 'Escape' && !busy) close() }}>
      <h2 id="vpn-title">{network !== null ? 'Join a ZeroTier network' : file ? `Add ${file.kind === 'openvpn' ? 'OpenVPN' : 'WireGuard'}` : 'Add a VPN'}</h2>
      {network !== null ? (
        <>
          <p className="hint">The network has a number of 16 signs. You see it on the page of ZeroTier, where its owner also lets the device in.</p>
          <label><span>Network</span><input className="field" value={network} placeholder="8056c2e21c000001" maxLength={16} autoFocus {...plain} onChange={(e) => { setNetwork(e.target.value.trim()); setProblem(null) }} /></label>
        </>
      ) : !file ? (
        <>
          <p className="hint">You get a file from a VPN company, from work or from your own server. It ends in .conf for WireGuard and in .ovpn for OpenVPN.</p>
          <label className="vp-drop"><Icon name="file" size={26} /><b>Choose the file…</b><small>from this {COMPUTER}</small><input type="file" accept=".conf,.ovpn,.txt" onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = '' }} /></label>
          {pasting
            ? <textarea className="field vp-paste" aria-label="Text of the file" rows={5} autoFocus placeholder={'[Interface]\nPrivateKey = …'} {...plain} onPaste={(e) => { const text = e.clipboardData.getData('text'); if (text.length <= MOST) { e.preventDefault(); take(text, '') } }} onChange={(e) => { if (typeof readVpnFile(e.target.value) !== 'string') take(e.target.value, '') }} />
            : <p className="vp-other"><button type="button" className="link" onClick={() => setPasting(true)}>Paste the text instead</button>
              {vpns?.has.includes('zerotier-cli') && <button type="button" className="link" onClick={() => { setNetwork(''); setProblem(null) }}>Join a ZeroTier network</button>}</p>}
        </>
      ) : (
        <>
          <label><span>Name</span><input className="field" value={name} maxLength={15} autoFocus placeholder="Berlin" {...plain} onChange={(e) => { setName(e.target.value); setProblem(null) }} /></label>
          {file.login && <>
            <label><span>User name</span><input className="field" name="user" {...plain} /></label>
            <label><span>Password</span><input className="field" name="password" type="password" {...plain} /></label>
          </>}
          <dl className="vp-says">
            <div><dt>Server</dt><dd>{file.server}</dd></div>
            <div><dt>Carries</dt><dd>{file.all ? 'All that goes to the internet' : file.all === null ? 'What the server says' : 'Only what is meant for this network'}</dd></div>
            {file.dns.length > 0 && <div><dt>DNS</dt><dd>{file.dns.join(', ')}</dd></div>}
            <div><dt>Keys</dt><dd>They go to the device, where only root can read them</dd></div>
          </dl>
          {file.left.length > 0 && (
            <details className="try vp-left"><summary>{file.left.length === 1 ? 'One setting' : `${file.left.length} settings`} will be left out</summary>
              <small>The device would run commands as root or read other files for {file.left.length === 1 ? 'it' : 'these'}, or the app does not know {file.left.length === 1 ? 'it' : 'them'}. Most VPNs work without.</small>
              <pre>{file.left.join('\n')}</pre></details>
          )}
          {lacks && <p className="problem">The device lacks the program for this. Type in the Terminal: <code>sudo apt install {lacks}</code></p>}
          {!lacks && noDns && <p className="problem">This VPN brings its own DNS server. For that, type in the Terminal first: <code>sudo apt install openresolv</code></p>}
        </>
      )}
      {(file || network !== null) && <p className="hint">If this {COMPUTER} can’t reach the device once it is connected, the device disconnects again by itself.</p>}
      {problem && <p className="problem" role="alert">{problem}</p>}
      <div className="buttons">
        <button type="button" className={file ? 'first' : ''} disabled={!!busy} onClick={close}>Cancel</button>
        {file && <button value="save" disabled={!!busy || !!lacks}>{busy === 'save' ? <><span className="spinner" /> Saving…</> : 'Only save'}</button>}
        {(file || network !== null) && <button className="primary" value="connect" disabled={!!busy || !!lacks}>{busy === 'connect' ? <><span className="spinner" /> {file ? 'Saving…' : 'Joining…'}</> : file ? 'Save and connect' : 'Join'}</button>}
      </div>
    </form>
  )
}
