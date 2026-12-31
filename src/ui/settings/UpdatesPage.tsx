import { say, sentences } from '../../language'
import { age } from '../../format'
import { restartApp } from '../../store'
import { installAndStart, look, setAuto, setLook, useUpdate } from '../../update'
import { useNow } from '../Desktop'
import { Logo } from '../icons'
import { Loading, News } from '../UpdateCard'
import { Page, Switch } from './parts'
import { SYSTEM, isMac } from '../../system'

/** The version of this app, and how it gets a new one. */
export function UpdatesPage() {
  const { version, newer, step, part, problem, lookedAt, look: looks, auto } = useUpdate()
  const now = useNow(30_000)
  const state = step === 'ready' ? SYSTEM === 'windows' ? say('updates.versionHereGetsInstalled', { version: newer?.version }) : say('updates.versionInstalledRunsAfter', { version: newer?.version })
    : newer ? say('updates.versionOut', { version: newer.version })
    : step === 'looking' ? say('updates.lookingNewVersion')
    : lookedAt ? say('updates.newestVersionChecked', { age: age(Math.max(0, now - lookedAt)) }) : say('updates.notCheckedYet')
  return (
    <Page icon="refresh" tint="slate" title={say('updates.appUpdates')} about={say('updates.newVersionsPiRemote')}>
      <section className="hero-card update-hero">
        <span className="update-sign"><Logo size={44} /></span>
        <div><h3>{say('updates.piRemote', { version })}</h3><p>{state}</p></div>
        {step === 'ready' ? <button className="pill" onClick={restartApp}>{say('updates.restartApp')}</button>
          : newer ? <button className="pill" disabled={step !== 'idle'} onClick={() => void installAndStart()}>{problem ? say('updates.tryAgain') : say('updates.update')}</button>
          : <button className="pill" disabled={step !== 'idle'} onClick={() => void look(true)}>{say('updates.checkNow')}</button>}
      </section>
      {step === 'loading' && <Loading part={part} />}
      {problem && <p className="problem" role="alert">{problem}</p>}
      {newer && newer.notes && <><h3 className="over">{say('updates.whatNew', { version: newer.version })}</h3><div className="group"><News notes={newer.notes} /></div></>}
      <div className="group">
        <div className="row time-auto"><div><b>{say('updates.lookNewVersions')}</b><small>{say('updates.asksGithubWhenApp')}</small></div><Switch on={looks} label={say('updates.lookNewVersions')} onChange={setLook} /></div>
        <div className="row time-auto"><div><b>{say('updates.updateByItself')}</b><small>{auto ? SYSTEM === 'windows' ? say('updates.newVersionsDownloadWithout') : say('updates.newVersionsInstallWithout') : say('updates.offAppTellsAbout')}</small></div><Switch on={auto} label={say('updates.updateByItself')} onChange={setAuto} /></div>
      </div>
      <p className="hint">{sentences(say('updates.onlySigned'), isMac && say('updates.macMayAsk'))}</p>
    </Page>
  )
}
