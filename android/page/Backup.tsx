/** Copies of the device on this phone, and getting files back from them. */
import { useEffect, useState } from 'react'
import { count, dates, say } from '../../src/language'
import { stopUpload } from '../../src/actions'
import { backend, toSshError, type BackupItem, type BackupPlan, type BackupRun, type Backups, type Entry } from '../../src/backend'
import { backUp, cleanPath, DAY, extras, flip, folderProblem, holds, loadBackups, PARTS, putBack, saveFromBackup, setPlan, useBackups } from '../../src/backup'
import { age, bytes } from '../../src/format'
import { isActive, useApp } from '../../src/store'
import { BoardView } from './Board'
import { EntryIcon, Icon } from '../../src/ui/icons'
import { askToDeleteBackup } from './careful'
import { open } from './nav'
import { Badge, Bar, Empty, Field, FormSheet, Group, IconButton, Next, Row, Scroll, showActions, Spinner, SwitchRow, TextButton, type Tint } from './parts'

/** By the clock of this phone, since the backups are here. */
const CLOCK = dates({ hour: '2-digit', minute: '2-digit' })
const WEEKDAY = dates({ weekday: 'long', day: 'numeric', month: 'short' })
const time = (at: number) => CLOCK.format(at)
function day(at: number, now = Date.now()) {
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / DAY)
  return days === 0 ? say('backup.today') : days === 1 ? say('backup.yesterday') : WEEKDAY.format(at)
}
const when = (at: number) => { const d = day(at); return d === say('backup.today') ? say('backup.todayAt', { time: time(at) }) : d === say('backup.yesterday') ? say('backup.yesterdayAt', { time: time(at) }) : say('backup.at', { day: d, time: time(at) }) }
const TINTS: Tint[] = ['blue', 'slate', 'green', 'amber']
const SHOWN = 6

export function BackupPage() {
  const { all, problem, waits } = useBackups()
  const [more, setMore] = useState(false)
  const [adding, setAdding] = useState<'folders' | 'leaveOut' | null>(null)
  useEffect(() => void loadBackups(), [])
  const plan = all?.plan
  const listOf = (what: 'folders' | 'leaveOut') => (what === 'folders' ? extras(plan!) : plan!.leaveOut)
  const setList = (what: 'folders' | 'leaveOut', next: string[]) => void setPlan(what === 'folders' ? { ...plan!, folders: [...plan!.folders.filter((f) => !extras(plan!).includes(f)), ...next] } : { ...plan!, leaveOut: next })
  return (
    <>
      <Bar title={say('backup.backup')} />
      <Scroll onRefresh={loadBackups}>
        {problem && <p className="problem" role="alert">{problem}</p>}
        {!all || !plan ? !problem && <Spinner text={say('backup.lookingBackups')} /> : (
          <>
            <Scene all={all} />
            {waits && plan.daily && <p className="strip"><Icon name="clock" size={22} />{say('backup.todaysBackupDidNotBegin', { waits })}</p>}
            {all.runs.length > 0 && (
              <Group title={say('backup.yourBackups')} note={say('backup.phoneOpenOneGet', { size: bytes(all.size) })}>
                <div className="card list">
                  {(more ? all.runs : all.runs.slice(0, SHOWN)).map((r) => <Run key={r.at} run={r} />)}
                  {all.runs.length > SHOWN && <button className="row" onClick={() => setMore(!more)}><span className="row-text"><b className="go">{more ? say('backup.showFewer') : say('backup.showAll', { n: all.runs.length })}</b></span></button>}
                </div>
              </Group>
            )}
            <Group title={say('backup.whatSaved')} note={say('backup.listAlways')}>
              <div className="card list">{PARTS.map((p, i) => <SwitchRow key={p.id} lead={<Badge icon={p.icon} tint={TINTS[i]!} />} title={p.name} note={p.text} on={holds(plan, p)} onChange={() => void setPlan(flip(plan, p))} />)}</div>
            </Group>
            {([['folders', say('backup.alsoSave')], ['leaveOut', say('backup.leaveOut')]] as const).map(([what, title]) => (
              <Group key={what} title={title} action={<TextButton onClick={() => setAdding(what)}>{say('backup.add')}</TextButton>}>
                <div className="card list">
                  {listOf(what).map((f) => <Row key={f} lead={<span className="row-sign"><Icon name="folder" size={20} /></span>} title={f} end={<IconButton icon="close" label={say('backup.remove', { name: f })} onClick={() => setList(what, listOf(what).filter((x) => x !== f))} />} />)}
                  {!listOf(what).length && <Row title={say('backup.noFolder')} note={what === 'folders' ? say('backup.suchAsVarWww') : say('backup.suchAsHomePi')} />}
                </div>
              </Group>
            ))}
            <Group title={say('taskForm.when')}>
              <div className="card list">
                <SwitchRow lead={<Badge icon="clock" tint="green" />} title={say('backup.onceDay')} note={all.runs.length ? say('backup.byItselfWhileAppOpen') : say('backup.beginsAfterFirstBackup')} on={plan.daily} onChange={(daily) => void setPlan({ ...plan, daily })} />
                <Steps plan={plan} id="days" name={say('backup.daysKeep')} note={say('backup.oneBackupEach')} least={1} most={60} />
                <Steps plan={plan} id="weeks" name={say('backup.weeksKeep')} note={say('backup.thenOneEachWeek')} least={0} most={52} />
              </div>
            </Group>
            <p className="footnote">{say('backup.backupsLieAppsOwn')}</p>
          </>
        )}
      </Scroll>
      {adding && plan && <AddFolder title={adding === 'folders' ? say('backup.alsoSaveFolder') : say('backup.leaveOutFolder')} hint={adding === 'folders' ? '/var/www' : '/home/pi/Films'} taken={adding === 'folders' ? plan.folders : plan.leaveOut} onClose={() => setAdding(null)} onAdd={(path) => setList(adding, [...listOf(adding), path])} />}
    </>
  )
}

