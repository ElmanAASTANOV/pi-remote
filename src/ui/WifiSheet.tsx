import { useState, type FormEvent } from 'react'
import { say } from '../language'
import type { NewNetwork } from '../backend'
import { type ByHand, maskOf, readAddress } from '../probe/address'
import type { WifiDetails } from '../probe/wifi'
import { askToForget, changeNetwork, joinSaved, saveNetwork, saveOnlyPassword, showNetwork, useWifi, type Asking } from '../wifi'
import { Icon } from './icons'
import { Switch } from './settings/parts'
import { ORDERS, orderName, WifiFacts } from './settings/WifiFacts'

type Of<W extends Asking['what']> = Extract<Asking, { what: W }>
const close = () => useWifi.setState({ asking: null })

/** Shows, saves and changes networks. A typed password is gone as soon as the sheet is. */
export function WifiSheet() {
  const asking = useWifi((s) => s.asking)
  const details = useWifi((s) => (asking && 'id' in asking ? s.details[asking.id] : undefined))
  if (!asking) return null
  return (
    <div className="veil">
      {asking.what === 'new' ? <New key={asking.name} asking={asking} />
        : asking.what === 'password' ? <OnlyPassword key={asking.id} asking={asking} />
          : !details ? <Reading name={asking.name} />
            : asking.what === 'details' ? <Details id={asking.id} details={details} />
              : <Change key={asking.id} id={asking.id} details={details} />}
    </div>
  )
}

const Reading = ({ name }: { name: string }) => (
  <div className="sheet small" role="dialog" aria-label={name}>
    <h2>{name}</h2>
    <div className="reading"><span className="spinner" /> {say('wifi.readingSettings')}</div>
    <div className="buttons"><button autoFocus onClick={close}>{say('wifi.cancel')}</button></div>
  </div>
)

function Details({ id, details }: { id: string; details: WifiDetails }) {
  const { wifi, joining } = useWifi()
  const saved = wifi?.saved.find((s) => s.id === id) ?? { id, name: details.name, label: null, auto: details.auto, lastUsed: details.lastUsed }
  const active = details.live !== null
  const then = (run: () => void) => () => { close(); run() }
  return (
    <div className="sheet wide-sheet" role="dialog" aria-labelledby="wifi-title" onKeyDown={(e) => e.key === 'Escape' && close()}>
      <h2 id="wifi-title">{details.name}</h2>
      <div className="sheet-scroll"><WifiFacts id={id} details={details} network={active ? (wifi?.active ?? null) : null} /></div>
      <div className="buttons">
        <button className="first" disabled={joining !== null} onClick={then(() => askToForget(saved))}>{say('wifi.forget')}</button>
        <button disabled={joining !== null} onClick={() => showNetwork('change', saved)}>{say('wifi.change')}</button>
        {!active && <button disabled={joining !== null} onClick={then(() => joinSaved(saved))}>{say('wifi.join')}</button>}
        <button className="primary" autoFocus onClick={close}>{say('wifi.done')}</button>
      </div>
    </div>
  )
}

/** What the forms have in common: reading the fields, saying what is wrong and waiting for the device. */
function useForm(save: (field: (name: string) => string, button: string) => string | Promise<string | null>) {
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const field = (name: string) => (form.elements.namedItem(name) as HTMLInputElement | null)?.value ?? ''
    const button = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') ?? ''
    const answer = save(field, button)
    setProblem(typeof answer === 'string' ? answer : null)
    if (typeof answer === 'string') return
    setBusy(button)
    const refused = await answer
    if (!refused) return // the sheet is gone
    setProblem(refused)
    setBusy(null)
  }
  const form = { role: 'dialog', 'aria-labelledby': 'wifi-title', onSubmit: (e: FormEvent<HTMLFormElement>) => void onSubmit(e), onInput: () => setProblem(null), onKeyDown: (e: { key: string }) => { if (e.key === 'Escape' && !busy) close() } }
  return { problem, busy, form }
}

const wrongPassword = (password: string) => (password.length < 8 ? say('wifi.wiFiPasswordHas') : null)
const plain = { autoComplete: 'off', autoCapitalize: 'off', autoCorrect: 'off', spellCheck: false } as const

function PasswordField({ focus, hint }: { focus?: boolean; hint?: string }) {
  const [shown, setShown] = useState(false)
  return (
    <label><span>{say('wifi.password')}</span>
      <span className="with-eye"><input className="field" name="password" type={shown ? 'text' : 'password'} placeholder={hint} autoFocus={focus} {...plain} /><button type="button" className="link" onClick={() => setShown(!shown)}>{shown ? say('wifi.hide') : say('wifi.show')}</button></span>
    </label>
  )
}

