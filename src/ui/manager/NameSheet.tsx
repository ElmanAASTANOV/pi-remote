import { useEffect, useState, type ReactNode } from 'react'
import { closeNameSheet, dropHandName, renameDevice, setHandName, useNames, whoHas } from '../../names'
import { adaptersOf, bareName, isAddress, kindOfDevice, LOCAL, nameTrouble, wholeName, type HandName, type NameFacts } from '../../probe/names'
import { tell, useApp } from '../../store'
import { Icon, type IconName } from '../icons'
import { OverAll } from '../settings/parts'
import { Line } from './WebParts'

/** The last two keep password programs out: a name is no login. */
const plain = { autoComplete: 'off', autoCapitalize: 'off', autoCorrect: 'off', spellCheck: false, 'data-1p-ignore': true, 'data-lpignore': 'true' } as const
/** So many ms after the last letter, the Pi asks the network. */
const PAUSE = 600

export type Free = { is: 'nothing' | 'asking' | 'free' | 'unknown' } | { is: 'taken'; by: string }
/** Asks at home whether somebody has the name already. `mine` are addresses that may have it. */
export function useFree(name: string, skip: boolean, mine: (string | null)[] = []): Free {
  const [free, setFree] = useState<Free>({ is: 'nothing' })
  const own = mine.join()
  useEffect(() => {
    if (skip || !name) return setFree({ is: 'nothing' })
    let over = false
    setFree({ is: 'asking' })
    const timer = setTimeout(() => {
      whoHas(name).then((by) => !over && setFree(by && !own.split(',').includes(by) ? { is: 'taken', by } : { is: 'free' }), () => !over && setFree({ is: 'unknown' }))
    }, PAUSE)
    return () => {
      over = true
      clearTimeout(timer)
    }
  }, [name, skip, own])
  return free
}

/** Says under the field if the name is free. */
export const FreeSign = ({ free, name }: { free: Free; name: string }) =>
  free.is === 'asking' ? <p className="nm-free" role="status"><i className="nm-ears" />Asking at home who has {name}…</p>
    : free.is === 'free' ? <p className="nm-free good" role="status"><Icon name="check" size={13} />Nobody at home uses it.</p>
      : free.is === 'taken' ? <p className="nm-free bad" role="alert"><Icon name="warning" size={13} />{free.by} at home has this name already. Choose another one.</p> : null

export function NameSheets({ facts }: { facts: NameFacts }) {
  const sheet = useNames((s) => s.sheet)
  if (!sheet) return null
  return sheet.at === 'own' ? <OwnName facts={facts} /> : <DeviceName facts={facts} was={sheet.at === 'hand' ? sheet.was : null} />
}

function Sheet({ label, busy, head, children, foot, save }: { label: string; busy: boolean; head?: ReactNode; children: ReactNode; foot: ReactNode; save: () => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && !busy && closeNameSheet()
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [busy])
  return (
    <OverAll>
      <form className="sheet fl-sheet nm-sheet" role="dialog" aria-modal="true" aria-label={label} onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); save() }}>
        {head && <header>{head}</header>}
        <div className="fl-body">{children}</div>
        <footer>{foot}</footer>
      </form>
    </OverAll>
  )
}
const Card = ({ icon, title, note, none = false }: { icon: IconName; title: string; note: string; none?: boolean }) => (
  <p className={none ? 'none' : ''}><span className="fl-sign nm-sign"><Icon name={icon} size={17} /></span><span><b>{title}</b><small>{note}</small></span></p>
)
const Field = ({ value, bad, onType, label }: { value: string; bad: boolean; onType: (text: string) => void; label: string }) => (
  <label className={bad ? 'fl-type bad' : 'fl-type'}><Icon name="tag" size={16} /><input autoFocus aria-label={label} placeholder="name" value={value} aria-invalid={bad} onChange={(e) => onType(e.target.value)} {...plain} /><span>{LOCAL}</span></label>
)

/** Another name for the Pi itself. */
function OwnName({ facts }: { facts: NameFacts }) {
  const busy = useNames((s) => s.busy)
  const [typed, setTyped] = useState(facts.own)
  const [tried, setTried] = useState(false)
  const name = wholeName(typed)
  const same = bareName(name) === facts.own
  const wrong = name ? nameTrouble(name) : tried ? nameTrouble('') : null
  const listed = facts.hand.some((h) => h.name === name)
  const free = useFree(name, same || !!wrong || listed)
  async function save() {
    setTried(true)
    if (busy || same || listed || nameTrouble(name) || free.is === 'taken') return
    if (await renameDevice(name)) closeNameSheet()
  }
  return (
    <Sheet label="Change the name of the Pi" busy={busy} save={() => void save()}
      head={<><Card icon="tag" title={`${facts.own}${LOCAL}`} note="now" /><Line much={same || !name ? 0 : 2} /><Card icon="tag" title={same || !name ? 'The new name' : name} note={same || !name ? 'type it below' : 'from then on'} none={same || !name} /></>}
      foot={<><button type="button" className="pill" disabled={busy} onClick={closeNameSheet}>Cancel</button><button className="sm-go nm-go" disabled={busy || same || listed || !name || !!wrong || free.is === 'taken' || free.is === 'asking'}>{busy ? <><span className="spinner" /> Trying the name…</> : 'Change the name'}</button></>}>
      <h3>What should this Pi be called?</h3>
      <Field label="New name of the Pi" value={typed} bad={!!wrong} onType={(t) => setTyped(t)} />
      {wrong || listed ? <p className="fl-says bad" role="alert">{wrong ?? `You gave ${name} to something else already.`}</p> : same ? <p className="fl-says">Short and easy to type. You see it at home, in the Terminal and when you sign in.</p> : <FreeSign free={free} name={name} />}
      <ul className="nm-points">
        <li><Icon name="link" size={16} /><span><b>{facts.own}{LOCAL} stops working</b><small>Bookmarks and shared folders need the new name.</small></span></li>
        <li><Icon name="putBack" size={16} /><span><b>Nothing can go wrong for good</b><small>If the Pi can’t be found under the new name, it takes the old one back.</small></span></li>
      </ul>
    </Sheet>
  )
}

