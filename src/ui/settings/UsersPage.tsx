import { useEffect, useState, type FormEvent, type MouseEvent } from 'react'
import { say } from '../../language'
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
      { label: say('users.openHomeFolder'), run: () => openApp('files', true, p.home, p.name === user ? null : p.name) },
      { label: say('users.terminalAs', { name: p.name }), disabled: !p.canSignIn, run: () => openApp('terminal', true, null, p.name === user ? null : p.name) },
      null,
      { label: say('users.changePassword'), run: () => setSheet(p) },
      { label: p.admin ? say('users.takeAdministratorRightsAway') : say('users.makeAdministrator'), disabled: mine || p.name === 'root', run: () => askForAdmin(p) },
      null,
      { label: say('users.deleteUser'), disabled: mine || p.name === 'root', run: () => askToDelete(p) },
    ])
  }

  return (
    <Page icon="people" tint="berry" title={say('users.users')} about={count === undefined ? say('users.whoHasAccountDevice') : say('users.haveAccount', { n: count })}
      actions={people?.canChange && <button className="pill" onClick={() => setSheet('new')}>{say('users.addUser')}</button>}>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {!people && reading && <div className="reading"><span className="spinner" /> {say('users.readingWhoHasAccount')}</div>}
      <ul className="people">
        {people?.all.map((p) => {
          const here = p.name === as
          return (
            <li key={p.name} className={`${here ? 'person here' : 'person'}${waiting.has(p.name) ? ' sent' : ''}`} onContextMenu={(e) => more(e, p)}>
              <Avatar name={p.name} about={p.name === 'root' ? '' : p.about} size={46} />
              <div className="person-text">
                <b>{p.name}{p.about && p.name !== 'root' && <small> {p.about}</small>}</b>
                <small>{p.name === 'root' ? say('users.mayDoEverythingDevice') : [p.home, p.programs > 0 && say('users.programsRunning', { n: p.programs })].filter(Boolean).join(', ')}</small>
                <span className="chips">
                  {p.name === user && <span>{say('users.signedIn')}</span>}
                  {p.name !== user && p.signedIn && <span>{say('users.useNow')}</span>}
                  {p.admin && p.name !== 'root' && <span>{say('users.administrator')}</span>}
                  {!p.canSignIn && <span>{say('users.cantSign')}</span>}
                </span>
              </div>
              {waiting.has(p.name) || switching === p.name ? <span className="spinner" />
                : here ? <span className="state good"><i />{say('users.thisDesktop')}</span>
                  : <button className="pill" disabled={switching !== null} title={say('users.useDesktopFilesTerminal', { name: p.name })} onClick={() => void switchUser(p.name)}>{say('users.switch')}</button>}
              <button className="round" aria-label={say('users.moreFor', { name: p.name })} onClick={(e) => more(e, p)}><Icon name="dots" size={15} /></button>
            </li>
          )
        })}
      </ul>
      {people && <p className="hint">{say('users.switchingGivesDesktopFolder')}</p>}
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
    const wrong = nameProblem(name, people) ?? (!password ? say('users.typePassword') : password !== again ? say('users.twoPasswordsAreNot') : /[:,]/.test(value(form, 'about')) ? say('users.fullNameCantContain') : null)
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
      <h2 id="new-user">{say('users.newUser')}</h2>
      <label><span>{say('users.fullName')}</span><input className="field" name="about" autoFocus autoComplete="off" onChange={(e) => !typed && setName(suggestName(e.target.value))} /></label>
      <label><span>{say('users.userName')}</span><input className="field" name="name" value={name} autoCapitalize="off" autoCorrect="off" spellCheck={false} autoComplete="off" onChange={(e) => { setTyped(true); setName(e.target.value) }} /></label>
      <label><span>{say('users.password')}</span><input className="field" name="password" type="password" autoComplete="new-password" /></label>
      <label><span>{say('users.again')}</span><input className="field" name="again" type="password" autoComplete="new-password" /></label>
      <div className="with-switch"><span>{say('users.administrator')}<small>{say('users.mayChangeEverythingDevice')}</small></span><Switch on={admin} label={say('users.administrator')} onChange={setAdmin} /></div>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <div className="buttons"><button type="button" disabled={busy} onClick={close}>{say('users.cancel')}</button><button className="primary" disabled={busy}>{busy ? <><span className="spinner" /> {say('users.adding')}</> : say('users.addUser2')}</button></div>
    </form>
  )
}

export function NewPassword({ person, close }: { person: Person; close: () => void }) {
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const [password, again] = [value(e.currentTarget, 'password'), value(e.currentTarget, 'again')]
    const wrong = !password ? say('users.typePassword') : password !== again ? say('users.twoPasswordsAreNot') : null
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
      <h2 id="new-password">{say('users.newPassword', { name: person.name })}</h2>
      <label><span>{say('users.password')}</span><input className="field" name="password" type="password" autoFocus autoComplete="new-password" /></label>
      <label><span>{say('users.again')}</span><input className="field" name="again" type="password" autoComplete="new-password" /></label>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <div className="buttons"><button type="button" disabled={busy} onClick={close}>{say('users.cancel')}</button><button className="primary" disabled={busy}>{busy ? <><span className="spinner" /> {say('users.changing')}</> : say('users.changePassword2')}</button></div>
    </form>
  )
}
