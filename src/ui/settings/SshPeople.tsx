import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { say } from '../../language'
import { age } from '../../format'
import { deviceNow } from '../../manager'
import { askForAdmin, askToDelete, loadPeople, usePeople } from '../../people'
import { entryOf, faceOf, type SshFacts, type SshKey } from '../../probe/ssh'
import type { Person } from '../../probe/users'
import { addKey, loadSsh, removeKey, setEntry, useSsh } from '../../remoteLogin'
import { useApp } from '../../store'
import { Avatar } from '../Avatar'
import { Icon } from '../icons'
import { Copy, OverAll, Switch } from './parts'
import { NewPassword, NewUser } from './UsersPage'

/** Everybody with an account: who may sign in, with what, and all that can change about them. */
export function SshPeople({ f }: { f: SshFacts }) {
  const { people, problem } = usePeople()
  const me = useApp((s) => s.info!.user)
  const [open, setOpen] = useState<string | null>(me)
  const [sheet, setSheet] = useState<{ is: 'key' | 'password'; of: Person } | { is: 'new' } | null>(null)
  useEffect(() => void loadPeople(), [])
  // Somebody new on the list: SSH has to say with what they get in.
  useEffect(() => { if (people?.all.some((p) => p.canSignIn && p.id > 0 && !f.people.has(p.name))) void loadSsh() }, [people])
  const inside = people?.all.filter((p) => entryOf(f, p).open).length
  const close = () => setSheet(null)
  return (
    <>
      <h3 className="over">{say('sshPeople.people')} <small>{inside === undefined ? say('sshPeople.whoMaySignWith') : say('sshPeople.maySignClickOne', { inside, n: people!.all.length })}</small>{people?.canChange && <button className="pill" onClick={() => setSheet({ is: 'new' })}><Icon name="plus" size={13} /> {say('sshPeople.addUser')}</button>}</h3>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {!people && !problem && <div className="reading"><span className="spinner" /> {say('sshPeople.readingWhoHasAccount')}</div>}
      <ul className="sh-people">
        {people?.all.map((p, i) => (
          <One key={p.name} f={f} p={p} mine={p.name === me} at={i} open={open === p.name} flip={() => setOpen(open === p.name ? null : p.name)} ask={(is) => setSheet({ is, of: p })} />
        ))}
      </ul>
      {sheet && <OverAll>{sheet.is === 'new' ? <NewUser close={close} /> : sheet.is === 'key' ? <NewKey who={sheet.of.name === me ? null : sheet.of.name} close={close} /> : <NewPassword person={sheet.of} close={close} />}</OverAll>}
    </>
  )
}

function One({ f, p, mine, at, open, flip, ask }: { f: SshFacts; p: Person; mine: boolean; at: number; open: boolean; flip: () => void; ask: (is: 'key' | 'password') => void }) {
  const busy = useSsh((s) => s.busy)
  const waiting = usePeople((s) => s.waiting.has(p.name))
  const [turning, setTurning] = useState(false)
  const way = entryOf(f, p)
  const account = f.people.get(p.name)
  const last = f.signIns.findLast((s) => s.ok && s.user === p.name)
  const isRoot = p.name === 'root'
  const text = !p.canSignIn ? say('sshPeople.hasNoShellSo')
    : !way.open ? say('sshPeople.keptOut')
      : way.key && way.password ? say('sshPeople.withKeyOrPassword')
        : way.key ? say('sshPeople.withKeyOnly')
          : way.password ? (way.known ? say('sshPeople.withPassword') : say('sshPeople.withPasswordPerhapsAlso'))
            : !way.known ? say('sshPeople.withKeyIfThere') : isRoot ? say('sshPeople.hasNoKeySo') : f.passwords ? say('sshPeople.hasNeitherKeyNor') : say('sshPeople.hasNoKeyPasswords')
  const stuck = way.open && way.known && !way.key && !way.password
  const turn = async (to: boolean) => {
    setTurning(true)
    await setEntry(p.name, to)
    setTurning(false)
  }
  return (
    <li className={`sh-one${open ? ' open' : ''}${way.open ? '' : ' shut'}${waiting ? ' sent' : ''}`} style={{ animationDelay: `${at * 50}ms` }}>
      <div className="sh-row">
        <button className="sh-who" aria-expanded={open} onClick={flip}>
          <span className="sh-pic"><Avatar name={p.name} about={isRoot ? '' : p.about} size={40} /><em key={`${way.open}${stuck}`} className={!way.open ? 'no' : stuck ? 'hm' : 'yes'}><Icon name={!way.open ? 'lock' : stuck ? 'warning' : 'check'} size={11} /></em></span>
          <span className="sh-text">
            <b>{p.name}{p.about && !isRoot && <small> {p.about}</small>}{mine && <i className="here">{say('sshPeople.you')}</i>}{p.admin && !isRoot && <i>{say('sshPeople.administrator')}</i>}</b>
            <small>{text}{last && `. ${last.from === f.from ? say('sshPeople.lastThis', { time: age(deviceNow() - last.at) }) : say('sshPeople.last', { time: age(deviceNow() - last.at), from: last.from })}`}</small>
          </span>
          {!!account?.keys.length && <span className="sh-count" title={say('sshPeople.keys', { n: account.keys.length })}><Icon name="key" size={13} />{account.keys.length}</span>}
          <Icon name="chevron" size={14} />
        </button>
        {turning || waiting ? <span className="spinner" /> : null}
        <span title={mine ? say('sshPeople.areSignedWithSo') : undefined}><Switch on={way.open} label={say('sshPeople.maySignOverSsh', { name: p.name })} disabled={mine || !p.canSignIn || busy !== null || !f.on} onChange={(to) => void turn(to)} /></span>
      </div>
      {open && (
        <div className="sh-more">
          {account && !account.known ? <p className="sh-none"><Icon name="lock" size={20} /><span>{say('sshPeople.onlyRootMaySee', { name: p.name })}</span><button className="pill" onClick={() => void loadSsh(true)}>{say('sshPeople.showThem')}</button></p>
            : <Keys f={f} keys={account?.keys ?? []} who={mine ? null : p.name} />}
          <footer>
            <button className="pill" disabled={busy !== null || !p.canSignIn} onClick={() => ask('key')}><Icon name="plus" size={13} /> {say('sshPeople.addKey')}</button>
            <button className="pill" onClick={() => ask('password')}>{say('sshPeople.changePassword')}</button>
            {!mine && !isRoot && <button className="pill" disabled={waiting} onClick={() => void askForAdmin(p)}>{p.admin ? say('sshPeople.takeAdministratorRightsAway') : say('sshPeople.makeAdministrator')}</button>}
            {!mine && !isRoot && <button className="pill danger" disabled={waiting} onClick={() => askToDelete(p)}>{say('sshPeople.deleteUser')}</button>}
          </footer>
        </div>
      )}
    </li>
  )
}

