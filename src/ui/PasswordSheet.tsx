import { useState, type FormEvent } from 'react'
import { backend, toSshError } from '../backend'
import { useApp } from '../store'

/** Asks for the user's password on the device. The Mac side keeps it in memory, this page forgets it at once. */
export function PasswordSheet() {
  const password = useApp((s) => s.password)
  return password && <Sheet key={password.as} {...password} />
}

function Sheet({ as, answer }: { as: string; answer: (given: boolean) => void }) {
  const { device, info } = useApp()
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  if (!device) return null

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const box = e.currentTarget.elements.namedItem('password') as HTMLInputElement
    setBusy(true)
    setProblem(null)
    try {
      await backend.givePassword({ id: device!.id, as }, box.value)
      answer(true)
    } catch (err) {
      setProblem(toSshError(err).message)
      setBusy(false)
      box.select()
    }
  }
  return (
    <div className="veil">
      <form className="sheet small" role="dialog" aria-labelledby="password-title" onSubmit={submit} onKeyDown={(e) => e.key === 'Escape' && answer(false)}>
        <h2 id="password-title">Password for {info?.user ?? 'your user'} on {info?.host ?? device.name}</h2>
        <p>The device wants it before you can act as {as}. The app keeps it in memory until you disconnect, and never writes it to disk.</p>
        <input className="field" name="password" type="password" aria-label="Password" autoFocus autoComplete="off" />
        {problem && <p className="problem" role="alert">{problem}</p>}
        <div className="buttons">
          <button type="button" onClick={() => answer(false)}>Cancel</button>
          <button className="primary" disabled={busy}>{busy ? 'Checking…' : 'Continue'}</button>
        </div>
      </form>
    </div>
  )
}