function Steps({ plan, id, name, note, least, most }: { plan: BackupPlan; id: 'days' | 'weeks'; name: string; note: string; least: number; most: number }) {
  const step = (by: number) => void setPlan({ ...plan, [id]: Math.min(most, Math.max(least, plan[id] + by)) })
  return <Row title={name} note={note} end={<span className="stepper"><button aria-label={say('backup.fewer2', { id })} disabled={plan[id] <= least} onClick={() => step(-1)}>−</button><b>{plan[id]}</b><button aria-label={say('backup.more2', { id })} disabled={plan[id] >= most} onClick={() => step(1)}>+</button></span>} />
}

function AddFolder({ title, hint, taken, onClose, onAdd }: { title: string; hint: string; taken: string[]; onClose: () => void; onAdd: (path: string) => void }) {
  const [text, setText] = useState('/')
  return <FormSheet title={title} button={say('backup.add')} onClose={onClose} run={() => folderProblem(cleanPath(text), taken) ?? void onAdd(cleanPath(text))}><Field label={say('backup.pathDevice')} value={text} onChange={setText} hint={hint} kind="url" focus /></FormSheet>
}

/** The Pi, this phone, and what flows between them. */
function Scene({ all }: { all: Backups }) {
  const model = useApp((s) => s.info!.model)
  const active = useApp((s) => s.uploads.find((u) => u.kind === 'backup' && isActive(u)) ?? null)
  const last = all.runs[0]
  const part = active?.total ? active.sent / active.total : null
  const fresh = !!last && Date.now() - last.at < 2 * DAY
  const [title, text] = active
    ? active.state === 'waiting' ? [say('backup.waiting'), say('backup.somethingElseBeingCopied')] : part === null ? [say('backup.comparing'), say('backup.lookingWhatChanged')] : [say('backup.savingWhatNew'), say('backup.keepAppOpen', { sent: bytes(active.sent), total: bytes(active.total!) })]
    : last ? [fresh ? say('backup.filesAreSaved') : say('backup.timeNewBackup2'), say('backup.saved', { now: age(Date.now() - last.at), n: last.files, bytes: bytes(last.bytes) })] : [say('backup.nothingSavedYet'), say('backup.cardCanBreakAny')]
  return (
    <section className={active || fresh ? 'hero green backup' : last ? 'hero amber backup' : 'hero none backup'}>
      <div className="backup-way" aria-hidden="true">
        <span className="tube-end board"><BoardView model={model} /></span><span className={active ? 'flow on' : 'flow'}><i /><i /><i /></span>
        <span className="backup-ring"><svg viewBox="0 0 100 100" className={active && part === null ? 'turns' : ''}><circle cx="50" cy="50" r="44" /><circle className="run" cx="50" cy="50" r="44" pathLength="1" strokeDasharray="1" strokeDashoffset={active ? 1 - (part ?? .22) : last ? 0 : 1} /></svg>{part !== null ? <b>{Math.floor(part * 100)}%</b> : <Icon name={active ? 'refresh' : fresh ? 'check' : last ? 'clock' : 'backup'} size={34} />}</span>
        <span className={active ? 'flow on' : 'flow'}><i /><i /><i /></span><span className="tube-end"><Icon name="phone" size={42} /></span>
      </div>
      <h2>{title}</h2><p>{text}</p>
      {active ? <button className="soft" onClick={() => stopUpload(active)}>{say('backup.stop')}</button> : <button className="strong" onClick={() => void backUp()}><Icon name="backup" size={21} />{say('backup.backUpNow')}</button>}
    </section>
  )
}