/** A name for one of the Pi's own addresses or for another device: the name, and where it leads. Without an address it leads to this Pi, whether or not anything listens there yet. */
function DeviceName({ facts, was }: { facts: NameFacts; was: HandName | null }) {
  const { near, busy } = useNames()
  const network = useApp((s) => s.info?.network ?? null)
  const router = network?.router ?? facts.router
  const own = adaptersOf(network?.cards ?? [])
  const [typed, setTyped] = useState(was ? bareName(was.name) : '')
  const [picked, setAddress] = useState(was?.address ?? '')
  const here = facts.address ?? own[0]?.address ?? ''
  const address = picked || here
  const mine = address === here || own.some((o) => o.address === address)
  /** Only what somebody types narrows the list. A click on a line keeps all of them. */
  const [search, setSearch] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const name = wholeName(typed)
  const wrong = name ? nameTrouble(name) : null
  const free = useFree(name, !!wrong || name === was?.name || name === `${facts.own}${LOCAL}`, [address, ...(was ? [was.address] : [])])
  const taken = name === `${facts.own}${LOCAL}` || facts.hand.some((h) => h.name === name && h.name !== was?.name)
  const ready = isAddress(address) && !!name && !wrong && !taken && free.is !== 'taken' && free.is !== 'asking'
  const same = !!was && name === was.name && address === was.address
  const others = (near ?? []).filter((n) => !own.some((o) => o.address === n.address))
    .map((n) => ({ address: n.address, icon: (n.address === router ? 'router' : kindOfDevice(n.name)) as IconName, title: n.name ? bareName(n.name) : n.address === router ? 'Router' : 'Unknown device' }))
  const fits = (x: { address: string; title: string }) => !search || x.address.includes(search) || x.title.toLowerCase().includes(search)
  const lists = [{ title: 'This Pi', rows: own.filter(fits) }, { title: 'At home', rows: others.filter(fits) }]
  const none = lists.every((l) => l.rows.length === 0)
  async function save() {
    if (busy || !ready || same) return
    setProblem(null)
    const answer = await setHandName(was?.name ?? null, name, address)
    if (answer === '') return // no password
    if (answer) return setProblem(answer)
    tell({ text: `${name} leads to ${mine ? 'this Pi' : address} now.` })
    closeNameSheet()
  }
  return (
    <Sheet label={was ? 'Change the name' : 'New name'} busy={busy} save={() => void save()}
      foot={<>{was && <button type="button" className="fl-away" disabled={busy} onClick={() => { closeNameSheet(); void dropHandName(was) }}>Delete</button>}<button type="button" className="pill" disabled={busy} onClick={closeNameSheet}>Cancel</button><button className="sm-go nm-go" disabled={busy || !ready || same}>{busy ? <><span className="spinner" /> Trying it…</> : was ? 'Save' : 'Add name'}</button></>}>
      <h2>{was ? 'Change the name' : 'New name'}</h2>
      <div className="nm-pair">
        <Field label="Name" value={typed} bad={!!wrong || taken || free.is === 'taken'} onType={(t) => { setTyped(t); setProblem(null) }} />
        <Line much={ready ? 2 : 0} />
        <label className="fl-type"><input inputMode="decimal" aria-label="Address it leads to" placeholder="This Pi" value={picked} onChange={(e) => { const t = e.target.value.trim(); setAddress(t); setSearch(t.toLowerCase()); setProblem(null) }} {...plain} /></label>
      </div>
      {problem ? <p className="fl-says bad" role="alert">{problem}</p> : wrong || taken ? <p className="fl-says bad" role="alert">{wrong ?? `${name} is there already.`}</p> : <FreeSign free={free} name={name} />}
      <div className="nm-list" role="radiogroup" aria-label="Where should it lead?">
        {lists.map(({ title, rows }) => (rows.length > 0 || (title === 'At home' && near === null)) && (
          <section key={title}>
            <h4>{title}{title === 'At home' && near === null && <i className="nm-ears" />}</h4>
            {rows.map((x) => <button key={x.address} type="button" role="radio" aria-checked={x.address === address} disabled={busy} onClick={() => { setAddress(x.address); setSearch(''); setProblem(null) }}><Icon name={x.icon} size={17} /><b>{x.title}</b><span>{x.address}</span><i>{x.address === address && <Icon name="check" size={13} />}</i></button>)}
            {title === 'At home' && near === null && <p role="status">Looking for devices…</p>}
          </section>
        ))}
        {none && near !== null && <p>{isAddress(address) ? <>Nobody was found at <b>{address}</b>. You can still use it.</> : 'Type the whole address, such as 192.168.1.8.'}</p>}
      </div>
      {facts.more === false && <p className="fl-says">The first name takes longer: the Pi installs avahi-utils, a small program (320 KB) that gives names out.</p>}
    </Sheet>
  )
}
