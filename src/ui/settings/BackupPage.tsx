import { useEffect, useState, type FormEvent } from 'react'
import { stopUpload } from '../../actions'
import { backend, toSshError, type BackupItem, type BackupPlan, type BackupRun, type Backups, type Entry } from '../../backend'
import { askToDelete, backUp, choosePlace, cleanPath, DAY, extras, flip, folderProblem, holds, loadBackups, PARTS, putBack, saveFromBackup, setPlan, useBackups } from '../../backup'
import { age, bytes, rate } from '../../format'
import { isActive, useApp } from '../../store'
import { BoardView } from '../BoardView'
import { EntryIcon, Icon } from '../icons'
import { useRate } from '../Notices'
import { Page, Switch } from './parts'
import { COMPUTER, SHOW_FILE } from '../../system'

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`
/** By the clock of this computer, since the backups are here. */
const time = (at: number) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' }).format(at)
function day(at: number, now = Date.now()) {
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / DAY)
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'short' }).format(at)
}
const when = (at: number) => `${day(at).replace(/^[TY]/, (c) => c.toLowerCase())} at ${time(at)}`

export function BackupPage() {
  const { all, problem, open, waits } = useBackups()
  useEffect(() => void loadBackups(), [])
  const run = all?.runs.find((r) => r.at === open?.at)
  if (open && run) return <Browser run={run} path={open.path} />
  return (
    <Page icon="backup" tint="mint" title="Backup" about={!all ? 'Reading…' : all.gone ? 'The folder is not there' : all.runs.length ? `${count(all.runs.length, 'backup')} on this ${COMPUTER}, ${bytes(all.size)}` : 'No backup yet'}>
      {problem && <p className="problem" role="alert">{problem} <button className="link" onClick={() => void loadBackups()}>Look again</button></p>}
      {!all && !problem && <div className="reading"><span className="spinner" /> Looking for backups…</div>}
      {all?.gone && <p className="problem" role="alert">The folder {all.plan.to} is not there right now, so nothing can be saved. If it is on a disk, plug the disk in and <button className="link" onClick={() => void loadBackups()}>look again</button>, or choose another folder below.</p>}
      {all?.gone && <Where all={all} />}
      {all && !all.gone && (
        <>
          <Scene all={all} />
          {waits && all.plan.daily && <p className="bk-note"><Icon name="clock" size={17} /><span>Today’s backup did not begin by itself. {waits}</span></p>}
          {all.runs.length > 0 && <Runs runs={all.runs} />}
          <What plan={all.plan} programs={all.runs[0]?.programs.length} />
          <Where all={all} />
        </>
      )}
    </Page>
  )
}

/** The Pi, this computer, and what flows between them. */
function Scene({ all }: { all: Backups }) {
  const model = useApp((s) => s.info?.model ?? null)
  const active = useApp((s) => s.uploads.find((u) => u.kind === 'backup' && isActive(u)) ?? null)
  const speed = useRate(active ?? { state: 'waiting', sent: 0 })
  const last = all.runs[0]
  const part = active?.total ? active.sent / active.total : null
  const fresh = last && Date.now() - last.at < 2 * DAY
  const [title, text] = active
    ? active.state === 'waiting' ? ['Waiting', 'Something else is being copied first']
      : part === null ? ['Comparing', 'Looking for what changed since the last backup']
        : ['Saving what is new', `${bytes(active.sent)} of ${bytes(active.total)}${speed ? `, ${rate(speed)}` : ''}`]
    : last ? [fresh ? 'Your files are saved' : 'It is time for a new backup', `Saved ${age(Date.now() - last.at)}: ${count(last.files, 'file')}, ${bytes(last.bytes)}`]
      : ['Nothing is saved yet', 'A card can break any day. The first backup takes the longest, all others only fetch what changed.']
  return (
    <section className={`bk-scene ${active ? 'is-busy' : last ? (fresh ? 'is-safe' : 'is-old') : 'is-none'}`}>
      <div className="bk-way">
        <span className="bk-pi"><BoardView model={model} /></span>
        <span className="bk-line" aria-hidden="true">{active && [0, 1, 2, 3].map((n) => <i key={n} style={{ animationDelay: `${n * -.45}s` }}><b /></i>)}</span>
        <span className="bk-ring" role={active ? 'progressbar' : undefined} aria-label={active ? 'Backup' : undefined} aria-valuenow={part === null ? undefined : Math.floor(part * 100)}>
          <svg viewBox="0 0 100 100" aria-hidden="true" className={active && part === null ? 'turns' : ''}>
            <circle cx="50" cy="50" r="44" />
            <circle className="part" cx="50" cy="50" r="44" pathLength="1" strokeDasharray="1" strokeDashoffset={active ? 1 - (part ?? .22) : last ? 0 : 1} transform="rotate(-90 50 50)" />
          </svg>
          <em key={active ? 'busy' : 'rest'}>{part !== null ? <>{Math.floor(part * 100)}<small>%</small></> : <Icon name={active ? 'refresh' : last ? (fresh ? 'check' : 'clock') : 'backup'} size={34} />}</em>
        </span>
        <span className="bk-line" aria-hidden="true">{active && [0, 1, 2, 3].map((n) => <i key={n} style={{ animationDelay: `${n * -.45 - .2}s` }}><b /></i>)}</span>
        <span className="bk-mac"><Icon name="mac" size={70} /><small>This {COMPUTER}</small></span>
      </div>
      <footer>
        <div><h3>{title}</h3><small>{text}</small></div>
        {active ? <button className="pill" onClick={() => stopUpload(active)}>Stop</button> : <button className="pill bk-go" onClick={() => void backUp()}><Icon name="backup" size={15} /> Back up now</button>}
      </footer>
      {all.runs.length > 0 && <Week runs={all.runs} />}
    </section>
  )
}

/** The last two weeks, a mark for each day with a backup. */
function Week({ runs }: { runs: BackupRun[] }) {
  const today = new Date().setHours(12, 0, 0, 0)
  const days = Array.from({ length: 14 }, (_, n) => today - (13 - n) * DAY)
  const same = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString()
  return (
    <ol className="bk-days" aria-label="The last two weeks">
      {days.map((d) => {
        const n = runs.filter((r) => same(r.at, d)).length
        return <li key={d} className={n ? 'has' : ''} title={`${day(d)}: ${n ? count(n, 'backup') : 'none'}`}><i /><small>{new Intl.DateTimeFormat('en-GB', { weekday: 'narrow' }).format(d)}</small></li>
      })}
    </ol>
  )
}

const SHOWN = 6
function Runs({ runs }: { runs: BackupRun[] }) {
  const [all, setAll] = useState(false)
  const most = Math.max(...runs.map((r) => r.freshBytes), 1)
  return (
    <>
      <h3 className="over">Your backups <small>Open one to get files back</small></h3>
      <ul className="bk-runs">
        {(all ? runs : runs.slice(0, SHOWN)).map((r, i) => (
          <li key={r.at} style={{ animationDelay: `${Math.min(i, 8) * 45}ms` }}>
            <button className="bk-open" onClick={() => useBackups.setState({ open: { at: r.at, path: '/' } })}>
              <span className="bk-date"><b>{day(r.at)}</b><small>{time(r.at)}</small></span>
              <span className="bk-new">
                {r.fresh > 0 && <i style={{ transform: `scaleX(${Math.max(.015, r.freshBytes / most)})` }} />}
                <small>{r.fresh ? `${count(r.fresh, 'new or changed file')}, ${bytes(r.freshBytes)}` : 'Nothing had changed'}</small>
                {r.missed > 0 && <small className="bk-missed" title={r.missing.slice(0, 12).join('\n')}><Icon name="warning" size={12} /> {count(r.missed, 'item')} left out{r.whole ? '' : ', closed to your user'}</small>}
              </span>
              <span className="bk-all"><b>{bytes(r.bytes)}</b><small>{count(r.files, 'file')}</small></span>
              <Icon name="chevron" size={14} />
            </button>
            <button className="round" aria-label={`Delete the backup of ${when(r.at)}`} title="Delete" onClick={() => askToDelete(r.at, when(r.at))}><Icon name="trash" size={15} /></button>
          </li>
        ))}
      </ul>
      {runs.length > SHOWN && <button className="link bk-more" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${runs.length}`}</button>}
    </>
  )
}

