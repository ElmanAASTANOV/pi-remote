import { useEffect, useState, type FormEvent } from 'react'
import { LOCALE, rich, say, sentences } from '../../language'
import { stopUpload } from '../../actions'
import { backend, toSshError, type BackupItem, type BackupPlan, type BackupRun, type Backups, type Entry } from '../../backend'
import { askToDelete, backUp, choosePlace, cleanPath, DAY, extras, flip, folderProblem, holds, loadBackups, PARTS, putBack, saveFromBackup, setPlan, useBackups } from '../../backup'
import { age, bytes, rate } from '../../format'
import { isActive, useApp } from '../../store'
import { BoardView } from '../BoardView'
import { EntryIcon, Icon } from '../icons'
import { useRate } from '../Notices'
import { Page, Switch } from './parts'

/** By the clock of this computer, since the backups are here. */
const time = (at: number) => new Intl.DateTimeFormat(LOCALE, { hour: '2-digit', minute: '2-digit' }).format(at)
const daysAgo = (at: number) => Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / DAY)
function day(at: number) {
  const days = daysAgo(at)
  return days === 0 ? say('backup.today') : days === 1 ? say('backup.yesterday') : new Intl.DateTimeFormat(LOCALE, { weekday: 'long', day: 'numeric', month: 'short' }).format(at)
}
const when = (at: number) => {
  const days = daysAgo(at)
  return days === 0 ? say('backup.todayAt', { time: time(at) }) : days === 1 ? say('backup.yesterdayAt', { time: time(at) }) : say('backup.at', { day: day(at), time: time(at) })
}

