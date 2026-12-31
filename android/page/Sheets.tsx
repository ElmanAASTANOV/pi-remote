/** Everything the app asks or says, on top of any page. */
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { say } from '../../src/language'
import { hideUpload, stopUpload } from '../../src/actions'
import { backend, toSshError } from '../../src/backend'
import { bytes } from '../../src/format'
import { THINK, useGuard, type Danger } from '../../src/guard'
import { isHarmless, leaveNow, signIn, tell, trustDevice, useApp, type Question } from '../../src/store'
import { Icon } from '../../src/ui/icons'
import { BluetoothSheets } from './Bluetooth'
import { FirewallSheets } from './Firewall'
import { GraveSheet } from './GraveSheet'
import { useSure } from './sure'
import { SpeedSheets } from './Hardware'
import { useNav } from './nav'
import { WifiSheets } from './Network'
import { isOwner } from './phone'
import { buzz, copy, IconButton, PasswordField, Sheet, Switch, useCountdown } from './parts'

export function Sheets() {
  const { hostKey, login, device, password, question } = useApp()
  const asked = useGuard((s) => s.asked)
  const grave = useSure((s) => s.asked)
  return (
    <>
      {hostKey && device && <Trust fingerprints={hostKey.fingerprints} name={device.name} />}
      {login && device && <Login key={String(login.refused)} name={device.name} user={login.user} refused={login.refused} />}
      {password && <Admin key={password.as} {...password} />}
      <WifiSheets />
      <BluetoothSheets />
      <FirewallSheets />
      <SpeedSheets />
      {question && <Ask key={question.title} question={question} />}
      {asked && <Guard key={asked.title} danger={asked} answer={asked.answer} />}
      {grave && <GraveSheet key={grave.title} {...grave} onAnswer={grave.answer} />}
    </>
  )
}

function Trust({ fingerprints, name }: { fingerprints: string[]; name: string }) {
  return (
    <Sheet label={say('trust.firstTimeConnecting', { name })} role="alertdialog" solid onClose={leaveNow}>
      <div className="sheet-form">
        <span className="sheet-sign"><Icon name="key" size={30} /></span>
        <h2>{say('trust.firstTimeConnecting', { name })}</h2>
        <p>{say('sheets.checkKeyBelongsDevice')}</p>
        <ul className="keys">{fingerprints.map((f) => <li key={f}><button onClick={() => copy(f, say('keys.keyCopied'))}>{f}</button></li>)}</ul>
        <div className="answers"><button className="soft" onClick={leaveNow}>{say('actions.cancel')}</button><button className="strong" onClick={() => void trustDevice()}>{say('sheets.trustIt')}</button></div>
      </div>
    </Sheet>
  )
}

function Login({ name, user, refused }: { name: string; user: string | null; refused: boolean }) {
  const [text, setText] = useState('')
  const [remember, setRemember] = useState(true)
  const close = () => useApp.setState({ login: null })
  return (
    <Sheet label={say('password.signInTo', { name })} onClose={close}>
      <form className="sheet-form" onSubmit={(e) => { e.preventDefault(); if (text) void signIn(text, remember) }}>
        <h2>{say('password.signInTo', { name })}</h2>
        <p>{refused ? say('password.deviceDidNotTakePassword') : user ? say('sheets.wantsPasswordOf', { user }) : say('sheets.wantsPassword')}</p>
        <PasswordField value={text} onChange={setText} focus />
        <div className="line"><span>{say('devices.keepSafePhone')}</span><Switch on={remember} label={say('devices.keepSafePhone')} onChange={setRemember} /></div>
        <div className="answers"><button type="button" className="soft" onClick={close}>{say('actions.cancel')}</button><button className="strong" disabled={!text}>{say('password.signIn')}</button></div>
      </form>
    </Sheet>
  )
}

/** The password for sudo. The phone keeps it in memory until you disconnect. */
function Admin({ as, answer }: { as: string; answer: (given: boolean) => void }) {
  const { device, info } = useApp()
  const [text, setText] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function check(e: FormEvent) {
    e.preventDefault()
    if (!text || !device) return
    setBusy(true)
    try {
      await backend.givePassword({ id: device.id, as }, text)
      answer(true)
    } catch (err) {
      setProblem(toSshError(err).message)
      setBusy(false)
      buzz(40)
    }
  }
  return (
    <Sheet label={say('devicePicker.password')} onClose={() => answer(false)}>
      <form className="sheet-form" onSubmit={(e) => void check(e)}>
        <span className="sheet-sign"><Icon name="lock" size={28} /></span>
        <h2>{say('sheets.passwordOf', { user: info?.user ?? say('sheets.yourUser') })}</h2>
        <p>{say('sheets.wantsBeforeCanAct', { host: info?.host ?? device?.name, as })}</p>
        <PasswordField value={text} onChange={(t) => { setText(t); setProblem(null) }} focus />
        {problem && <p className="problem" role="alert">{problem}</p>}
        <div className="answers"><button type="button" className="soft" onClick={() => answer(false)}>{say('actions.cancel')}</button><button className="strong" disabled={!text || busy}>{busy ? say('password.checking') : say('password.continue')}</button></div>
      </form>
    </Sheet>
  )
}

