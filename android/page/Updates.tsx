/** New versions of this app: from what you have to what is out, in four steps. */
import { say } from '../../src/language'
import { age, bytes } from '../../src/format'
import { Icon, type IconName } from '../../src/ui/icons'
import { useBack } from './nav'
import { Badge, Bar, buzz, Group, Scroll, Sheet, SwitchRow, TextButton } from './parts'
import { allow, lookNow, notNow, update, useUpdates, wish } from './versions'

const AT = { idle: 0, looking: 0, loading: 0, checking: 1, ready: 2, placing: 2 }

export function UpdatesPage({ onClose }: { onClose?: () => void }) {
  const s = useUpdates()
  const { version, newer, step, part, problem, facts } = s
  useBack(!!onClose, () => onClose!())
  const busy = step === 'loading' || step === 'checking' || step === 'placing'
  const stuck = !!newer && !!facts?.tryout
  const title = step === 'loading' ? say('updates.percentAreHere', { part: Math.round(part * 100) }) : step === 'checking' ? say('updates.checkingWhoMade') : step === 'placing' ? say('updates.phoneInstalls') : step === 'ready' ? say('updates.isHere', { version: newer?.version }) : newer ? say('settings.isOut', { version: newer.version }) : step === 'looking' ? say('updates.lookingGithub') : s.lookedAt ? say('updateCard.haveNewestVersion') : say('updates.piRemotePhone')
  const text = step === 'loading' && newer?.size ? say('shop.of', { size: bytes(newer.size * part), size2: bytes(newer.size) }) : step === 'placing' ? say('updates.appClosesMomentOpen') : step === 'ready' ? say('updates.downloadedChecked') : newer ? (newer.size ? say('updates.fromGithub', { size: bytes(newer.size) }) : say('updates.fromGithub2')) : s.lookedAt ? say('updates.askedGithub', { now: age(Date.now() - s.lookedAt) }) : say('updates.newVersionsComeFrom')
  return (
    <>
      <Bar title={say('updates.appUpdates')} note={say('updates.piRemotePhone')} onBack={onClose} />
      <Scroll onRefresh={() => lookNow(true)}>
        <section className={newer ? 'update-card' : 'update-card alone'}>
          <div className="chips-way" aria-hidden="true">
            <span className="chip-old"><Icon name="cpu" size={32} />{version}</span>
            {newer && <><i className={busy ? 'update-flow busy' : 'update-flow'}><i style={{ transform: `scaleX(${step === 'loading' ? part : step === 'idle' || step === 'looking' ? 0 : 1})` }} /></i><span className="chip-new"><Icon name="cpu" size={32} />{newer.version}</span></>}
          </div>
          <div role="status"><h2>{title}</h2><p>{text}</p></div>
          {newer && !stuck && <button className="update-go" disabled={step === 'loading' || step === 'checking' || step === 'looking'} onClick={() => { buzz(10); void update() }}>{busy ? <i className="spinner" /> : <Icon name={step === 'ready' ? 'phone' : 'download'} size={21} />}{step === 'loading' ? say('shop.downloading') : step === 'checking' ? say('updates.checking') : step === 'placing' ? say('updates.askMeAgain') : step === 'ready' ? say('updates.installNow') : problem ? say('updates.tryAgain') : say('updates.updateNow')}</button>}
          {!newer && <button className="update-go" disabled={step === 'looking'} onClick={() => { buzz(10); void lookNow(true) }}>{step === 'looking' ? <i className="spinner" /> : <Icon name="refresh" size={21} />}{say('updates.lookNow')}</button>}
        </section>
        {problem && <p className="problem after-map" role="alert">{problem}</p>}
        {stuck && <div className="card told"><b>{say('updates.copyCantUpdateItself')}</b><p>{say('updates.wasBuiltComputerTry')}</p><p>{say('updates.changeOneFromGithub')}</p></div>}
        {newer && !stuck && (
          <ol className="card gates">
            <Gate at={0} now={step === 'ready' || step === 'placing' ? 2 : AT[step]} on={step === 'loading'} icon="download" title={say('updates.download')} text={say('updates.piRemoteApkFrom')} />
            <Gate at={1} now={AT[step]} on={step === 'checking'} icon="key" title={say('updates.checkWhoMade')} text={say('updates.mustHaveKeyPi')} />
            <Gate at={2} now={AT[step]} on={step === 'placing'} icon="phone" title={say('updates.phoneInstalls')} text={facts?.quiet ? say('updates.androidMayAskOnce') : say('updates.androidAsksOnceMore')} />
            <Gate at={3} now={AT[step]} on={false} icon="refresh" title={say('updates.openAppAgain')} text={say('updates.devicesPasswordsBackupsStay')} />
          </ol>
        )}
        {newer && notes(newer.notes).length > 0 && <Group title={say('store.newIn', { version: newer.version })}><ul className="card news">{notes(newer.notes).map((n) => <li key={n}><Icon name="check" size={18} />{n}</li>)}</ul></Group>}
        <div className="card list after-map">
          <SwitchRow title={say('updates.lookNewVersions')} note={say('updates.asksGithubStartTwice')} on={s.look} onChange={(look) => wish({ look })} />
          <SwitchRow title={say('updates.updateByItself')} note={facts?.quiet === false ? say('updates.getsByItselfThen') : say('updates.installsWhileDontUse')} on={s.auto} disabled={!!facts?.tryout} onChange={(auto) => wish({ auto })} />
          <SwitchRow title={say('updates.onlyOverWiFi')} note={say('updates.savesMobileData')} on={s.wifiOnly} onChange={(wifiOnly) => wish({ wifiOnly })} />
        </div>
        {newer && !busy && <p className="skip-line">{s.skip === newer.version ? <><span>{say('updates.hearAgainWhenNext')}</span><TextButton onClick={() => wish({ skip: null })}>{say('updates.tellMeAbout', { version: newer.version })}</TextButton></> : <TextButton onClick={() => wish({ skip: newer.version })}>{say('updates.skip', { version: newer.version })}</TextButton>}</p>}
      </Scroll>
    </>
  )
}
const notes = (text: string) => text.split('\n').map((l) => l.replace(/^\s*[-*]\s*/, '').trim()).filter(Boolean)

function Gate({ at, now, on, icon, title, text }: { at: number; now: number; /** At work on it. */ on: boolean; icon: IconName; title: string; text: string }) {
  const done = now > at
  return <li className={done ? 'done' : on ? 'on' : ''}><span>{on ? <i className="spinner" /> : <Icon name={done ? 'check' : icon} size={20} />}</span><p><b>{title}</b><small>{text}</small></p></li>
}

/** Android lets an app install others, and so itself, only if the user turned that on. */
export function AllowSheet() {
  const shown = useUpdates((s) => s.allow)
  if (!shown) return null
  return (
    <Sheet label={say('updates.allowUpdates')} onClose={notNow}>
      <div className="sheet-form">
        <h2>{say('updates.oneTimeOnlyAllow')}</h2>
        <p className="lead">{say('updates.phoneWantsKnowIf')}</p>
        <div className="card list"><div className="row"><Badge icon="download" tint="green" /><span className="row-text"><b>{say('updates.allowFromSource')}</b><small>{say('updates.hasNameThereOr')}</small></span><span className="switch" aria-hidden="true" aria-checked="true"><i /></span></div></div>
        <div className="answers"><button type="button" className="soft" onClick={notNow}>{say('flue.notNow')}</button><button type="button" className="strong" onClick={() => void allow()}>{say('updates.openSettings')}</button></div>
      </div>
    </Sheet>
  )
}
