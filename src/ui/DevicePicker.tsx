import { useEffect, useState, type FormEvent } from 'react'
import { rich, say } from '../language'
import { backend, toSshError, type Device, type DeviceForm, type DeviceSettings } from '../backend'
import { leaveDevice, loadDevices, openDevice, useApp } from '../store'
import { explain } from './errors'
import { Icon } from './icons'
import { PasswordBox, Remember } from './PasswordBox'
import { VersionLine } from './UpdateCard'

export function DevicePicker() {
  const { devices, listError, device: opening, reading, error, hostKey, login } = useApp()
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<Device | null>(null)
  const showForm = adding || (devices?.length === 0 && !listError)
  const problem = error && !hostKey && !login && !reading && opening ? explain(error, opening) : null

  return (
    <main className="picker">
      <div className="drag" data-tauri-drag-region />
      {editing ? <EditForm key={editing.id} device={editing} onDone={() => setEditing(null)} /> : (
        <section className="panel">
          <h1>{say('devicePicker.chooseDevice')}</h1>
          {listError && <p className="problem">{listError}</p>}
          <ul className="devices">
            {devices?.map((d) => (
              <DeviceRow key={d.id} device={d} busy={opening?.id === d.id && reading} blocked={reading} onEdit={() => { setAdding(false); setEditing(d) }} />
            ))}
          </ul>
          {problem && (
            <div className="problem" role="alert">
              <strong>{problem.title}</strong>
              <p>{problem.advice}</p>
              <pre>{error!.message}</pre>
            </div>
          )}
          {showForm ? (
            <AddForm onDone={() => setAdding(false)} canCancel={!!devices?.length} />
          ) : (
            devices && <button className="quiet" onClick={() => setAdding(true)}><Icon name="plus" size={16} /> {say('devicePicker.addDevice')}</button>
          )}
        </section>
      )}
      <VersionLine />
    </main>
  )
}

/** A host of the SSH config keeps its id when its settings are changed here. */
const inConfig = (d: Device) => d.id.startsWith('config:')

function DeviceRow({ device, busy, blocked, onEdit }: { device: Device; busy: boolean; blocked: boolean; onEdit: () => void }) {
  const address = `${device.user ? `${device.user}@` : ''}${device.address ?? device.target}${device.port ? `:${device.port}` : ''}`
  const detail = device.source === 'config' ? say('devicePicker.fromSshConfig') : address
  return (
    <li>
      <button className="device" disabled={blocked && !busy} onClick={() => !busy && void openDevice(device)}>
        <span className="device-glyph"><Icon name="board" size={22} /></span>
        <span className="device-text"><b>{device.name}</b><small>{busy ? say('devicePicker.connecting') : detail}</small></span>
        {busy ? <span className="spinner" /> : <Icon name="chevron" size={16} />}
      </button>
      {busy ? <button className="side" onClick={leaveDevice}>{say('devicePicker.stop')}</button> : (
        <button className="side icon" disabled={blocked} aria-label={say('devicePicker.settingsOf', { name: device.name })} title={say('devicePicker.connectionSettings')} onClick={onEdit}><Icon name="edit" size={16} /></button>
      )}
    </li>
  )
}

const plain = { autoComplete: 'off', autoCapitalize: 'off', autoCorrect: 'off', spellCheck: false } as const
const portOf = (text: string) => (text ? Number(text) : null)

/** The fields that a new device and a known one share. */
function Fields({ start, hints }: { start?: { target: string; user: string; port: string; name: string }; hints?: DeviceSettings }) {
  return (
    <>
      <label className="wide">{say('devicePicker.address')}<input name="target" defaultValue={start?.target} placeholder="raspberrypi.local" required autoFocus {...plain} /></label>
      <label>{say('devicePicker.user')}<input name="user" defaultValue={start?.user} placeholder={hints?.user ?? 'pi'} {...plain} /></label>
      <label>{say('devicePicker.port')}<input name="port" type="number" min={1} max={65535} defaultValue={start?.port} placeholder={String(hints?.port ?? 22)} /></label>
      <label className="wide">{say('devicePicker.nameOptional')}<input name="name" defaultValue={start?.name} placeholder={say('devicePicker.livingRoomPi')} autoComplete="off" /></label>
    </>
  )
}