interface Settings { auto: boolean; hidden: boolean; priority: number; manual: boolean }

/** The settings that new and saved networks share. */
function MoreSettings({ value: v, set, start }: { value: Settings; set: (part: Partial<Settings>) => void; start: { byHand: ByHand | null; live: WifiDetails['live'] } }) {
  const { byHand, live } = start
  const [address, size] = byHand?.address.split('/') ?? []
  return (
    <>
      <div className="with-switch"><span>{say('wifi.joinByItself')}<small>{say('wifi.wheneverNetworkReach')}</small></span><Switch on={v.auto} label={say('wifi.joinByItself')} onChange={(auto) => set({ auto })} /></div>
      <div className="with-switch"><span>{say('wifi.hiddenNetwork')}<small>{say('wifi.turnIfNetworkDoes')}</small></span><Switch on={v.hidden} label={say('wifi.hiddenNetwork')} onChange={(hidden) => set({ hidden })} /></div>
      <label><span>{say('wifi.order')}</span>
        <select className="field" value={v.priority} onChange={(e) => set({ priority: Number(e.target.value) })}>
          {ORDERS.map((o) => <option key={o.value} value={o.value}>{o.value === 0 ? say('wifi.normal') : say('wifi.inReach', { name: o.name })}</option>)}
          {!ORDERS.some((o) => o.value === v.priority) && <option value={v.priority}>{orderName(v.priority)}</option>}
        </select>
      </label>
      <label><span>{say('wifi.ipAddress')}</span>
        <select className="field" value={v.manual ? 'manual' : 'auto'} onChange={(e) => set({ manual: e.target.value === 'manual' })}><option value="auto">{say('wifi.fromRouter')}</option><option value="manual">{say('wifi.byHand')}</option></select>
      </label>
      {v.manual && (
        <div className="by-hand">
          <label><span>{say('wifi.address')}</span><input className="field" name="address" placeholder="192.168.1.50" defaultValue={address ?? live?.address ?? ''} {...plain} /></label>
          <label><span>{say('wifi.subnetMask')}</span><input className="field" name="mask" defaultValue={size ? maskOf(Number(size)) : (live?.mask ?? '255.255.255.0')} {...plain} /></label>
          <label><span>{say('wifi.router')}</span><input className="field" name="router" placeholder="192.168.1.1" defaultValue={byHand?.router ?? live?.router ?? ''} {...plain} /></label>
          <label><span>{say('wifi.dnsServers')}</span><input className="field" name="dns" placeholder={say('wifi.theRouter')} defaultValue={(byHand?.dns ?? live?.dns ?? []).join(', ')} {...plain} /></label>
        </div>
      )}
    </>
  )
}

const addressOf = (field: (name: string) => string, manual: boolean) => (manual ? readAddress({ address: field('address'), mask: field('mask'), router: field('router'), dns: field('dns') }) : null)

function New({ asking }: { asking: Of<'new'> }) {
  const { known, join } = asking
  const [open, setOpen] = useState(known?.open ?? false)
  const [more, setMore] = useState(false)
  const [v, setV] = useState<Settings>({ auto: true, hidden: !known && join, priority: 0, manual: false })
  const { problem, busy, form } = useForm((field, button) => {
    const name = known ? asking.name : field('name')
    const password = open ? '' : field('password')
    const byHand = addressOf(field, v.manual)
    const wrong = !name ? say('wifi.typeNameNetwork') : new TextEncoder().encode(name).length > 32 ? say('wifi.nameNetworkHas32') : open ? null : wrongPassword(password)
    if (wrong || typeof byHand === 'string') return wrong ?? (byHand as string)
    const network: NewNetwork = { name, password, onlyWpa3: known?.onlyWpa3 ?? field('kind') === 'wpa3', hidden: v.hidden, auto: v.auto, priority: v.priority, byHand }
    return saveNetwork(network, button === 'join')
  })
  const save = <button key="save" className={join ? '' : 'primary'} value="save" disabled={busy !== null}>{busy === 'save' ? <><span className="spinner" /> {say('wifi.saving')}</> : join ? say('wifi.onlySave') : say('wifi.save')}</button>
  const joinIt = <button key="join" className={join ? 'primary' : ''} value="join" disabled={busy !== null}>{busy === 'join' ? <><span className="spinner" /> {say('wifi.saving')}</> : join ? say('wifi.join2') : say('wifi.saveJoin')}</button>
  return (
    <form className="sheet small fields" {...form}>
      <h2 id="wifi-title">{known ? say(join ? 'wifi.joinNamed' : 'wifi.setUpNamed', { name: asking.name }) : say('wifi.newNetwork')}</h2>
      <p>{open ? say('wifi.withoutPasswordOthersReach') : join ? say('wifi.deviceKeepsPasswordOwn') : say('wifi.deviceKeepsTheseSettings')}</p>
      {!known && (
        <>
          <label><span>{say('wifi.name')}</span><input className="field" name="name" autoFocus {...plain} /></label>
          <label><span>{say('wifi.security')}</span>
            <select className="field" name="kind" defaultValue="wpa2" onChange={(e) => setOpen(e.target.value === 'open')}><option value="wpa2">{say('wifi.wpa2OrWpa3')}</option><option value="wpa3">{say('wifi.onlyWpa3')}</option><option value="open">{say('wifi.none')}</option></select>
          </label>
        </>
      )}
      {!open && <PasswordField focus={!!known} />}
      <button type="button" className="link more-settings" aria-expanded={more} onClick={() => setMore(!more)}><Icon name="chevron" size={11} /> {say('wifi.moreSettings')}</button>
      {/* Hidden, not gone, so that nothing typed gets lost. */}
      <div className="fields more" hidden={!more}><MoreSettings value={v} set={(part) => setV({ ...v, ...part })} start={{ byHand: null, live: null }} /></div>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {join && <p className="hint"><Icon name="warning" size={13} /> {say('wifi.ifCantReachDevice')}</p>}
      <div className="buttons">
        <button type="button" disabled={busy !== null} onClick={close}>{say('wifi.cancel')}</button>
        {join ? [save, joinIt] : [joinIt, save]}
      </div>
    </form>
  )
}

