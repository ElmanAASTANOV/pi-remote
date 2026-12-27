/** Everything the app asks or says, on top of any page. */
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { hideUpload, stopUpload } from '../../src/actions'
import { backend, toSshError } from '../../src/backend'
import { bytes } from '../../src/format'
import { THINK, useGuard, type Danger } from '../../src/guard'
import { leaveNow, signIn, tell, trustDevice, useApp, type Question } from '../../src/store'
import { Icon } from '../../src/ui/icons'
import { BluetoothSheets } from './Bluetooth'
import { FirewallSheets } from './Firewall'
import { SpeedSheets } from './Hardware'
import { useNav } from './nav'
import { WifiSheets } from './Network'
import { isOwner } from './phone'
import { buzz, copy, IconButton, PasswordField, Sheet, Switch } from './parts'

export function Sheets() {
  const { hostKey, login, device, password, question } = useApp()
  const asked = useGuard((s) => s.asked)
  return (
    <>
      {hostKey && device && <Trust fingerprints={hostKey.fingerprints} name={device.name} />}
      {login && device && <Login key={String(login.refused)} name={device.name} user={login.user} refused={login.refused} />}
      {password && <Admin key={password.as} {...password} />}
      <WifiSheets />
      <BluetoothSheets />
      <FirewallSheets />
      <SpeedSheets />
      {question && <Ask question={question} />}
      {asked && <Guard key={asked.title} danger={asked} answer={asked.answer} />}
    </>
  )
}

function Trust({ fingerprints, name }: { fingerprints: string[]; name: string }) {
  return (
    <Sheet label={`First time connecting to ${name}`} role="alertdialog" solid onClose={leaveNow}>
      <div className="sheet-form">
        <span className="sheet-sign"><Icon name="key" size={30} /></span>
        <h2>First time connecting to {name}</h2>
        <p>Check that this key belongs to your device. If you are on your own network and just set it up, it is most likely right.</p>
        <ul className="keys">{fingerprints.map((f) => <li key={f}><button onClick={() => copy(f, 'Key copied')}>{f}</button></li>)}</ul>
        <div className="answers"><button className="soft" onClick={leaveNow}>Cancel</button><button className="strong" onClick={() => void trustDevice()}>Trust it</button></div>
      </div>
    </Sheet>
  )
}

function Login({ name, user, refused }: { name: string; user: string | null; refused: boolean }) {
  const [text, setText] = useState('')
  const [remember, setRemember] = useState(true)
  const close = () => useApp.setState({ login: null })
  return (
    <Sheet label={`Sign in to ${name}`} onClose={close}>
      <form className="sheet-form" onSubmit={(e) => { e.preventDefault(); if (text) void signIn(text, remember) }}>
        <h2>Sign in to {name}</h2>
        <p>{refused ? 'The device did not take this password. Check it, and the user name.' : `The device wants the password${user ? ` of ${user}` : ''}.`}</p>
        <PasswordField value={text} onChange={setText} focus />
        <div className="line"><span>Keep it safe on this phone</span><Switch on={remember} label="Keep it safe on this phone" onChange={setRemember} /></div>
        <div className="answers"><button type="button" className="soft" onClick={close}>Cancel</button><button className="strong" disabled={!text}>Sign in</button></div>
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
    <Sheet label="Password" onClose={() => answer(false)}>
      <form className="sheet-form" onSubmit={(e) => void check(e)}>
        <span className="sheet-sign"><Icon name="lock" size={28} /></span>
        <h2>Password of {info?.user ?? 'your user'}</h2>
        <p>{info?.host ?? device?.name} wants it before you can act as {as}. The app forgets it when you disconnect.</p>
        <PasswordField value={text} onChange={(t) => { setText(t); setProblem(null) }} focus />
        {problem && <p className="problem" role="alert">{problem}</p>}
        <div className="answers"><button type="button" className="soft" onClick={() => answer(false)}>Cancel</button><button className="strong" disabled={!text || busy}>{busy ? 'Checking…' : 'Continue'}</button></div>
      </form>
    </Sheet>
  )
}