export function BackupPage() {
  const { all, problem, open, waits } = useBackups()
  useEffect(() => void loadBackups(), [])
  const run = all?.runs.find((r) => r.at === open?.at)
  if (open && run) return <Browser run={run} path={open.path} />
  return (
    <Page icon="backup" tint="mint" title={say('backup.backup')} about={!all ? say('backup.reading') : all.gone ? say('backup.folderNotThere') : all.runs.length ? say('backup.onThis', { n: all.runs.length, size: bytes(all.size) }) : say('backup.noBackupYet')}>
      {problem && <p className="problem" role="alert">{problem} <button className="link" onClick={() => void loadBackups()}>{say('backup.lookAgain')}</button></p>}
      {!all && !problem && <div className="reading"><span className="spinner" /> {say('backup.lookingBackups')}</div>}
      {all?.gone && <p className="problem" role="alert">{rich('backup.folderNotThereRight', { to: all.plan.to, link: (words) => <button className="link" onClick={() => void loadBackups()}>{words}</button> })}</p>}
      {all?.gone && <Where all={all} />}
      {all && !all.gone && (
        <>
          <Scene all={all} />
          {waits && all.plan.daily && <p className="bk-note"><Icon name="clock" size={17} /><span>{say('backup.todaysBackupDidNot', { waits })}</span></p>}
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
    ? active.state === 'waiting' ? [say('backup.waiting'), say('backup.somethingElseBeingCopied')]
      : part === null ? [say('backup.comparing'), say('backup.lookingWhatChangedSince')]
        : [say('backup.savingWhatNew'), speed ? say('backup.ofSizeSpeed', { sent: bytes(active.sent), total: bytes(active.total), speed: rate(speed) }) : say('backup.ofSize', { sent: bytes(active.sent), total: bytes(active.total) })]
    : last ? [fresh ? say('backup.filesAreSaved') : say('backup.timeNewBackup'), say('backup.saved', { now: age(Date.now() - last.at), n: last.files, bytes: bytes(last.bytes) })]
      : [say('backup.nothingSavedYet'), say('backup.cardCanBreakAny')]
  return (
    <section className={`bk-scene ${active ? 'is-busy' : last ? (fresh ? 'is-safe' : 'is-old') : 'is-none'}`}>
      <div className="bk-way">
        <span className="bk-pi"><BoardView model={model} /></span>
        <span className="bk-line" aria-hidden="true">{active && [0, 1, 2, 3].map((n) => <i key={n} style={{ animationDelay: `${n * -.45}s` }}><b /></i>)}</span>
        <span className="bk-ring" role={active ? 'progressbar' : undefined} aria-label={active ? say('backup.backup') : undefined} aria-valuenow={part === null ? undefined : Math.floor(part * 100)}>
          <svg viewBox="0 0 100 100" aria-hidden="true" className={active && part === null ? 'turns' : ''}>
            <circle cx="50" cy="50" r="44" />
            <circle className="part" cx="50" cy="50" r="44" pathLength="1" strokeDasharray="1" strokeDashoffset={active ? 1 - (part ?? .22) : last ? 0 : 1} transform="rotate(-90 50 50)" />
          </svg>
          <em key={active ? 'busy' : 'rest'}>{part !== null ? <>{Math.floor(part * 100)}<small>%</small></> : <Icon name={active ? 'refresh' : last ? (fresh ? 'check' : 'clock') : 'backup'} size={34} />}</em>
        </span>
        <span className="bk-line" aria-hidden="true">{active && [0, 1, 2, 3].map((n) => <i key={n} style={{ animationDelay: `${n * -.45 - .2}s` }}><b /></i>)}</span>
        <span className="bk-mac"><Icon name="mac" size={70} /><small>{say('backup.this')}</small></span>
      </div>
      <footer>
        <div><h3>{title}</h3><small>{text}</small></div>
        {active ? <button className="pill" onClick={() => stopUpload(active)}>{say('backup.stop')}</button> : <button className="pill bk-go" onClick={() => void backUp()}><Icon name="backup" size={15} /> {say('backup.backUpNow')}</button>}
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
    <ol className="bk-days" aria-label={say('backup.lastTwoWeeks')}>
      {days.map((d) => {
        const n = runs.filter((r) => same(r.at, d)).length
        return <li key={d} className={n ? 'has' : ''} title={say('backup.dayHas', { day: day(d), what: n ? say('backup.backupsCount', { n }) : say('backup.none') })}><i /><small>{new Intl.DateTimeFormat(LOCALE, { weekday: 'narrow' }).format(d)}</small></li>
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
      <h3 className="over">{say('backup.yourBackups')} <small>{say('backup.openOneGetFiles')}</small></h3>
      <ul className="bk-runs">
        {(all ? runs : runs.slice(0, SHOWN)).map((r, i) => (
          <li key={r.at} style={{ animationDelay: `${Math.min(i, 8) * 45}ms` }}>
            <button className="bk-open" onClick={() => useBackups.setState({ open: { at: r.at, path: '/' } })}>
              <span className="bk-date"><b>{day(r.at)}</b><small>{time(r.at)}</small></span>
              <span className="bk-new">
                {r.fresh > 0 && <i style={{ transform: `scaleX(${Math.max(.015, r.freshBytes / most)})` }} />}
                <small>{r.fresh ? say('backup.fresh', { n: r.fresh, size: bytes(r.freshBytes) }) : say('backup.nothingHadChanged')}</small>
                {r.missed > 0 && <small className="bk-missed" title={r.missing.slice(0, 12).join('\n')}><Icon name="warning" size={12} /> {say(r.whole ? 'backup.leftOutWhole' : 'backup.leftOutClosed', { n: r.missed })}</small>}
              </span>
              <span className="bk-all"><b>{bytes(r.bytes)}</b><small>{say('files.files', { n: r.files })}</small></span>
              <Icon name="chevron" size={14} />
            </button>
            <button className="round" aria-label={say('backup.deleteBackup2', { at: when(r.at) })} title={say('backup.delete')} onClick={() => askToDelete(r.at, when(r.at))}><Icon name="trash" size={15} /></button>
          </li>
        ))}
      </ul>
      {runs.length > SHOWN && <button className="link bk-more" onClick={() => setAll(!all)}>{all ? say('backup.showFewer') : say('backup.showAll', { n: runs.length })}</button>}
    </>
  )
}

function What({ plan, programs }: { plan: BackupPlan; programs: number | undefined }) {
  return (
    <>
      <h3 className="over">{say('backup.whatSaved')}</h3>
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
      <p className="bk-hint"><Icon name="program" size={15} /> {programs ? say('backup.listAlwaysNow', { programs }) : say('backup.listAlways')}</p>
      <div className="bk-lists">
        <Folders title={say('backup.alsoSave')} empty={say('backup.anotherFolderSuchAs')} all={extras(plan)} taken={plan.folders} change={(next) => setPlan({ ...plan, folders: [...plan.folders.filter((f) => !extras(plan).includes(f)), ...next] })} />
        <Folders title={say('backup.leaveOut')} empty={say('backup.folderDontNeedSuch')} all={plan.leaveOut} taken={plan.leaveOut} change={(leaveOut) => setPlan({ ...plan, leaveOut })} />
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
      {all.map((f) => <span key={f}><Icon name="folder" size={15} /><code title={f}>{f}</code><button type="button" className="round" aria-label={say('backup.remove', { name: f })} title={say('backup.remove2')} onClick={() => void change(all.filter((x) => x !== f))}><Icon name="close" size={11} /></button></span>)}
      <div><input className="field" value={text} placeholder={empty} aria-label={say('backup.path', { title })} spellCheck={false} autoCapitalize="off" autoCorrect="off" onChange={(e) => { setText(e.target.value); setWrong(null) }} /><button className="pill" disabled={!text.trim()}>{say('backup.add')}</button></div>
      {wrong && <small role="alert">{wrong}</small>}
    </form>
  )
}

function Where({ all: { plan, place, runs, size } }: { all: Backups }) {
  const step = (key: 'days' | 'weeks', by: number, most: number) => void setPlan({ ...plan, [key]: Math.min(most, Math.max(key === 'days' ? 1 : 0, plan[key] + by)) })
  const Steps = ({ name, id, most }: { name: string; id: 'days' | 'weeks'; most: number }) => (
    <span className="bk-steps"><button aria-label={say('backup.fewer', { name })} disabled={plan[id] <= (id === 'days' ? 1 : 0)} onClick={() => step(id, -1, most)}>−</button><b>{plan[id]}</b><button aria-label={say('backup.more', { name })} disabled={plan[id] >= most} onClick={() => step(id, 1, most)}>+</button> {name}</span>
  )
  return (
    <>
      <h3 className="over">{say('backup.whereWhen')}</h3>
      <div className="group bk-where">
        <div>
          <Icon name="mac" size={24} />
          <span><b>{plan.to ? plan.to : say('backup.onThis2')}</b><small title={place}>{sentences(runs.length > 0 && say('backup.for', { size: bytes(size), n: runs.length }), plan.to ? say('backup.folderPiRemoteBackups') : say('backup.appsOwnFolder'))}</small></span>
          {runs.length > 0 && <button className="pill" onClick={() => void backend.showInFinder([place])}>{say('notices.showFile')}</button>}
          {plan.to && <button className="pill" onClick={() => void setPlan({ ...plan, to: null })}>{say('backup.useAppsFolder')}</button>}
          <button className="pill" onClick={() => void choosePlace()}>{say('backup.change')}</button>
        </div>
        <div className="with-switch">
          <Icon name="clock" size={24} />
          <span><b>{say('backup.onceDay')}</b><small>{runs.length ? say('backup.byItselfWhileApp') : say('backup.beginsAfterFirstBackup')}</small></span>
          <Switch on={plan.daily} label={say('backup.onceDay')} onChange={(daily) => void setPlan({ ...plan, daily })} />
        </div>
        <div>
          <Icon name="storage" size={24} />
          <span><b>{say('backup.keep')}</b><small>{say('backup.oneEachDayThen')}</small></span>
          <Steps name={say('backup.days')} id="days" most={60} /><Steps name={say('backup.weeks')} id="weeks" most={52} />
        </div>
      </div>
      <p className="bk-hint"><Icon name="lock" size={15} /> {say('backup.backupHoldsPasswordsKeys')}</p>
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
    <Page icon="backup" tint="mint" title={day(run.at)} about={say('backup.savedAt', { at: time(run.at), n: run.files, bytes: bytes(run.bytes) })}
      actions={<button className="pill" onClick={() => useBackups.setState({ open: null })}><Icon name="back" size={13} /> {say('backup.backups')}</button>}>
      <nav className="bk-path" aria-label={say('backup.folder')}>
        <button onClick={() => go('/')} disabled={path === '/'}><Icon name="backup" size={14} /> {say('backup.backup')}</button>
        {steps.map((s, i) => <span key={i}><Icon name="chevron" size={11} /><button disabled={i === steps.length - 1} onClick={() => go(`/${steps.slice(0, i + 1).join('/')}`)}>{s}</button></span>)}
        <label className="search"><Icon name="search" size={14} /><input value={needle} placeholder={say('backup.filter')} aria-label={say('backup.filterFolder')} spellCheck={false} onChange={(e) => setNeedle(e.target.value)} /></label>
      </nav>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {!items && !problem && <div className="reading"><span className="spinner" /> {say('backup.opening')}</div>}
      {shown && shown.length === 0 && <p className="empty">{needle ? say('backup.nothingHereHasName') : say('backup.folderWasEmpty')}</p>}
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
                  <span><b title={i.name}>{i.name}</b><small>{[i.kind === 'l' ? say('backup.link') : bytes(i.size), i.modified ? new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' }).format(i.modified / 1e6) : null].filter(Boolean).join(', ')}</small></span>
                </button>
                <span className="bk-do">
                  <button className="pill" onClick={() => void saveFromBackup(run.at, [at])}><Icon name="download" size={13} /> {say('backup.saveToThis')}</button>
                  {!whole && <button className="pill" onClick={() => putBack(run.at, at, i, when(run.at))}><Icon name="putBack" size={13} /> {say('backup.putBack2')}</button>}
                </span>
              </li>
            )
          })}
        </ul>
      )}
      {shown && shown.length > 500 && <p className="empty">{say('backup.first500UseFilter', { n: shown.length })}</p>}
    </Page>
  )
}
