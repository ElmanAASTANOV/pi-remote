import { say } from '../language'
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
    <div className={part > 0 && part < 1 ? 'meter' : 'meter busy'} role="progressbar" aria-label={say('updateCard.download')} aria-valuenow={Math.round(part * 100)}><i style={{ width: `${part * 100}%` }} /></div>
    <small>{part < 1 ? say('updateCard.downloading', { part: Math.round(part * 100) }) : say('updateCard.puttingPlace')}</small>
  </div>
)

/** Speaks up in the corner when there is a new version, over the list of devices and the desktop. */
export function UpdateCard() {
  const { open, version, newer, step, part, problem, auto } = useUpdate()
  if (!open) return null
  const title = step === 'ready' ? say(SYSTEM === 'windows' ? 'updateCard.isReady' : 'updateCard.isInstalled', { version: newer?.version }) : newer ? say('updateCard.piRemoteOut', { version: newer.version }) : step === 'looking' ? say('updateCard.lookingNewVersion') : problem ? say('updateCard.noAnswerAboutUpdates') : say('updateCard.haveNewestVersion')
  return (
    <section className="update-card" role="status" aria-label={say('updateCard.appUpdate')}>
      <header>
        <span className="update-sign"><Logo size={26} /></span>
        <div><b>{title}</b><small>{step === 'ready' ? SYSTEM === 'windows' ? say('updateCard.getsInstalledWhenApp') : say('updateCard.runsAfterRestartApp') : say('updateCard.youHave', { version })}</small></div>
        <button className="x" aria-label={say('updateCard.hide')} onClick={hideCard}><Icon name="close" size={13} /></button>
      </header>
      {newer && step === 'idle' && <News notes={newer.notes} />}
      {step === 'loading' && <Loading part={part} />}
      {problem && <p className="problem" role="alert">{problem}</p>}
      {newer && step === 'idle' && (
        <div className="with-switch"><span>{say('updateCard.updateByItself')}<small>{say('updateCard.fromNowWithoutAsking')}</small></span><Switch on={auto} label={say('updateCard.updateByItself')} onChange={setAuto} /></div>
      )}
      {step === 'idle' && newer && <div className="buttons"><button onClick={hideCard}>{say('updateCard.notNow')}</button><button className="primary" onClick={() => void installAndStart()}>{problem ? say('updateCard.tryAgain') : say('updateCard.update')}</button></div>}
      {step === 'idle' && !newer && problem && <div className="buttons"><button className="primary" onClick={() => void look(true)}>{say('updateCard.tryAgain')}</button></div>}
      {step === 'ready' && <div className="buttons"><button onClick={hideCard}>{say('updateCard.later')}</button><button className="primary" onClick={restartApp}>{say('updateCard.restartApp')}</button></div>}
    </section>
  )
}

/** Under the list of devices, since the settings only open with a device. */
export function VersionLine() {
  const { version, newer } = useUpdate()
  return version && <button className="version-line" onClick={() => (newer ? useUpdate.setState({ open: true }) : void lookByHand())}>{newer ? say('updateCard.isOut', { version, newer: newer.version }) : say('updateCard.piRemote', { version })}</button>
}