const HARMLESS = ['Cancel', 'Go back', 'Keep', 'Not now', 'OK']
const HARM = /^(delete|discard|force|shut|stop|remove|replace|don't save)/i

/** Answers lie one above the other, the suggested one first and the one that does nothing at the end. */
function Ask({ question: q }: { question: Question }) {
  const answer = (run?: () => void) => { useApp.setState({ question: null }); run?.() }
  const quiet = q.answers.find((a) => HARMLESS.includes(a.label))
  const others = q.answers.filter((a) => a !== quiet).reverse()
  return (
    <Sheet label={q.title} role="alertdialog" solid={!quiet} onClose={() => quiet && answer(quiet.run)}>
      <div className="sheet-form">
        <h2>{q.title}</h2>
        <p>{q.text}</p>
        <div className="answers tall">
          {others.map((a, i) => a.wait ? <Late key={a.label} label={a.label} wait={a.wait} onClick={() => answer(a.run)} />
            : <button key={a.label} className={HARM.test(a.label) ? 'harm' : i === 0 ? 'strong' : 'soft'} onClick={() => answer(a.run)}>{a.label}</button>)}
          {quiet && <button className={others.length ? 'soft' : 'strong'} onClick={() => answer(quiet.run)}>{quiet.label}</button>}
        </div>
      </div>
    </Sheet>
  )
}

function useCountdown(seconds: number) {
  const [left, setLeft] = useState(seconds)
  useEffect(() => {
    const end = Date.now() + seconds * 1000
    const timer = setInterval(() => {
      const now = Math.max(0, Math.ceil((end - Date.now()) / 1000))
      setLeft(now)
      if (now === 0) { clearInterval(timer); buzz(20) }
    }, 200)
    return () => clearInterval(timer)
  }, [seconds])
  return left
}

function Late({ label, wait, onClick }: { label: string; wait: number; onClick: () => void }) {
  const left = useCountdown(wait)
  return <button className="harm late" disabled={left > 0} onClick={onClick}><i style={{ animationDuration: `${wait}s` }} /><span>{left ? `${label} in ${left}` : label}</span></button>
}

const ROUND = 2 * Math.PI * 44
/** Ten seconds to think, before a change that can do harm. */
function Guard({ danger: { title, points, button, type }, answer }: { danger: Danger; answer: (yes: boolean) => void }) {
  const left = useCountdown(THINK)
  const [typed, setTyped] = useState('')
  const ready = left === 0 && (!type || typed.trim() === type)
  return (
    <Sheet label={title} role="alertdialog" solid onClose={() => answer(false)}>
      <form className="sheet-form guard" onSubmit={(e) => { e.preventDefault(); if (ready) void isOwner(title).then((yes) => yes && answer(true)) }}>
        <div className={left ? 'guard-ring' : 'guard-ring over'} aria-hidden="true">
          <svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="44" /><circle className="run" cx="50" cy="50" r="44" style={{ strokeDasharray: ROUND, animationDuration: `${THINK}s`, ['--round' as string]: ROUND }} /></svg>
          {left ? <b key={left}>{left}</b> : <Icon name="check" size={36} />}
        </div>
        <h2>{title}</h2>
        <ul>{points.map((p, i) => <li key={p} style={{ animationDelay: `${120 + i * 90}ms` }}><Icon name="warning" size={20} /><span>{p}</span></li>)}</ul>
        {type && <label className="field"><span>Type “{type}” to go on</span><input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} /></label>}
        <div className="answers tall">
          <button className="harm" disabled={!ready}>{left ? `${button} in ${left}` : button}</button>
          <button type="button" className="strong" onClick={() => answer(false)}>Cancel</button>
        </div>
      </form>
    </Sheet>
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
        const word = { upload: 'Uploading', download: 'Saving', copy: 'Copying', move: 'Moving', backup: 'Backing up', restore: 'Restoring' }[u.kind]
        return (
          <div key={u.id} className={u.state === 'failed' ? 'work bad' : 'work'} role="status">
            <Icon name={u.state === 'done' ? 'check' : u.state === 'failed' ? 'warning' : u.kind === 'download' ? 'download' : 'upload'} size={22} />
            <span className="row-text"><b>{u.title}</b><small>{u.message ?? (u.state === 'waiting' ? 'Waits for its turn' : u.state === 'done' ? (u.kind === 'download' ? 'Saved in Downloads' : 'Done') : `${word}${u.total ? `, ${bytes(u.sent)} of ${bytes(u.total)}` : '…'}`)}</small></span>
            {u.state === 'failed' && u.retry && <button className="text-button" onClick={u.retry}>Try again</button>}
            <IconButton icon="close" label={u.state === 'failed' ? 'Hide' : 'Stop'} onClick={() => (u.state === 'failed' || u.state === 'done' ? hideUpload(u.id) : stopUpload(u))} />
            {u.state === 'running' && <i className={part === null ? 'track unknown' : 'track'}><i style={{ transform: `scaleX(${part ?? 0.3})` }} /></i>}
          </div>
        )
      })}
      {notice && (
        <div key={notice.text} className={notice.bad ? 'snack bad' : 'snack'} role={notice.bad ? 'alert' : 'status'}>
          <span>{notice.text}</span>
          {notice.action && <button onClick={() => { tell(null); notice.action!.run() }}>{notice.action.label}</button>}
          <button className="snack-close" aria-label="Hide" onClick={() => tell(null)}><Icon name="close" size={20} /></button>
        </div>
      )}
    </div>
  )
}