const Run = ({ run: r }: { run: BackupRun }) => (
  <Row lead={<span className={r.missed ? 'row-sign warn' : 'row-sign on'}><Icon name={r.missed ? 'warning' : 'check'} size={20} /></span>} title={`${day(r.at)}, ${time(r.at)}`}
    note={[r.fresh ? say('backup.newFiles', { n: r.fresh, size: bytes(r.freshBytes) }) : say('backup.nothingHadChanged'), r.missed > 0 && say('backup.leftOut', { missed: r.missed })].filter(Boolean).join(', ')} end={<Next />} onClick={() => open({ is: 'backup', at: r.at, path: '/' })} />
)

const fake = (i: BackupItem): Entry => ({ name: i.name, kind: i.kind === 'd' ? 'folder' : i.kind === 'l' ? 'link' : 'file', target: null, targetKind: null, mode: '', size: i.size, modified: 0, owner: i.owner, group: '', usable: true, filled: i.size > 0 })
const MOST = 500

/** A backup from inside. It looks like a folder, and nothing in it can be changed. */
export function BackupFolder({ at, path }: { at: number; path: string }) {
  const device = useApp((s) => s.device?.id)
  const run = useBackups((s) => s.all?.runs.find((r) => r.at === at))
  const [items, setItems] = useState<BackupItem[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [words, setWords] = useState('')
  useEffect(() => {
    let mine = true
    if (device) backend.backupFolder(device, at, path).then((all) => mine && setItems(all), (e) => mine && setProblem(toSshError(e).message))
    return () => void (mine = false)
  }, [device, at, path])
  const shown = items?.filter((i) => i.name.toLowerCase().includes(words.trim().toLowerCase())).sort((a, b) => Number(b.kind === 'd') - Number(a.kind === 'd') || a.name.localeCompare(b.name))
  // These are too large a part of the system to take them away even for a moment.
  const whole = path === '/' || path === '/home'
  const actions = (i: BackupItem) => {
    const full = `${path === '/' ? '' : path}/${i.name}`
    showActions({ title: i.name, note: say('backup.asWas', { at: when(at) }), lead: <span className="sheet-icon"><EntryIcon entry={fake(i)} /></span>, items: [
      ...(i.kind === 'd' ? [{ label: say('backup.open'), icon: 'folder' as const, run: () => open({ is: 'backup', at, path: full }) }] : []),
      { label: say('backup.savePhone'), icon: 'download', note: say('backup.toDownloads'), run: () => void saveFromBackup(at, [full]) },
      ...(whole ? [] : [{ label: say('backup.putBackDevice'), icon: 'putBack' as const, note: say('backup.whatThereNowGoes'), run: () => putBack(at, full, i, when(at)) }]),
    ] })
  }
  return (
    <>
      <Bar title={path === '/' ? day(at) : path.slice(path.lastIndexOf('/') + 1)} note={path === '/' ? run && say('backup.atTime', { time: time(at), n: run.files, bytes: bytes(run.bytes) }) : say('backup.backupOf2', { at: when(at) })}>
        {path === '/' && <IconButton icon="trash" label={say('backup.deleteBackup3')} onClick={() => askToDeleteBackup(at, when(at))} />}
      </Bar>
      <Scroll>
        {items && items.length > 12 && <label className="search-box"><input type="search" placeholder={say('bar.searchFolder')} value={words} autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={(e) => setWords(e.target.value)} /></label>}
        {problem && <p className="problem" role="alert">{problem}</p>}
        {!items && !problem && <Spinner text={say('backup.opening')} />}
        {run && run.missed > 0 && path === '/' && <p className="strip"><Icon name="warning" size={22} />{say(run.whole ? 'backup.leftOutWhole' : 'backup.leftOutClosed', { n: run.missed })}.</p>}
        {shown?.length === 0 && <Empty icon="folder" title={words ? say('backup.nothingFound') : say('backup.folderWasEmpty')} />}
        <ul className="entries">{shown?.slice(0, MOST).map((i) => (
          <li key={i.name}><button className="entry" onClick={() => (i.kind === 'd' ? open({ is: 'backup', at, path: `${path === '/' ? '' : path}/${i.name}` }) : actions(i))}><span className="entry-icon"><EntryIcon entry={fake(i)} /></span><span className="row-text"><b>{i.name}</b><small>{i.kind === 'l' ? say('backup.link') : bytes(i.size)}</small></span></button><IconButton icon="dots" label={say('store.moreFor', { name: i.name })} onClick={() => actions(i)} /></li>
        ))}</ul>
        {shown && shown.length > MOST && <p className="footnote">{say('backup.firstSearchFindOthers', { most: count(MOST), all: count(shown.length) })}</p>}
      </Scroll>
    </>
  )
}
