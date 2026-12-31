/** The first page: your devices, and the form for a new one. */
import { useEffect, useState, type FormEvent } from 'react'
import { say } from '../../src/language'
import { backend, toSshError, type Device, type DeviceForm } from '../../src/backend'
import { ask, leaveNow, loadDevices, onDevice, openDevice, tell, useApp } from '../../src/store'
import { useWallpaper } from '../../src/wallpaper'
import { explain } from '../../src/ui/errors'
import { Icon, Logo } from '../../src/ui/icons'
import { Picture } from '../../src/ui/Picture'
import { useBack } from './nav'
import { buzz, Field, IconButton, PasswordField, Scroll, Spinner, Switch } from './parts'
import { losesAnswers, stopMarks } from './phone'
import { UpdatesPage } from './Updates'
import { useNews, useUpdates } from './versions'

export function Devices() {
  const { devices, listError, device: opening, reading, error, hostKey, login } = useApp()
  const wallpaper = useWallpaper((s) => s.id)
  const [form, setForm] = useState<Device | 'new' | null>(null)
  const problem = error && !hostKey && !login && !reading && opening ? explain(error, opening) : null
  const news = useNews()
  const version = useUpdates((s) => s.version)
  const [updates, setUpdates] = useState(false)
  if (updates) return <main className="page"><UpdatesPage onClose={() => setUpdates(false)} /></main>
  if (form) return <DeviceForm device={form === 'new' ? null : form} onDone={() => setForm(null)} />
  return (
    <main className="devices-page">
      <Scroll>
        <div className="scene"><Picture id={wallpaper === 'own' ? 'dusk' : wallpaper} /><div className="scene-words"><Logo size={34} /><h1>{'Pi Remote'}</h1></div></div>
        <div className="over-scene">
          {listError && <p className="problem">{listError}</p>}
          {devices?.length === 0 && (
            <section className="welcome"><h2>{say('devices.piHand')}</h2><p>{say('devices.addRaspberryPiOr')}</p></section>
          )}
          {!!devices?.length && <h2 className="head">{say('devices.devices')}</h2>}
          <ul className="device-list">
            {devices?.map((d) => {
              const mine = opening?.id === d.id
              const busy = mine && reading
              return (
                <li key={d.id} className={mine && problem ? 'failed' : ''}>
                  <button className="device" disabled={reading && !busy} onClick={() => !busy && void openDevice(d)}>
                    <span className={busy ? 'device-sign busy' : 'device-sign'}><Icon name="board" size={30} /></span>
                    <span className="row-text"><b>{d.name}</b><small>{busy ? say('bluetooth.connecting') : `${d.user ? `${d.user}@` : ''}${d.address ?? d.target}${d.port ? `:${d.port}` : ''}`}</small></span>
                  </button>
                  {busy ? <button className="text-button" onClick={leaveNow}>{say('devicePicker.stop')}</button> : <IconButton icon="gear" label={say('devicePicker.settingsOf', { name: d.name })} onClick={() => setForm(d)} />}
                  {mine && problem && losesAnswers(error!.message) && <Lost device={d} again={() => void openDevice(d)} />}
                  {mine && problem && !losesAnswers(error!.message) && (
                    <div className="device-problem" role="alert">
                      <b>{problem.title}</b><p>{problem.advice}</p>
                      {!problem.known && <pre>{error!.message}</pre>}
                      <button className="soft" onClick={() => void openDevice(d)}>{say('appWindow.tryAgain')}</button>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
          {!devices && <Spinner text={say('devices.readingDevices')} />}
          {version && <button className="text-button version-line" onClick={() => setUpdates(true)}>{news ? say('devices.versionOut', { version, news: news.version }) : say('updateCard.piRemote', { version })}</button>}
        </div>
      </Scroll>
      <footer className="thumb"><button className="strong wide" disabled={reading} onClick={() => setForm('new')}><Icon name="plus" size={22} /> {say('devices.addDevice')}</button></footer>
    </main>
  )
}

/** Signing in works, but the answers get lost on the way. One setting on the device ends that. */
export function Lost({ device, again }: { device: Device; again: () => void }) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  async function fix() {
    setBusy(true)
    setProblem(null)
    try {
      await onDevice(device.user === 'root' ? null : 'root', stopMarks)
      buzz()
      tell({ text: say('devices.nowGetsThroughEvery', { name: device.name }) })
      again()
    } catch (e) {
      const { kind, message } = toSshError(e)
      if (kind !== 'stopped') { buzz(40); setProblem(message) }
      setBusy(false)
    }
  }
  return (
    <div className="device-problem lost" role="alert">
      <span className="lost-way" aria-hidden="true"><Icon name="phone" size={24} /><i /><Icon name="wifi" size={22} /><i className="cut" /><Icon name="board" size={24} /></span>
      <b>{say('devices.networkLosesAnswers')}</b>
      <p>{say('devices.letsButMarksWhat', { name: device.name })}</p>
      <p>{say('devices.takesAdministratorPasswordIf')}</p>
      {problem && <p className="problem">{problem}</p>}
      <div className="lost-do"><button className="strong" disabled={busy} onClick={() => void fix()}>{busy && <i className="spinner" />}{busy ? say('devices.fixingIt') : say('devices.fixIt')}</button><button className="soft" disabled={busy} onClick={again}>{say('appWindow.tryAgain')}</button></div>
    </div>
  )
}

/** Fills the screen, so that the keyboard leaves room for the fields. */
function DeviceForm({ device, onDone }: { device: Device | null; onDone: () => void }) {
  const [target, setTarget] = useState(device?.target ?? '')
  const [user, setUser] = useState(device?.user ?? '')
  const [port, setPort] = useState(device?.port ? String(device.port) : '')
  const [name, setName] = useState(device && device.name !== device.target ? device.name : '')
  const [password, setPassword] = useState('')
  const [typed, setTyped] = useState(false)
  const [kept, setKept] = useState(false)
  const [remember, setRemember] = useState(true)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useBack(true, onDone)
  const failed = (e: unknown) => { setProblem(toSshError(e).message); setBusy(false) }
  useEffect(() => { if (device) backend.deviceSettings(device.id).then((s) => setKept(!!s.password), failed) }, [device])

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setProblem(null)
    const form: DeviceForm = { target: target.trim(), user: user.trim() || null, port: port ? Number(port) : null, name: name.trim() }
    try {
      if (device) {
        await backend.editDevice(device.id, form, typed ? password : null)
        useApp.setState({ device: null, error: null })
        await loadDevices()
        return onDone()
      }
      const made = await backend.addDevice(form)
      if (password) await backend.signInWith(made.id, password, remember)
      await loadDevices()
      onDone()
      void openDevice(made)
    } catch (err) {
      failed(err)
    }
  }
  const remove = () => ask({
    title: say('devices.removeFromPhone', { name: device!.name }),
    text: say('devices.deviceItselfStaysAs'),
    answers: [{ label: say('actions.cancel') }, { label: say('devices.remove'), run: () => void backend.removeDevice(device!.id).then(() => { useApp.setState({ device: null, error: null }); return loadDevices() }).then(onDone, failed) }],
  })
  const hint = kept && !typed ? say('devices.passwordSaved') : say('devices.emptyUseKeyPhone')
  return (
    <form className="form-page" onSubmit={(e) => void submit(e)}>
      <header className="bar">
        <IconButton icon="close" label={say('devices.close')} onClick={onDone} />
        <div className="bar-title"><h1>{device ? device.name : say('devices.addDevice')}</h1></div>
        {device && <IconButton icon="trash" label={say('devices.removeDevice')} onClick={remove} />}
      </header>
      <Scroll>
        <div className="fields">
          <Field label={say('devicePicker.address')} kind="url" hint="raspberrypi.local" value={target} onChange={setTarget} focus={!device} required />
          <div className="two"><Field label={say('people.user')} hint="pi" value={user} onChange={setUser} /><Field label={say('devicePicker.port')} kind="numeric" hint="22" value={port} onChange={(t) => setPort(t.replace(/\D/g, ''))} /></div>
          <PasswordField value={password} hint={hint} onChange={(t) => { setPassword(t); setTyped(true) }} fetch={kept && !typed ? () => backend.savedPassword(device!.id).then((p) => setPassword(p ?? ''), failed) : undefined} />
          {!device && password && <div className="line"><span>{say('devices.keepSafePhone')}</span><Switch on={remember} label={say('devices.keepSafePhone')} onChange={setRemember} /></div>}
          {kept && !typed && <button type="button" className="text-button" onClick={() => { setPassword(''); setTyped(true) }}>{say('devices.forgetSavedPassword')}</button>}
          <Field label={say('devicePicker.nameOptional')} hint={say('devicePicker.livingRoomPi')} value={name} onChange={setName} />
          {problem && <p className="problem" role="alert">{problem}</p>}
        </div>
      </Scroll>
      <footer className="thumb"><button className="strong wide" disabled={busy || !target.trim()}>{busy ? <Spinner text={say('certificateParts.oneMoment')} /> : device ? say('site.save') : say('devicePicker.addConnect')}</button></footer>
    </form>
  )
}