/** The same key always has the same face, so a stranger on the list stands out. */
function Face({ print }: { print: string }) {
  const { hue, cells } = useMemo(() => faceOf(print), [print])
  return (
    <svg className="sh-face" viewBox="0 0 5 5" style={{ ['--hue' as string]: hue }} aria-hidden="true">
      {cells.map((on, i) => on && <rect key={i} x={i % 5} y={Math.floor(i / 5)} width="1.02" height="1.02" />)}
    </svg>
  )
}

/** `who` has these keys, null is the one who signed in. */
function Keys({ f, keys, who }: { f: SshFacts; keys: SshKey[]; who: string | null }) {
  const mac = useSsh((s) => s.mac)
  const busy = useSsh((s) => s.busy)
  const now = deviceNow()
  const used = (k: SshKey) => f.signIns.findLast((s) => s.print === k.print)
  if (!keys.length) return <p className="sh-none"><Icon name="key" size={22} /><span>{who ? say('sshPeople.noKeysYetAdd', { who }) : say('sshPeople.noKeysYetSet')}</span></p>
  return (
    <ul className="sh-keys">
      {keys.map((k, i) => {
        const mine = mac?.keys.some((m) => m.print === k.print)
        const last = used(k)
        return (
          <li key={k.print} className={mine ? 'mine' : ''} style={{ animationDelay: `${i * 50}ms` }}>
            <Face print={k.print} />
            <div>
              <b>{k.name || say('sshPeople.noName')}</b>
              <small>{last ? say('sshPeople.usedFrom', { now: age(now - last.at), from: last.from }) : say('sshPeople.notUsedLastDays')}</small>
              <span className="chips">{mine && <span className="here">{say('sshPeople.this')}</span>}<span>{k.kind}{k.kind === 'RSA' ? ` ${k.bits}` : ''}</span></span>
              <small className="sh-print" title={k.print}><span>{k.print.slice(7)}</span><Copy text={k.print} /></small>
            </div>
            <button className="round" aria-label={k.name ? say('sshPeople.removeNamed', { name: k.name }) : say('sshPeople.removeThisKey')} title={say('sshPeople.remove')} disabled={busy !== null} onClick={() => void removeKey(k, who)}><Icon name="trash" size={14} /></button>
          </li>
        )
      })}
    </ul>
  )
}

function NewKey({ who, close }: { who: string | null; close: () => void }) {
  const [text, setText] = useState('')
  const line = text.trim()
  const isPrivate = line.includes('PRIVATE KEY')
  const wrong = isPrivate ? say('sshPeople.privateHalfNeverGive') : line.includes('\n') ? say('sshPeople.oneKeyTimePlease') : line && !/^(ssh|ecdsa|sk)-\S+ \S+/.test(line) ? say('sshPeople.publicKeyStartsWith') : null
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void addKey(line, who).then((done) => done && close())
  }
  return (
    <form className="sheet small fields" role="dialog" aria-labelledby="new-key" onSubmit={submit} onKeyDown={(e) => e.key === 'Escape' && close()}>
      <h2 id="new-key">{who ? say('sshPeople.addKeyFor', { who }) : say('sshPeople.addAKey')}</h2>
      <p className="dim">{who ? say('sshPeople.pasteKeyFor', { who }) : say('sshPeople.pasteKey')}</p>
      <textarea className="field sh-paste" rows={4} autoFocus spellCheck={false} placeholder={say('sshPeople.sshEd25519AaaaName')} value={text} onChange={(e) => setText(e.target.value)} />
      {wrong && <p className="problem" role="alert">{wrong}</p>}
      <div className="buttons"><button type="button" onClick={close}>{say('sshPeople.cancel')}</button><button className="primary" disabled={!line || !!wrong}>{say('sshPeople.addKey2')}</button></div>
    </form>
  )
}