/** Answers lie one above the other, the suggested one first and the one that does nothing at the end. */
function Ask({ question: q }: { question: Question }) {
  const answer = (run?: () => void) => { useApp.setState({ question: null }); run?.() }
  const quiet = q.answers.find(isHarmless)
  const others = q.answers.filter((a) => a !== quiet).reverse()
  const left = useCountdown(Math.max(0, ...q.answers.map((a) => a.wait ?? 0)))
  const slow = q.answers.some((a) => a.wait)
  return (
    <Sheet label={q.title} role="alertdialog" solid={!quiet} onClose={() => quiet && answer(quiet.run)}>
      <div className={slow ? 'sheet-form guard' : 'sheet-form'}>
        {slow && <Ring left={left} />}
        <h2>{q.title}</h2>
        <p>{q.text}</p>
        <div className="answers tall">
          {others.map((a, i) => a.wait ? <button key={a.label} className="harm" disabled={left > 0} onClick={() => void isOwner(q.title).then((yes) => yes && answer(a.run))}>{left ? say('sheets.in', { label: a.label, left }) : a.label}</button>
            : <button key={a.label} className={a.is === 'harm' ? 'harm' : i === 0 && !slow ? 'strong' : 'soft'} onClick={() => answer(a.run)}>{a.label}</button>)}
          {quiet && <button className={others.length && !slow ? 'soft' : 'strong'} onClick={() => answer(quiet.run)}>{quiet.label}</button>}
        </div>
      </div>
    </Sheet>
  )
}

const ROUND = 2 * Math.PI * 44
const Ring = ({ left }: { left: number }) => (
  <div className={left ? 'guard-ring' : 'guard-ring over'} aria-hidden="true">
    <svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="44" /><circle className="run" cx="50" cy="50" r="44" style={{ strokeDasharray: ROUND, animationDuration: `${THINK}s`, ['--round' as string]: ROUND }} /></svg>
    {left ? <b key={left}>{left}</b> : <Icon name="check" size={36} />}
  </div>
)
/** The questions that the shared files ask before a change that can do harm. */
function Guard({ danger: { title, points, button, type }, answer }: { danger: Danger; answer: (yes: boolean) => void }) {
  const [typed, setTyped] = useState('')
  return (
    <GraveSheet icon="warning" title={title} costs={points.map((p) => ({ icon: 'warning', title: p }))} keep={say('sheets.leaveAs')} button={button} ready={!type || typed.trim() === type} onAnswer={answer}>
      {type && <label className="field"><span>{say('sheets.typeGo', { type })}</span><input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} /></label>}
    </GraveSheet>
  )
}

/** A short message above the bar at the bottom, and what is being sent. */
export function Notes() {
  const { notice, uploads } = useApp()
  // It covers part of a small screen, so bad news goes too, after time enough to read it.
  useEffect(() => {
    if (!notice?.bad || notice.action) return
    const timer = setTimeout(() => useApp.getState().notice === notice && tell(null), 9000)
    return () => clearTimeout(timer)
  }, [notice])
  const shown = uploads.filter((u) => u.shown)
  const place = useNav()
  const box = useRef<HTMLDivElement>(null)
  // Above the buttons at the bottom of the page, if it has some.
  useLayoutEffect(() => {
    if (!box.current) return
    const low = [...document.querySelectorAll<HTMLElement>('.page .thumb, .page .fab, .page .tools')].find((e) => e.offsetParent)
    box.current.style.bottom = low ? `${innerHeight - low.getBoundingClientRect().top + 8}px` : ''
  }, [notice, shown.length, place])
  if (!notice && !shown.length) return null
  return (
    <div className="notes" ref={box}>
      {shown.map((u) => {
        const part = u.state === 'done' ? 1 : u.total ? u.sent / u.total : null
        const word = { upload: say('services.uploading'), download: say('sheets.saving'), copy: say('notices.copying'), move: say('sheets.moving'), backup: say('sheets.backingUp'), restore: say('sheets.restoring') }[u.kind]
        return (
          <div key={u.id} className={u.state === 'failed' ? 'work bad' : 'work'} role="status">
            <Icon name={u.state === 'done' ? 'check' : u.state === 'failed' ? 'warning' : u.kind === 'download' ? 'download' : 'upload'} size={22} />
            <span className="row-text"><b>{u.title}</b><small>{u.message ?? (u.state === 'waiting' ? say('sheets.waitsTurn') : u.state === 'done' ? (u.kind === 'download' ? say('sheets.savedDownloads') : say('bluetooth.done')) : u.total ? say('sheets.progress', { what: word, sent: bytes(u.sent), total: bytes(u.total) }) : `${word}…`)}</small></span>
            {u.state === 'failed' && u.retry && <button className="text-button" onClick={u.retry}>{say('appWindow.tryAgain')}</button>}
            <IconButton icon="close" label={u.state === 'failed' ? say('sheets.hide') : say('devicePicker.stop')} onClick={() => (u.state === 'failed' || u.state === 'done' ? hideUpload(u.id) : stopUpload(u))} />
            {u.state === 'running' && <i className={part === null ? 'track unknown' : 'track'}><i style={{ transform: `scaleX(${part ?? 0.3})` }} /></i>}
          </div>
        )
      })}
      {notice && (
        <div key={notice.text} className={notice.bad ? 'snack bad' : 'snack'} role={notice.bad ? 'alert' : 'status'}>
          <span>{notice.text}</span>
          {notice.action && <button onClick={() => { tell(null); notice.action!.run() }}>{notice.action.label}</button>}
          <button className="snack-close" aria-label={say('sheets.hide')} onClick={() => tell(null)}><Icon name="close" size={20} /></button>
        </div>
      )}
    </div>
  )
}