function read(form: HTMLFormElement): DeviceForm {
  const data = new FormData(form)
  const text = (key: string) => String(data.get(key) ?? '').trim()
  return { name: text('name'), target: text('target'), user: text('user') || null, port: portOf(text('port')) }
}

function EditForm({ device, onDone }: { device: Device; onDone: () => void }) {
  const [settings, setSettings] = useState<DeviceSettings | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [password, setPassword] = useState('')
  /** Until somebody types, the saved password stays as it is. */
  const [typed, setTyped] = useState(false)
  const failed = (e: unknown) => setProblem(toSshError(e).message)
  useEffect(() => void backend.deviceSettings(device.id).then(setSettings, failed), [device.id])

  useEffect(() => {
    const leave = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onDone()
    addEventListener('keydown', leave)
    return () => removeEventListener('keydown', leave)
  }, [busy, onDone])

  async function finish(work: Promise<void>) {
    setBusy(true)
    setProblem(null)
    try {
      await work
      useApp.setState({ device: null, error: null }) // what went wrong before the change no longer counts
      await loadDevices()
      onDone()
    } catch (e) {
      failed(e)
      setBusy(false)
    }
  }
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    void finish(backend.editDevice(device.id, read(e.currentTarget), typed ? password : null))
  }
  const config = inConfig(device)
  const start = settings && {
    target: config ? settings.address : device.target,
    user: config ? settings.user : device.user ?? '',
    port: config ? String(settings.port) : device.port ? String(device.port) : '',
    name: device.name === device.target ? '' : device.name,
  }
  const kept = !!settings?.password && !typed
  return (
    <section className="panel">
      <h1>{device.name}</h1>
      {config && <p className="dim">{say('devicePicker.deviceComesFromSsh')}</p>}
      {!start ? (problem ? <p className="problem" role="alert">{problem}</p> : <span className="spinner" />) : (
        <form className="add" onSubmit={submit}>
          <Fields start={start} hints={settings} />
          <div className="wide field-group">
            <PasswordBox label={say('devicePicker.password')} value={password} hint={kept ? '••••••••' : say('devicePicker.noneSaved')} onChange={(text) => { setPassword(text); setTyped(true) }}
              fetch={kept && !password ? () => backend.savedPassword(device.id).then((p) => setPassword(p ?? ''), failed) : undefined} />
            <small>{kept ? <>{rich('devicePicker.savedDelete', { link: (words) => <button type="button" className="link" onClick={() => { setPassword(''); setTyped(true) }}>{words}</button> })}</>
              : settings.password && !password ? say('devicePicker.getsDeletedWhenSave')
              : say('devicePicker.goesIntoWithoutOne')}</small>
          </div>
          {problem && <p className="problem wide" role="alert">{problem}</p>}
          <div className="buttons wide">
            {device.source === 'saved' && <button type="button" className="danger first" disabled={busy} onClick={() => void finish(backend.removeDevice(device.id))}>{config ? say('devicePicker.undoChanges') : say('devicePicker.removeDevice')}</button>}
            <button type="button" disabled={busy} onClick={onDone}>{say('devicePicker.cancel')}</button>
            <button className="primary" disabled={busy}>{say('devicePicker.save')}</button>
          </div>
        </form>
      )}
      {!start && problem && <div className="buttons"><button onClick={onDone}>{say('devicePicker.back')}</button></div>}
    </section>
  )
}

function AddForm({ onDone, canCancel }: { onDone: () => void; canCancel: boolean }) {
  const [problem, setProblem] = useState<string | null>(null)
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(true)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    try {
      const device = await backend.addDevice(read(e.currentTarget))
      if (password) await backend.signInWith(device.id, password, remember)
      await loadDevices()
      onDone()
      void openDevice(device)
    } catch (err) {
      setProblem(toSshError(err).message)
    }
  }
  return (
    <form className="add" onSubmit={submit}>
      <Fields />
      <div className="wide field-group">
        <PasswordBox label={say('devicePicker.passwordOptional')} value={password} hint={say('devicePicker.leaveEmptyUseSsh')} onChange={setPassword} />
        {password && <Remember on={remember} set={setRemember} />}
      </div>
      {problem && <p className="problem wide" role="alert">{problem}</p>}
      <div className="buttons wide">
        {canCancel && <button type="button" onClick={onDone}>{say('devicePicker.cancel')}</button>}
        <button className="primary">{say('devicePicker.addConnect')}</button>
      </div>
    </form>
  )
}
