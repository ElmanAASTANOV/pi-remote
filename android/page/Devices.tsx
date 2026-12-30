/** The first page: your devices, and the form for a new one. */
import { useEffect, useState, type FormEvent } from 'react'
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
        <div className="scene"><Picture id={wallpaper === 'own' ? 'dusk' : wallpaper} /><div className="scene-words"><Logo size={34} /><h1>Pi Remote</h1></div></div>
        <div className="over-scene">
          {listError && <p className="problem">{listError}</p>}
          {devices?.length === 0 && (
            <section className="welcome"><h2>Your Pi, in your hand</h2><p>Add a Raspberry Pi or another Linux device that has SSH turned on. Nothing gets installed on it.</p></section>
          )}
          {!!devices?.length && <h2 className="head">Devices</h2>}
          <ul className="device-list">
            {devices?.map((d) => {
              const mine = opening?.id === d.id
              const busy = mine && reading
              return (
                <li key={d.id} className={mine && problem ? 'failed' : ''}>
                  <button className="device" disabled={reading && !busy} onClick={() => !busy && void openDevice(d)}>
                    <span className={busy ? 'device-sign busy' : 'device-sign'}><Icon name="board" size={30} /></span>
                    <span className="row-text"><b>{d.name}</b><small>{busy ? 'Connecting…' : `${d.user ? `${d.user}@` : ''}${d.address ?? d.target}${d.port ? `:${d.port}` : ''}`}</small></span>
                  </button>
                  {busy ? <button className="text-button" onClick={leaveNow}>Stop</button> : <IconButton icon="gear" label={`Settings of ${d.name}`} onClick={() => setForm(d)} />}
                  {mine && problem && losesAnswers(error!.message) && <Lost device={d} again={() => void openDevice(d)} />}
                  {mine && problem && !losesAnswers(error!.message) && (
                    <div className="device-problem" role="alert">
                      <b>{problem.title}</b><p>{problem.advice}</p>
                      {!problem.known && <pre>{error!.message}</pre>}
                      <button className="soft" onClick={() => void openDevice(d)}>Try again</button>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
          {!devices && <Spinner text="Reading your devices…" />}
          {version && <button className="text-button version-line" onClick={() => setUpdates(true)}>Pi Remote {version}{news && `, ${news.version} is out`}</button>}
        </div>
      </Scroll>
      <footer className="thumb"><button className="strong wide" disabled={reading} onClick={() => setForm('new')}><Icon name="plus" size={22} /> Add a device</button></footer>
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
      tell({ text: `${device.name} now gets through on every Wi-Fi.` })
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
      <b>Your network loses its answers</b>
      <p>{device.name} lets you in, but marks what it sends as background traffic, and this network drops that. The app can tell it to stop marking.</p>
      <p>It takes the administrator password. If it doesn't help, the device takes the change back by itself.</p>
      {problem && <p className="problem">{problem}</p>}
      <div className="lost-do"><button className="strong" disabled={busy} onClick={() => void fix()}>{busy && <i className="spinner" />}{busy ? 'Fixing it…' : 'Fix it'}</button><button className="soft" disabled={busy} onClick={again}>Try again</button></div>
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
    title: `Remove ${device!.name} from this phone?`,
    text: 'The device itself stays as it is. You can add it again at any time.',
    answers: [{ label: 'Cancel' }, { label: 'Remove', run: () => void backend.removeDevice(device!.id).then(() => { useApp.setState({ device: null, error: null }); return loadDevices() }).then(onDone, failed) }],
  })
  const hint = kept && !typed ? 'A password is saved' : 'Empty: use the key of this phone'
  return (
    <form className="form-page" onSubmit={(e) => void submit(e)}>
      <header className="bar">
        <IconButton icon="close" label="Close" onClick={onDone} />
        <div className="bar-title"><h1>{device ? device.name : 'Add a device'}</h1></div>
        {device && <IconButton icon="trash" label="Remove this device" onClick={remove} />}
      </header>
      <Scroll>
        <div className="fields">
          <Field label="Address" kind="url" hint="raspberrypi.local" value={target} onChange={setTarget} focus={!device} required />
          <div className="two"><Field label="User" hint="pi" value={user} onChange={setUser} /><Field label="Port" kind="numeric" hint="22" value={port} onChange={(t) => setPort(t.replace(/\D/g, ''))} /></div>
          <PasswordField value={password} hint={hint} onChange={(t) => { setPassword(t); setTyped(true) }} fetch={kept && !typed ? () => backend.savedPassword(device!.id).then((p) => setPassword(p ?? ''), failed) : undefined} />
          {!device && password && <div className="line"><span>Keep it safe on this phone</span><Switch on={remember} label="Keep it safe on this phone" onChange={setRemember} /></div>}
          {kept && !typed && <button type="button" className="text-button" onClick={() => { setPassword(''); setTyped(true) }}>Forget the saved password</button>}
          <Field label="Name (optional)" hint="Living room Pi" value={name} onChange={setName} />
          {problem && <p className="problem" role="alert">{problem}</p>}
        </div>
      </Scroll>
      <footer className="thumb"><button className="strong wide" disabled={busy || !target.trim()}>{busy ? <Spinner text="One moment…" /> : device ? 'Save' : 'Add and connect'}</button></footer>
    </form>
  )
}