function What({ plan, programs }: { plan: BackupPlan; programs: number | undefined }) {
  return (
    <>
      <h3 className="over">What is saved</h3>
      <div className="bk-parts">
        {PARTS.map((p) => {
          const on = holds(plan, p)
          return (
            <button key={p.id} role="switch" aria-checked={on} onClick={() => void setPlan(flip(plan, p))}>
              <span><Icon name={p.icon} size={20} /></span><div><b>{p.name}</b><small>{p.text}</small></div><em><Icon name="check" size={13} /></em>
            </button>
          )
        })}
      </div>
      <p className="bk-hint"><Icon name="program" size={15} /> A list of the programs you installed is always in it{programs ? `, now ${programs}` : ''}. Caches and the Trash stay out.</p>
      <div className="bk-lists">
        <Folders title="Also save" empty="Another folder, such as /var/www" all={extras(plan)} taken={plan.folders} change={(next) => setPlan({ ...plan, folders: [...plan.folders.filter((f) => !extras(plan).includes(f)), ...next] })} />
        <Folders title="Leave out" empty="A folder you don’t need, such as /home/pi/Films" all={plan.leaveOut} taken={plan.leaveOut} change={(leaveOut) => setPlan({ ...plan, leaveOut })} />
      </div>
    </>
  )
}

