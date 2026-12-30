/** New versions of this app: from what you have to what is out, in four steps. */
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
  const title = step === 'loading' ? `${Math.round(part * 100)} percent are here` : step === 'checking' ? 'Checking who made it' : step === 'placing' ? 'Your phone installs it' : step === 'ready' ? `${newer?.version} is here` : newer ? `${newer.version} is out` : step === 'looking' ? 'Looking on GitHub…' : s.lookedAt ? 'You have the newest version' : 'Pi Remote on this phone'
  const text = step === 'loading' && newer?.size ? `${bytes(newer.size * part)} of ${bytes(newer.size)}` : step === 'placing' ? 'The app closes in a moment. Open it again after that.' : step === 'ready' ? 'Downloaded and checked' : newer ? (newer.size ? `${bytes(newer.size)} from GitHub` : 'From GitHub') : s.lookedAt ? `Asked GitHub ${age(Date.now() - s.lookedAt)}` : 'New versions come from GitHub'
  return (
    <>
      <Bar title="App updates" note="Pi Remote on this phone" onBack={onClose} />
      <Scroll onRefresh={() => lookNow(true)}>
        <section className={newer ? 'update-card' : 'update-card alone'}>
          <div className="chips-way" aria-hidden="true">
            <span className="chip-old"><Icon name="cpu" size={32} />{version}</span>
            {newer && <><i className={busy ? 'update-flow busy' : 'update-flow'}><i style={{ transform: `scaleX(${step === 'loading' ? part : step === 'idle' || step === 'looking' ? 0 : 1})` }} /></i><span className="chip-new"><Icon name="cpu" size={32} />{newer.version}</span></>}
          </div>
          <div role="status"><h2>{title}</h2><p>{text}</p></div>
          {newer && !stuck && <button className="update-go" disabled={step === 'loading' || step === 'checking' || step === 'looking'} onClick={() => { buzz(10); void update() }}>{busy ? <i className="spinner" /> : <Icon name={step === 'ready' ? 'phone' : 'download'} size={21} />}{step === 'loading' ? 'Downloading' : step === 'checking' ? 'Checking' : step === 'placing' ? 'Ask me again' : step === 'ready' ? 'Install now' : problem ? 'Try again' : 'Update now'}</button>}
          {!newer && <button className="update-go" disabled={step === 'looking'} onClick={() => { buzz(10); void lookNow(true) }}>{step === 'looking' ? <i className="spinner" /> : <Icon name="refresh" size={21} />}Look now</button>}
        </section>
        {problem && <p className="problem after-map" role="alert">{problem}</p>}
        {stuck && <div className="card told"><b>This copy can’t update itself</b><p>It was built on a computer to try it out, so your phone takes nothing from GitHub in its place. Install the next one the same way.</p><p>To change to the one from GitHub, you would have to remove this app first. Your devices, passwords and backups on this phone would go with it.</p></div>}
        {newer && !stuck && (
          <ol className="card gates">
            <Gate at={0} now={step === 'ready' || step === 'placing' ? 2 : AT[step]} on={step === 'loading'} icon="download" title="Download" text="Pi-Remote.apk, from the newest release" />
            <Gate at={1} now={AT[step]} on={step === 'checking'} icon="key" title="Check who made it" text="It must have the key of Pi Remote" />
            <Gate at={2} now={AT[step]} on={step === 'placing'} icon="phone" title="Your phone installs it" text={facts?.quiet ? 'Android may ask you once more' : 'Android asks you once more'} />
            <Gate at={3} now={AT[step]} on={false} icon="refresh" title="Open the app again" text="Your devices, passwords and backups stay. Open terminals end" />
          </ol>
        )}
        {newer && notes(newer.notes).length > 0 && <Group title={`New in ${newer.version}`}><ul className="card news">{notes(newer.notes).map((n) => <li key={n}><Icon name="check" size={18} />{n}</li>)}</ul></Group>}
        <div className="card list after-map">
          <SwitchRow title="Look for new versions" note="Asks GitHub at the start and twice a day" on={s.look} onChange={(look) => wish({ look })} />
          <SwitchRow title="Update by itself" note={facts?.quiet === false ? 'Gets it by itself, and then Android asks you' : 'Installs while you don’t use the app'} on={s.auto} disabled={!!facts?.tryout} onChange={(auto) => wish({ auto })} />
          <SwitchRow title="Only over Wi-Fi" note="Saves your mobile data" on={s.wifiOnly} onChange={(wifiOnly) => wish({ wifiOnly })} />
        </div>
        {newer && !busy && <p className="skip-line">{s.skip === newer.version ? <><span>You hear again when the next one is out.</span><TextButton onClick={() => wish({ skip: null })}>Tell me about {newer.version}</TextButton></> : <TextButton onClick={() => wish({ skip: newer.version })}>Skip {newer.version}</TextButton>}</p>}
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
    <Sheet label="Allow updates" onClose={notNow}>
      <div className="sheet-form">
        <h2>One time only: allow updates</h2>
        <p className="lead">Your phone wants to know if Pi Remote may install apps. Turn this on in its settings, then come back. It counts only for Pi Remote, and you can take it back.</p>
        <div className="card list"><div className="row"><Badge icon="download" tint="green" /><span className="row-text"><b>Allow from this source</b><small>It has this name there, or one close to it</small></span><span className="switch" aria-hidden="true" aria-checked="true"><i /></span></div></div>
        <div className="answers"><button type="button" className="soft" onClick={notNow}>Not now</button><button type="button" className="strong" onClick={() => void allow()}>Open settings</button></div>
      </div>
    </Sheet>
  )
}
