import { age } from '../../format'
import { restartApp } from '../../store'
import { installAndStart, look, setAuto, setLook, useUpdate } from '../../update'
import { useNow } from '../Desktop'
import { Logo } from '../icons'
import { Loading, News } from '../UpdateCard'
import { Page, Switch } from './parts'
import { COMPUTER, SYSTEM, isMac } from '../../system'

/** The version of this app, and how it gets a new one. */
export function UpdatesPage() {
  const { version, newer, step, part, problem, lookedAt, look: looks, auto } = useUpdate()
  const now = useNow(30_000)
  const state = step === 'ready' ? SYSTEM === 'windows' ? `Version ${newer?.version} is here and gets installed when the app restarts` : `Version ${newer?.version} is installed and runs after a restart of the app`
    : newer ? `Version ${newer.version} is out`
    : step === 'looking' ? 'Looking for a new version…'
    : lookedAt ? `This is the newest version, checked ${age(Math.max(0, now - lookedAt))}` : 'Not checked yet'
  return (
    <Page icon="refresh" tint="slate" title="App updates" about={`New versions of Pi Remote on your ${COMPUTER}`}>
      <section className="hero-card update-hero">
        <span className="update-sign"><Logo size={44} /></span>
        <div><h3>Pi Remote {version}</h3><p>{state}</p></div>
        {step === 'ready' ? <button className="pill" onClick={restartApp}>Restart app</button>
          : newer ? <button className="pill" disabled={step !== 'idle'} onClick={() => void installAndStart()}>{problem ? 'Try again' : 'Update'}</button>
          : <button className="pill" disabled={step !== 'idle'} onClick={() => void look(true)}>Check now</button>}
      </section>
      {step === 'loading' && <Loading part={part} />}
      {problem && <p className="problem" role="alert">{problem}</p>}
      {newer && newer.notes && <><h3 className="over">What is new in {newer.version}</h3><div className="group"><News notes={newer.notes} /></div></>}
      <div className="group">
        <div className="row time-auto"><div><b>Look for new versions</b><small>Asks GitHub when the app starts, and twice a day while it is open</small></div><Switch on={looks} label="Look for new versions" onChange={setLook} /></div>
        <div className="row time-auto"><div><b>Update by itself</b><small>{auto ? SYSTEM === 'windows' ? 'New versions download without asking. They install when you restart the app from here.' : 'New versions install without asking. They run after the next start of the app.' : 'Off. The app tells you about a new version and asks.'}</small></div><Switch on={auto} label="Update by itself" onChange={setAuto} /></div>
      </div>
      <p className="hint">The app installs only what is signed with its own key. Your devices, passwords and settings stay as they are.{isMac && ' Your Mac may ask again if Pi Remote may use the keychain and the local network.'}</p>
    </Page>
  )
}
