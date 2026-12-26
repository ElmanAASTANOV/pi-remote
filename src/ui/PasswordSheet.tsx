import { useState, type FormEvent, type ReactNode } from 'react'
import { backend, toSshError } from '../backend'
import { signIn, useApp } from '../store'
import { PasswordBox, Remember } from './PasswordBox'

const KEPT = 'The app keeps the password in memory until you disconnect, and never writes it to disk.'

/** Asks for the user's password on the device. The Mac side keeps it in memory, this page forgets it at once. */
export function PasswordSheet() {
  const password = useApp((s) => s.password)
  return password && <ForSudo key={password.as} {...password} />
}

function ForSudo({ as, answer }: { as: string; answer: (given: boolean) => void }) {
  const { device, info } = useApp()
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  if (!device) return null

  async function check(box: HTMLInputElement) {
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
    <Sheet title={`Password for ${info?.user ?? 'your user'} on ${info?.host ?? device.name}`} text={`The device wants it before you can act as ${as}. ${KEPT}`}
      problem={problem} busy={busy} button="Continue" onSubmit={(box) => void check(box)} onCancel={() => answer(false)} />
  )
}

/** Signs in with a password, for a device that does not take the SSH key. */
export function LoginSheet() {
  const { device, login } = useApp()
  const [remember, setRemember] = useState(true)
  if (!device || !login) return null
  return (
    <Sheet title={`Sign in to ${device.name}${login.user ? ` as ${login.user}` : ''}`} text={login.refused ? 'Type it again.' : 'The device did not take an SSH key, so it wants a password.'}
      problem={login.refused ? 'The device did not take this password. Check it, and the user name.' : null}
      button="Sign in" onSubmit={(box) => void signIn(box.value, remember)} onCancel={() => useApp.setState({ login: null })}>
      <Remember on={remember} set={setRemember} />
    </Sheet>
  )
}

function Sheet({ title, text, problem, busy, button, onSubmit, onCancel, children }: {
  title: string; text: string; problem: string | null; busy?: boolean; button: string; onSubmit: (box: HTMLInputElement) => void; onCancel: () => void; children?: ReactNode
}) {
  const [password, setPassword] = useState('')
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    onSubmit(e.currentTarget.elements.namedItem('password') as HTMLInputElement)
  }
  return (
    <div className="veil">
      <form className="sheet small" role="dialog" aria-labelledby="password-title" onSubmit={submit} onKeyDown={(e) => e.key === 'Escape' && onCancel()}>
        <h2 id="password-title">{title}</h2>
        <p>{text}</p>
        <PasswordBox label="" value={password} onChange={setPassword} focus required />
        {children}
        {problem && <p className="problem" role="alert">{problem}</p>}
        <div className="buttons">
          <button type="button" onClick={onCancel}>Cancel</button>
          <button className="primary" disabled={busy}>{busy ? 'Checking…' : button}</button>
        </div>
      </form>
    </div>
  )
}
