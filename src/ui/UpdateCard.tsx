import { restartApp } from '../store'
import { hideCard, installAndStart, look, lookByHand, setAuto, useUpdate } from '../update'
import { Icon, Logo } from './icons'
import { Switch } from './settings/parts'
import { SYSTEM } from '../system'

/** What is new, one line for each change. */
export const News = ({ notes }: { notes: string }) => {
  const lines = notes.split('\n').map((l) => l.replace(/^\s*[-*]\s*/, '').trim()).filter(Boolean)
  return lines.length > 0 && <ul className="news">{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
}

export const Loading = ({ part }: { part: number }) => (
  <div className="update-load">
    <div className={part > 0 && part < 1 ? 'meter' : 'meter busy'} role="progressbar" aria-label="Download" aria-valuenow={Math.round(part * 100)}><i style={{ width: `${part * 100}%` }} /></div>
    <small>{part < 1 ? `Downloading, ${Math.round(part * 100)}%` : 'Putting it in place…'}</small>
  </div>
)

/** Speaks up in the corner when there is a new version, over the list of devices and the desktop. */
export function UpdateCard() {
  const { open, version, newer, step, part, problem, auto } = useUpdate()
  if (!open) return null
  const title = step === 'ready' ? `Pi Remote ${newer?.version} is ${SYSTEM === 'windows' ? 'ready' : 'installed'}` : newer ? `Pi Remote ${newer.version} is out` : step === 'looking' ? 'Looking for a new version…' : problem ? 'No answer about updates' : 'You have the newest version'
  return (
    <section className="update-card" role="status" aria-label="App update">
      <header>
        <span className="update-sign"><Logo size={26} /></span>
        <div><b>{title}</b><small>{step === 'ready' ? SYSTEM === 'windows' ? 'It gets installed when the app restarts.' : 'It runs after a restart of the app.' : `You have ${version}.`}</small></div>
        <button className="x" aria-label="Hide" onClick={hideCard}><Icon name="close" size={13} /></button>
      </header>
      {newer && step === 'idle' && <News notes={newer.notes} />}
      {step === 'loading' && <Loading part={part} />}
      {problem && <p className="problem" role="alert">{problem}</p>}
      {newer && step === 'idle' && (
        <div className="with-switch"><span>Update by itself<small>From now on, without asking</small></span><Switch on={auto} label="Update by itself" onChange={setAuto} /></div>
      )}
      {step === 'idle' && newer && <div className="buttons"><button onClick={hideCard}>Not now</button><button className="primary" onClick={() => void installAndStart()}>{problem ? 'Try again' : 'Update'}</button></div>}
      {step === 'idle' && !newer && problem && <div className="buttons"><button className="primary" onClick={() => void look(true)}>Try again</button></div>}
      {step === 'ready' && <div className="buttons"><button onClick={hideCard}>Later</button><button className="primary" onClick={restartApp}>Restart app</button></div>}
    </section>
  )
}

/** Under the list of devices, since the settings only open with a device. */
export function VersionLine() {
  const { version, newer } = useUpdate()
  return version && <button className="version-line" onClick={() => (newer ? useUpdate.setState({ open: true }) : void lookByHand())}>Pi Remote {version}{newer && `, ${newer.version} is out`}</button>
}
