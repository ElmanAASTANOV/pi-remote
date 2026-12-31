import { useState, type FormEvent } from 'react'
import { rich, say } from '../language'
import { isZeroTierId, nameFrom, nameProblem, readVpnFile, type VpnFile } from '../probe/vpnFile'
import { addVpn, joinZeroTier, useVpn } from '../vpn'
import { carries, lacks as lacksFor, lacksDns } from '../vpnWords'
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
  const lacks = file && lacksFor(file, vpns)
  const noDns = !!file && lacksDns(file, vpns)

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
    if (chosen.size > MOST) return setProblem(say('vpn.tooLargeFileVpn'))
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
      if (!isZeroTierId(network)) return setProblem(say('vpn.numberNetworkHas16'))
      answer = joinZeroTier(network)
    } else {
      if (!file) return setProblem(say('vpn.chooseFileVpn'))
      const wrong = nameProblem(name, taken) ?? (file.login && !field('user').trim() ? say('vpn.typeUserNameVpn') : file.login && !field('password') ? say('vpn.typePasswordVpn') : null)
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
      <h2 id="vpn-title">{network !== null ? say('vpn.joinZerotierNetwork') : file ? say('vpn.addKind', { kind: file.kind === 'openvpn' ? 'OpenVPN' : 'WireGuard' }) : say('vpn.addVpn')}</h2>
      {network !== null ? (
        <>
          <p className="hint">{say('vpn.networkHasNumber16')}</p>
          <label><span>{say('vpn.network')}</span><input className="field" value={network} placeholder="8056c2e21c000001" maxLength={16} autoFocus {...plain} onChange={(e) => { setNetwork(e.target.value.trim()); setProblem(null) }} /></label>
        </>
      ) : !file ? (
        <>
          <p className="hint">{say('vpn.getFileFromVpn')}</p>
          <label className="vp-drop"><Icon name="file" size={26} /><b>{say('vpn.chooseFile')}</b><small>{say('vpn.fromThis')}</small><input type="file" accept=".conf,.ovpn,.txt" onChange={(e) => { void choose(e.target.files?.[0]); e.target.value = '' }} /></label>
          {pasting
            ? <textarea className="field vp-paste" aria-label={say('vpn.textFile')} rows={5} autoFocus placeholder={'[Interface]\nPrivateKey = …'} {...plain} onPaste={(e) => { const text = e.clipboardData.getData('text'); if (text.length <= MOST) { e.preventDefault(); take(text, '') } }} onChange={(e) => { if (typeof readVpnFile(e.target.value) !== 'string') take(e.target.value, '') }} />
            : <p className="vp-other"><button type="button" className="link" onClick={() => setPasting(true)}>{say('vpn.pasteTextInstead')}</button>
              {vpns?.has.includes('zerotier-cli') && <button type="button" className="link" onClick={() => { setNetwork(''); setProblem(null) }}>{say('vpn.joinZerotierNetwork')}</button>}</p>}
        </>
      ) : (
        <>
          <label><span>{say('vpn.name')}</span><input className="field" value={name} maxLength={15} autoFocus placeholder="Berlin" {...plain} onChange={(e) => { setName(e.target.value); setProblem(null) }} /></label>
          {file.login && <>
            <label><span>{say('vpn.userName')}</span><input className="field" name="user" {...plain} /></label>
            <label><span>{say('vpn.password')}</span><input className="field" name="password" type="password" {...plain} /></label>
          </>}
          <dl className="vp-says">
            <div><dt>{say('vpn.server')}</dt><dd>{file.server}</dd></div>
            <div><dt>{say('vpn.carries')}</dt><dd>{carries(file)}</dd></div>
            {file.dns.length > 0 && <div><dt>{'DNS'}</dt><dd>{file.dns.join(', ')}</dd></div>}
            <div><dt>{say('vpn.keys')}</dt><dd>{say('vpn.theyGoDeviceWhere')}</dd></div>
          </dl>
          {file.left.length > 0 && (
            <details className="try vp-left"><summary>{say('vpn.leftOut', { n: file.left.length })}</summary>
              <small>{say('vpn.leftWhy', { n: file.left.length })}</small>
              <pre>{file.left.join('\n')}</pre></details>
          )}
          {lacks && <p className="problem">{rich('vpn.deviceLacksProgramType', { lacks })}</p>}
          {!lacks && noDns && <p className="problem">{rich('vpn.vpnBringsOwnDns')}</p>}
        </>
      )}
      {(file || network !== null) && <p className="hint">{say('vpn.ifCantReachDevice')}</p>}
      {problem && <p className="problem" role="alert">{problem}</p>}
      <div className="buttons">
        <button type="button" className={file ? 'first' : ''} disabled={!!busy} onClick={close}>{say('vpn.cancel')}</button>
        {file && <button value="save" disabled={!!busy || !!lacks}>{busy === 'save' ? <><span className="spinner" /> {say('vpn.saving')}</> : say('vpn.onlySave')}</button>}
        {(file || network !== null) && <button className="primary" value="connect" disabled={!!busy || !!lacks}>{busy === 'connect' ? <><span className="spinner" /> {file ? say('vpn.saving') : say('vpn.joining')}</> : file ? say('vpn.saveConnect') : say('vpn.join')}</button>}
      </div>
    </form>
  )
}