function Change({ id, details }: { id: string; details: WifiDetails }) {
  const [v, setV] = useState<Settings>({ auto: details.auto, hidden: details.hidden, priority: details.priority, manual: details.byHand !== null })
  const [back, setBack] = useState(true)
  /** Something in a field that the network needs to work. */
  const [typed, setTyped] = useState(false)
  const locked = details.lock === 'password' || details.lock === 'wpa3'
  const { problem, busy, form } = useForm((field) => {
    const password = field('password') || null
    const byHand = addressOf(field, v.manual)
    const wrong = password === null ? null : wrongPassword(password)
    if (wrong || typeof byHand === 'string') return wrong ?? (byHand as string)
    return changeNetwork(id, details, { password, auto: v.auto, hidden: v.hidden, priority: v.priority, byHand }, !back)
  })
  // The device leaves the network for a moment to try these.
  const risky = details.live !== null && (typed || v.manual !== (details.byHand !== null))
  return (
    <form className="sheet small fields" {...form} onChange={(e) => (e.target as unknown) instanceof HTMLInputElement && setTyped(true)}>
      <h2 id="wifi-title">{say('wifi.change2', { name: details.name })}</h2>
      {locked && <PasswordField hint={say('wifi.asItIs')} />}
      <MoreSettings value={v} set={(part) => setV({ ...v, ...part })} start={details} />
      {risky && (
        <div className="with-switch try"><span>{say('wifi.goBackIfCant')}<small>{say('wifi.deviceNetworkNowJoins')}</small></span><Switch on={back} label={say('wifi.goBackIfCant')} onChange={setBack} /></div>
      )}
      {problem && <p className="problem" role="alert">{problem}</p>}
      <div className="buttons">
        <button type="button" disabled={busy !== null} onClick={close}>{say('wifi.cancel')}</button>
        <button className="primary" value="save" disabled={busy !== null}>{busy !== null ? <><span className="spinner" /> {say('wifi.saving')}</> : say('wifi.save')}</button>
      </div>
    </form>
  )
}

function OnlyPassword({ asking }: { asking: Of<'password'> }) {
  const { problem, busy, form } = useForm((field, button) => wrongPassword(field('password')) ?? saveOnlyPassword(asking.id, asking.name, field('password'), button === 'join'))
  return (
    <form className="sheet small fields" {...form}>
      <h2 id="wifi-title">{say('wifi.passwordFor', { name: asking.name })}</h2>
      <PasswordField focus />
      <p className="problem" role="alert">{problem ?? asking.problem}</p>
      <div className="buttons">
        <button type="button" disabled={busy !== null} onClick={close}>{say('wifi.cancel')}</button>
        <button value="save" disabled={busy !== null}>{busy === 'save' ? say('wifi.saving') : say('wifi.onlySave')}</button>
        <button className="primary" value="join" disabled={busy !== null}>{busy === 'join' ? <><span className="spinner" /> {say('wifi.saving')}</> : say('wifi.join2')}</button>
      </div>
    </form>
  )
}