function Folders({ title, empty, all, taken, change }: { title: string; empty: string; all: string[]; taken: string[]; change: (all: string[]) => Promise<void> }) {
  const [text, setText] = useState('')
  const [wrong, setWrong] = useState<string | null>(null)
  const add = (e: FormEvent) => {
    e.preventDefault()
    const path = cleanPath(text)
    const no = folderProblem(path, taken)
    setWrong(no)
    if (no) return
    setText('')
    void change([...all, path])
  }
  return (
    <form className="bk-folders" onSubmit={add}>
      <b>{title}</b>
      {all.map((f) => <span key={f}><Icon name="folder" size={15} /><code title={f}>{f}</code><button type="button" className="round" aria-label={`Remove ${f}`} title="Remove" onClick={() => void change(all.filter((x) => x !== f))}><Icon name="close" size={11} /></button></span>)}
      <div><input className="field" value={text} placeholder={empty} aria-label={`${title}: path`} spellCheck={false} autoCapitalize="off" autoCorrect="off" onChange={(e) => { setText(e.target.value); setWrong(null) }} /><button className="pill" disabled={!text.trim()}>Add</button></div>
      {wrong && <small role="alert">{wrong}</small>}
    </form>
  )
}

function Where({ all: { plan, place, runs, size } }: { all: Backups }) {
  const step = (key: 'days' | 'weeks', by: number, most: number) => void setPlan({ ...plan, [key]: Math.min(most, Math.max(key === 'days' ? 1 : 0, plan[key] + by)) })
  const Steps = ({ name, id, most }: { name: string; id: 'days' | 'weeks'; most: number }) => (
    <span className="bk-steps"><button aria-label={`Fewer ${name}`} disabled={plan[id] <= (id === 'days' ? 1 : 0)} onClick={() => step(id, -1, most)}>−</button><b>{plan[id]}</b><button aria-label={`More ${name}`} disabled={plan[id] >= most} onClick={() => step(id, 1, most)}>+</button> {name}</span>
  )
  return (
    <>
      <h3 className="over">Where and when</h3>
      <div className="group bk-where">
        <div>
          <Icon name="mac" size={24} />
          <span><b>{plan.to ? plan.to : `On this ${COMPUTER}`}</b><small title={place}>{runs.length ? `${bytes(size)} for ${count(runs.length, 'backup')}. ` : ''}{plan.to ? 'In the folder Pi Remote Backups' : 'In the app’s own folder'}</small></span>
          {runs.length > 0 && <button className="pill" onClick={() => void backend.showInFinder([place])}>{SHOW_FILE}</button>}
          {plan.to && <button className="pill" onClick={() => void setPlan({ ...plan, to: null })}>Use the app’s folder</button>}
          <button className="pill" onClick={() => void choosePlace()}>Change…</button>
        </div>
        <div className="with-switch">
          <Icon name="clock" size={24} />
          <span><b>Once a day</b><small>{runs.length ? 'By itself, while the app is open and connected' : 'Begins after your first backup'}</small></span>
          <Switch on={plan.daily} label="Once a day" onChange={(daily) => void setPlan({ ...plan, daily })} />
        </div>
        <div>
          <Icon name="storage" size={24} />
          <span><b>Keep</b><small>One for each day, then one for each week. Older ones go by themselves</small></span>
          <Steps name="days" id="days" most={60} /><Steps name="weeks" id="weeks" most={52} />
        </div>
      </div>
      <p className="bk-hint"><Icon name="lock" size={15} /> A backup holds the passwords and keys of your device. Only your user on this {COMPUTER} can open the folder, but it is not encrypted, so think twice before you choose a USB disk.</p>
    </>
  )
}

