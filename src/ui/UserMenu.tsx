import { loadPeople, usePeople } from '../people'
import { openSettings, switchUser, useApp } from '../store'
import { Avatar } from './Avatar'
import { Icon } from './icons'
import { Popup } from './WifiMenu'

/** Shows whose desktop this is, and switches to other users of the device. */
export function UserMenu() {
  const user = useApp((s) => s.info!.user)
  const as = useApp((s) => s.as) ?? user
  const switching = useApp((s) => s.switching)
  const { people, reading, problem } = usePeople()
  return (
    <Popup name="Users" title={`This is the desktop of ${as}`} onOpen={() => void loadPeople()}
      sign={<span className={as === 'root' ? 'user-sign root' : 'user-sign'}>{switching ? <span className="spinner" /> : <Icon name="person" size={15} />}{switching ?? as}</span>}>
      {(close) => (
        <>
          <header><b>Users</b>{reading && <span className="spinner" />}</header>
          {problem && <p className="problem">{problem}</p>}
          {!people && reading && <p>Reading who has an account…</p>}
          {people?.all.map((p) => (
            <button key={p.name} className="net who-row" disabled={switching !== null} aria-current={p.name === as || undefined} onClick={() => { close(); void switchUser(p.name) }}>
              <Avatar name={p.name} about={p.about} size={28} />
              <span><b>{p.name}</b><small>{p.name === user ? 'signed in' : p.about && p.name !== 'root' ? p.about : p.name === 'root' ? 'may do everything' : p.admin ? 'administrator' : 'user'}</small></span>
              {p.name === as && <Icon name="check" size={15} />}
            </button>
          ))}
          <hr />
          <button className="more" onClick={() => { close(); openSettings('users') }}>Manage users…</button>
        </>
      )}
    </Popup>
  )
}
