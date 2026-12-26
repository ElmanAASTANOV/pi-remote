import { useState, type FormEvent } from 'react'
import { backend, toSshError, type Device } from '../backend'
import { leaveDevice, loadDevices, openDevice, useApp } from '../store'
import { explain } from './errors'
import { Icon } from './icons'

export function DevicePicker() {
  const { devices, listError, device: opening, reading, error, hostKey, login } = useApp()
  const [adding, setAdding] = useState(false)
  const showForm = adding || (devices?.length === 0 && !listError)
  const problem = error && !hostKey && !login && !reading && opening ? explain(error, opening) : null

  return (
    <main className="picker">
      <div className="drag" data-tauri-drag-region />
      <section className="panel">
        <h1>Choose a device</h1>
        {listError && <p className="problem">{listError}</p>}
        <ul className="devices">
          {devices?.map((d) => (
            <DeviceRow key={d.id} device={d} busy={opening?.id === d.id && reading} blocked={reading} />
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
          devices && <button className="quiet" onClick={() => setAdding(true)}><Icon name="plus" size={16} /> Add device</button>
        )}
      </section>
    </main>
  )
}

function DeviceRow({ device, busy, blocked }: { device: Device; busy: boolean; blocked: boolean }) {
  const address = `${device.user ? `${device.user}@` : ''}${device.target}${device.port ? `:${device.port}` : ''}`
  const detail = device.source === 'config' ? 'From your SSH config' : address
  return (
    <li>
      <button className="device" disabled={blocked && !busy} onClick={() => !busy && void openDevice(device)}>
        <span className="device-glyph"><Icon name="board" size={22} /></span>
        <span className="device-text"><b>{device.name}</b><small>{busy ? 'Connecting…' : detail}</small></span>
        {busy ? <span className="spinner" /> : <Icon name="chevron" size={16} />}
      </button>
      {busy && <button className="side" onClick={leaveDevice}>Stop</button>}
      {!busy && device.source === 'saved' && (
        <button className="side icon" aria-label={`Take ${device.name} off the list`} title="Take off the list"
          onClick={() => void backend.removeDevice(device.id).then(loadDevices)}>
          <Icon name="close" size={14} />
        </button>
      )}
    </li>
  )
}

function AddForm({ onDone, canCancel }: { onDone: () => void; canCancel: boolean }) {
  const [problem, setProblem] = useState<string | null>(null)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const text = (key: string) => String(form.get(key) ?? '').trim()
    try {
      const device = await backend.addDevice({
        name: text('name'), target: text('target'), user: text('user') || null, port: text('port') ? Number(text('port')) : null,
      })
      const password = String(form.get('password') ?? '')
      if (password) await backend.signInWith(device.id, password)
      await loadDevices()
      onDone()
      void openDevice(device)
    } catch (err) {
      setProblem(toSshError(err).message)
    }
  }
  return (
    <form className="add" onSubmit={submit}>
      <label className="wide">Address<input name="target" placeholder="raspberrypi.local" required autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false} /></label>
      <label>User<input name="user" placeholder="pi" autoComplete="off" autoCapitalize="off" spellCheck={false} /></label>
      <label>Port<input name="port" type="number" min={1} max={65535} placeholder="22" /></label>
      <label className="wide">Password (optional)<input name="password" type="password" placeholder="Leave empty to use your SSH key" autoComplete="off" /></label>
      <label className="wide">Name (optional)<input name="name" placeholder="Living room Pi" autoComplete="off" /></label>
      {problem && <p className="problem wide" role="alert">{problem}</p>}
      <div className="buttons wide">
        {canCancel && <button type="button" onClick={onDone}>Cancel</button>}
        <button className="primary">Add and connect</button>
      </div>
    </form>
  )
}