/** A backup from inside. It looks like a folder, and nothing in it can be changed. */
function Browser({ run, path }: { run: BackupRun; path: string }) {
  const device = useApp((s) => s.device?.id)
  const [items, setItems] = useState<BackupItem[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [needle, setNeedle] = useState('')
  const go = (to: string) => useBackups.setState({ open: { at: run.at, path: to } })
  useEffect(() => {
    let mine = true
    setItems(null)
    setProblem(null)
    setNeedle('')
    if (device) backend.backupFolder(device, run.at, path).then((all) => mine && setItems(all), (e) => mine && setProblem(toSshError(e).message))
    return () => void (mine = false)
  }, [device, run.at, path])
  const steps = path.split('/').filter(Boolean)
  const shown = items?.filter((i) => i.name.toLowerCase().includes(needle.toLowerCase())).sort((a, b) => Number(b.kind === 'd') - Number(a.kind === 'd') || a.name.localeCompare(b.name))
  const full = (name: string) => `${path === '/' ? '' : path}/${name}`
  const fake = (i: BackupItem): Entry => ({ name: i.name, kind: i.kind === 'd' ? 'folder' : i.kind === 'l' ? 'link' : 'file', target: null, targetKind: null, mode: '', size: i.size, modified: 0, owner: i.owner, group: '', usable: true, filled: i.size > 0 })
  return (
    <Page icon="backup" tint="mint" title={day(run.at)} about={`Saved at ${time(run.at)}, ${count(run.files, 'file')}, ${bytes(run.bytes)}`}
      actions={<button className="pill" onClick={() => useBackups.setState({ open: null })}><Icon name="back" size={13} /> Backups</button>}>
      <nav className="bk-path" aria-label="Folder">
        <button onClick={() => go('/')} disabled={path === '/'}><Icon name="backup" size={14} /> Backup</button>
        {steps.map((s, i) => <span key={i}><Icon name="chevron" size={11} /><button disabled={i === steps.length - 1} onClick={() => go(`/${steps.slice(0, i + 1).join('/')}`)}>{s}</button></span>)}
        <label className="search"><Icon name="search" size={14} /><input value={needle} placeholder="Filter" aria-label="Filter this folder" spellCheck={false} onChange={(e) => setNeedle(e.target.value)} /></label>
      </nav>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {!items && !problem && <div className="reading"><span className="spinner" /> Opening…</div>}
      {shown && shown.length === 0 && <p className="empty">{needle ? 'Nothing here has this in its name' : 'This folder was empty'}</p>}
      {shown && shown.length > 0 && (
        <ul className="bk-items">
          {shown.slice(0, 500).map((i, n) => {
            const at = full(i.name)
            // These are too large a part of the system to take them away even for a moment.
            const whole = path === '/' || path === '/home'
            return (
              <li key={i.name} style={{ animationDelay: `${Math.min(n, 12) * 18}ms` }}>
                <button className="bk-item" disabled={i.kind !== 'd'} onClick={() => go(at)}>
                  <EntryIcon entry={fake(i)} />
                  <span><b title={i.name}>{i.name}</b><small>{[i.kind === 'l' ? 'Link' : bytes(i.size), i.modified ? new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(i.modified / 1e6) : null].filter(Boolean).join(', ')}</small></span>
                </button>
                <span className="bk-do">
                  <button className="pill" onClick={() => void saveFromBackup(run.at, [at])}><Icon name="download" size={13} /> Save to this {COMPUTER}…</button>
                  {!whole && <button className="pill" onClick={() => putBack(run.at, at, i, when(run.at))}><Icon name="putBack" size={13} /> Put back</button>}
                </span>
              </li>
            )
          })}
        </ul>
      )}
      {shown && shown.length > 500 && <p className="empty">The first 500 of {shown.length.toLocaleString('en')}. Use the filter to find others.</p>}
    </Page>
  )
}
