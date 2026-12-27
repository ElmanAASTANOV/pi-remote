import { useEffect, useState, type FormEvent, type MouseEvent } from 'react'
import { addPerson, askForAdmin, askToDelete, changePassword, loadPeople, usePeople } from '../../people'
import { nameProblem, suggestName, type Person } from '../../probe/users'
import { openApp, showMenu, switchUser, useApp } from '../../store'
import { Avatar } from '../Avatar'
import { Icon } from '../icons'
import { OverAll, Page, Switch } from './parts'

export function UsersPage() {
  const { people, reading, problem, waiting } = usePeople()
  const user = useApp((s) => s.info!.user)
  const as = useApp((s) => s.as) ?? user
  const switching = useApp((s) => s.switching)
  const [sheet, setSheet] = useState<'new' | Person | null>(null)
  useEffect(() => void loadPeople(), [])
  const count = people?.all.filter((p) => p.name !== 'root').length

  function more(e: MouseEvent, p: Person) {
    const mine = p.name === user
    showMenu(e, [
      { label: 'Open home folder', run: () => openApp('files', true, p.home, p.name === user ? null : p.name) },
      { label: `Terminal as ${p.name}`, disabled: !p.canSignIn, run: () => openApp('terminal', true, null, p.name === user ? null : p.name) },
      null,
      { label: 'Change password…', run: () => setSheet(p) },
      { label: p.admin ? 'Take administrator rights away' : 'Make administrator…', disabled: mine || p.name === 'root', run: () => askForAdmin(p) },
      null,
      { label: 'Delete user…', disabled: mine || p.name === 'root', run: () => askToDelete(p) },
    ])
  }

  return (
    <Page icon="people" tint="berry" title="Users" about={count === undefined ? 'Who has an account on this device' : `${count} ${count === 1 ? 'person has' : 'people have'} an account on this device`}
      actions={people?.canChange && <button className="pill" onClick={() => setSheet('new')}>Add user…</button>}>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {!people && reading && <div className="reading"><span className="spinner" /> Reading who has an account…</div>}
      <ul className="people">
        {people?.all.map((p) => {
          const here = p.name === as
          return (
            <li key={p.name} className={`${here ? 'person here' : 'person'}${waiting.has(p.name) ? ' sent' : ''}`} onContextMenu={(e) => more(e, p)}>
              <Avatar name={p.name} about={p.name === 'root' ? '' : p.about} size={46} />
              <div className="person-text">
                <b>{p.name}{p.about && p.name !== 'root' && <small> {p.about}</small>}</b>
                <small>{p.name === 'root' ? 'May do everything on the device' : [p.home, p.programs > 0 && `${p.programs} ${p.programs === 1 ? 'program' : 'programs'} running`].filter(Boolean).join(', ')}</small>
                <span className="chips">
                  {p.name === user && <span>Signed in</span>}
                  {p.name !== user && p.signedIn && <span>In use now</span>}
                  {p.admin && p.name !== 'root' && <span>Administrator</span>}
                  {!p.canSignIn && <span>Can't sign in</span>}
                </span>
              </div>
              {waiting.has(p.name) || switching === p.name ? <span className="spinner" />
                : here ? <span className="state good"><i />This desktop</span>
                  : <button className="pill" disabled={switching !== null} title={`Use the desktop, files and Terminal as ${p.name}`} onClick={() => void switchUser(p.name)}>Switch</button>}
              <button className="round" aria-label={`More for ${p.name}`} onClick={(e) => more(e, p)}><Icon name="dots" size={15} /></button>
            </li>
          )
        })}
      </ul>
      {people && <p className="hint">Switching gives you the Desktop folder, files, Trash and Terminal of that user. Windows that are open stay as they are.</p>}
      {sheet && <OverAll>{sheet === 'new' ? <NewUser close={() => setSheet(null)} /> : <NewPassword person={sheet} close={() => setSheet(null)} />}</OverAll>}
    </Page>
  )
}

const value = (form: HTMLFormElement, name: string) => (form.elements.namedItem(name) as HTMLInputElement).value

export function NewUser({ close }: { close: () => void }) {
  const people = usePeople((s) => s.people)
  const [name, setName] = useState('')
  const [typed, setTyped] = useState(false)
  const [admin, setAdmin] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const [password, again] = [value(form, 'password'), value(form, 'again')]
    const wrong = nameProblem(name, people) ?? (!password ? 'Type a password' : password !== again ? 'The two passwords are not the same' : /[:,]/.test(value(form, 'about')) ? "The full name can't contain : or ," : null)
    setProblem(wrong)
    if (wrong) return
    setBusy(true)
    const refused = await addPerson({ name, about: value(form, 'about').trim(), password, admin })
    if (!refused) return close()
    setProblem(refused)
    setBusy(false)
  }
  return (
    <form className="sheet small fields" role="dialog" aria-labelledby="new-user" onSubmit={(e) => void submit(e)} onKeyDown={(e) => e.key === 'Escape' && !busy && close()}>
      <h2 id="new-user">New user</h2>
      <label><span>Full name</span><input className="field" name="about" autoFocus autoComplete="off" onChange={(e) => !typed && setName(suggestName(e.target.value))} /></label>
      <label><span>User name</span><input className="field" name="name" value={name} autoCapitalize="off" autoCorrect="off" spellCheck={false} autoComplete="off" onChange={(e) => { setTyped(true); setName(e.target.value) }} /></label>
      <label><span>Password</span><input className="field" name="password" type="password" autoComplete="new-password" /></label>
      <label><span>Again</span><input className="field" name="again" type="password" autoComplete="new-password" /></label>
      <div className="with-switch"><span>Administrator<small>May change everything on the device</small></span><Switch on={admin} label="Administrator" onChange={setAdmin} /></div>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <div className="buttons"><button type="button" disabled={busy} onClick={close}>Cancel</button><button className="primary" disabled={busy}>{busy ? <><span className="spinner" /> Adding…</> : 'Add user'}</button></div>
    </form>
  )
}

export function NewPassword({ person, close }: { person: Person; close: () => void }) {
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const [password, again] = [value(e.currentTarget, 'password'), value(e.currentTarget, 'again')]
    const wrong = !password ? 'Type a password' : password !== again ? 'The two passwords are not the same' : null
    setProblem(wrong)
    if (wrong) return
    setBusy(true)
    const refused = await changePassword(person.name, password)
    if (!refused) return close()
    setProblem(refused)
    setBusy(false)
  }
  return (
    <form className="sheet small fields" role="dialog" aria-labelledby="new-password" onSubmit={(e) => void submit(e)} onKeyDown={(e) => e.key === 'Escape' && !busy && close()}>
      <h2 id="new-password">New password for {person.name}</h2>
      <label><span>Password</span><input className="field" name="password" type="password" autoFocus autoComplete="new-password" /></label>
      <label><span>Again</span><input className="field" name="again" type="password" autoComplete="new-password" /></label>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <div className="buttons"><button type="button" disabled={busy} onClick={close}>Cancel</button><button className="primary" disabled={busy}>{busy ? <><span className="spinner" /> Changing…</> : 'Change password'}</button></div>
    </form>
  )
}
