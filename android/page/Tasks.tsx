/** Your tasks: three columns side by side, one at a time on the screen. They live in one Markdown file on the device, see src/tasks.ts. */
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { create } from 'zustand'
import { crumbs, joinPath, opensAs, parentOf } from '../../src/files'
import { usePeople } from '../../src/people'
import { usePlaceForm } from '../../src/placeForm'
import { adding, changing, moving, newId, removing, STATES, tidy, type Status, type Task } from '../../src/probe/tickets'
import { fileName, tell, useApp } from '../../src/store'
import { changeTasks, keepTasksIn, loadTasks, saveAgain, useBoard, useTasks } from '../../src/tasks'
import { Avatar } from '../../src/ui/Avatar'
import { EntryIcon, Icon } from '../../src/ui/icons'
import { useCardTouch } from './cards'
import { goAway, slide } from './glide'
import { leavePage, open, openApp } from './nav'
import { Bar, buzz, Chips, Empty, Field, FormSheet, IconButton, LongField, Next, Row, Scroll, showActions, Spinner } from './parts'

/** The sheet for a task: one to change, or a new one for a column. */
const useSheet = create<{ on: Task | Status | null }>(() => ({ on: null }))
const show = (on: Task | Status | null) => useSheet.setState({ on })
export function newTask() { openApp('tasks'); show('todo') }

/** Coming back to the page within this time reads nothing anew. */
const FRESH = 20_000
const NEXT: Record<Status, Status> = { todo: 'doing', doing: 'done', done: 'todo' }
const nameOf = (status: Status) => STATES.find((s) => s.id === status)!.name

/** An empty ring, a half full one, and a tick. */
const Ring = ({ status }: { status: Status }) => (
  <svg className={`tring ${status}`} viewBox="0 0 26 26" aria-hidden="true"><circle cx="13" cy="13" r="10.5" />{status === 'doing' && <path className="half" d="M13 6a7 7 0 0 1 0 14z" />}{status === 'done' && <path className="ok" d="m8.500 13.300 3.200 3.200 6-6.600" pathLength={1} />}</svg>
)

function useMe() { const user = useApp((s) => s.info!.user); return useApp((s) => s.as) ?? user }
function useTilde() { const home = useApp((s) => s.home); return (path: string) => (home && path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path) }

export function TasksPage() {
  const [key, board] = useBoard(true, FRESH)
  const me = useMe()
  const known = usePeople((s) => s.people?.all)
  const tilde = useTilde()
  const { on } = useSheet()
  const [only, setOnly] = useState<string | null>(null)
  const [at, setAt] = useState<Status>('todo')
  /** The one that was done just now, so that only its tick is drawn. */
  const [fresh, setFresh] = useState(0)
  const pages = useRef<HTMLDivElement>(null)
  const chips = useRef<HTMLDivElement>(null)
  useEffect(() => () => show(null), [])
  // A page that was out of sight forgets how far it was scrolled.
  const stays = useRef(at)
  stays.current = at
  useLayoutEffect(() => { const box = pages.current; if (box) box.scrollLeft = box.clientWidth * STATES.findIndex((s) => s.id === stays.current) }, [])

  const tasks = board?.tasks ?? []
  const people = [...new Set([me, ...tasks.map((t) => t.who).filter(Boolean), ...(known?.filter((p) => p.canSignIn && p.name !== 'root').map((p) => p.name) ?? [])])]
  const busy = people.filter((p) => tasks.some((t) => t.who === p))
  const who = only !== null && busy.includes(only) ? only : null
  const shown = who === null ? tasks : tasks.filter((t) => t.who === who)
  const done = shown.filter((t) => t.status === 'done').length

  const move = (task: Task, status: Status, before: number | null) => {
    if (status === 'done' && task.status !== 'done') setFresh(task.id)
    changeTasks(key, moving(task.id, status, before))
  }
  const top = (status: Status) => tasks.find((t) => t.status === status)?.id ?? null
  /** The card leaves to the side its new column is on. */
  const send = async (task: Task, status: Status) => {
    if (task.status === status) return
    if (board?.locked) return tell({ bad: true, text: board.locked })
    buzz(10)
    const way = STATES.findIndex((s) => s.id === status) - STATES.findIndex((s) => s.id === task.status)
    await goAway(pages.current?.querySelector(`[data-task="${task.id}"]`), way)
    slide(pages.current, () => flushSync(() => move(task, status, top(status))))
    chips.current?.querySelectorAll('button')[STATES.findIndex((s) => s.id === status)]?.animate([{ transform: 'scale(1.12)' }, { transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.34, 1.24, .5, 1)' })
  }
  const remove = async (task: Task) => {
    if (board?.locked) return tell({ bad: true, text: board.locked })
    const place = Math.max(0, tasks.findIndex((t) => t.id === task.id))
    await goAway(pages.current?.querySelector(`[data-task="${task.id}"]`), 0)
    slide(pages.current, () => flushSync(() => changeTasks(key, removing(task.id))))
    tell({ text: `Deleted “${task.title}”.`, action: { label: 'Undo', run: () => slide(pages.current, () => flushSync(() => changeTasks(key, adding(task, place)))) } })
  }
  const menu = (task: Task) => {
    const mates = shown.filter((t) => t.status === task.status)
    showActions({ title: task.title || 'No title', note: [nameOf(task.status), task.who].filter(Boolean).join(', '), items: [
      { label: 'Change', icon: 'edit', run: () => show(task) },
      ...STATES.filter((s) => s.id !== task.status).map((s) => ({ label: s.id === 'done' ? 'It is done' : `Move to ${s.name}`, icon: s.id === 'done' ? 'check' as const : 'chevron' as const, run: () => void send(task, s.id) })),
      ...(mates[0]?.id === task.id ? [] : [{ label: 'To the top', icon: 'up' as const, run: () => slide(pages.current, () => flushSync(() => move(task, task.status, mates[0]!.id))) }]),
      null,
      { label: 'Delete', icon: 'trash', bad: true, run: () => void remove(task) },
    ] })
  }
  const latest = useRef({ tasks, menu, move, send })
  latest.current = { tasks, menu, move, send }
  const has = board?.doc !== undefined && board?.doc !== null
  useCardTouch(pages, chips, has, {
    menu: (id) => { const t = latest.current.tasks.find((x) => x.id === id); if (t) latest.current.menu(t) },
    put: (id, before) => { const t = latest.current.tasks.find((x) => x.id === id); if (t) latest.current.move(t, t.status, before) },
    send: (id, n) => { const t = latest.current.tasks.find((x) => x.id === id); if (t) void latest.current.send(t, STATES[n]!.id) },
  })
  const go = (status: Status) => { buzz(6); const box = pages.current; box?.scrollTo({ left: box.clientWidth * STATES.findIndex((s) => s.id === status), behavior: 'smooth' }) }

  if (!board?.doc) return (
    <>
      <Bar title="Tasks" />
      {board?.gone ? <Empty icon="file" title="Your tasks are not there" text={`${tilde(board.path)} is missing. Maybe its disk is not plugged in, or somebody moved the file.`}><button className="strong" onClick={() => loadTasks(key)}>Try again</button><button className="text-button" onClick={() => open({ is: 'task-file' })}>New file, or another one</button></Empty>
        : board?.trouble ? <Empty icon="warning" title="Your tasks can’t be read" text={board.trouble}><button className="strong" onClick={() => loadTasks(key)}>Try again</button><button className="text-button" onClick={() => open({ is: 'task-file' })}>Choose another file</button></Empty>
          : <Spinner text="Reading your tasks…" />}
    </>
  )
  if (board.version === null && !tasks.length && !board.waiting.length) return <Start path={tilde(board.path)} create={() => keepTasksIn(key, board.path, 'new')} />

  const more = () => showActions({ title: 'Tasks', note: tilde(board.path), items: [
    { label: 'Another place or file', icon: 'folder', run: () => open({ is: 'task-file' }) },
    { label: 'Open the file as text', icon: 'file', disabled: board.version === null, run: () => open({ is: 'editor', path: board.path, as: board.as }) },
    { label: 'Read it again', icon: 'refresh', run: () => loadTasks(key) },
  ] })
  const whose = () => showActions({ title: 'Whose tasks?', items: [{ label: 'All', icon: who === null ? 'check' : 'people', run: () => setOnly(null) }, ...busy.map((p) => ({ label: p, icon: p === who ? 'check' as const : 'person' as const, note: `${tasks.filter((t) => t.who === p && t.status !== 'done').length} open`, run: () => setOnly(p) }))] })

  return (
    <>
      <Bar title="Tasks" note={`${tilde(board.path)}, ${board.locked ? 'only to read' : board.trouble ? 'not saved' : board.waiting.length ? 'saving…' : 'saved'}`}>
        {busy.length > 1 && <button type="button" className="faces" aria-label={who ? `Only tasks of ${who}. Change` : 'Whose tasks to show'} onClick={whose}>{(who ? [who] : busy.slice(0, 3)).map((p) => <Avatar key={p} name={p} size={34} />)}</button>}
        <IconButton icon="dots" label="More" onClick={more} />
      </Bar>
      <div className="task-sum"><span><i style={{ transform: `scaleX(${shown.length ? done / shown.length : 0})` }} /></span><p role="status"><b>{shown.length ? `${done} of ${shown.length} done` : 'No tasks yet'}</b>{who ? `, only those of ${who}` : shown.length ? '. Tap a circle to move one on' : ''}</p></div>
      {board.trouble && <p className="problem task-problem" role="alert">{board.trouble}<button className="soft" onClick={() => (board.waiting.length ? saveAgain(key) : loadTasks(key))}>Try again</button></p>}
      <div className="task-tabs" ref={chips}><Chips label="Which tasks" value={at} options={STATES.map((s) => ({ value: s.id, name: `${s.name}  ${shown.filter((t) => t.status === s.id).length}` }))} onChange={go} /></div>
      <div className="task-pages" ref={pages} onScroll={(e) => { const b = e.currentTarget; const now = STATES[Math.round(b.scrollLeft / b.clientWidth)]?.id; if (now && now !== at) setAt(now) }}>
        {STATES.map((s) => {
          const mine = shown.filter((t) => t.status === s.id)
          return (
            <section key={s.id} className="scroll" aria-label={s.name} data-lane={s.id}>
              <ul>{mine.map((t) => <Card key={t.id} task={t} fresh={fresh === t.id} go={send} />)}</ul>
              {!mine.length && <p className="task-none">{s.id === 'todo' ? (tasks.length ? 'Nothing left to do' : 'Write down your first task') : s.id === 'doing' ? 'Nobody works on anything right now' : 'Nothing is done yet'}</p>}
            </section>
          )
        })}
      </div>
      {!board.locked && <button className="fab wide" onClick={() => show(at)}><Icon name="plus" size={24} />New task</button>}
      {on !== null && <TaskSheet key={typeof on === 'string' ? on : on.id} on={on} people={people} onRemove={remove} save={(old, typed) => {
        const task = tidy(typed)
        slide(pages.current, () => flushSync(() => {
          if (!old) return changeTasks(key, adding({ ...task, id: newId() }))
          // Only what you changed, so it does not undo what somebody else did.
          const { title, text, who: whom } = task
          const changed = { ...(title !== old.title && { title }), ...(text !== old.text && { text }), ...(whom !== old.who && { who: whom }) }
          if (Object.keys(changed).length) changeTasks(key, changing(old, changed))
          if (task.status !== old.status) move(old, task.status, top(task.status))
        }))
        if (task.status !== at) go(task.status)
      }} />}
    </>
  )
}

const Card = memo(function Card({ task, fresh, go }: { task: Task; fresh: boolean; go: (task: Task, to: Status) => unknown }) {
  const { status, title, text, who } = task
  return (
    <li data-task={task.id} className={`task ${status}${fresh ? ' fresh' : ''}`}>
      <button type="button" className="task-ring" aria-label={`${title}: ${status === 'todo' ? 'start it' : status === 'doing' ? 'it is done' : 'not done after all'}`} onClick={() => go(task, NEXT[status])}><Ring status={status} /></button>
      <button type="button" className="task-body" aria-label={`Change ${title}`} onClick={() => show(task)}><b>{title || 'No title'}</b>{text && <span>{text}</span>}{who && <small><Avatar name={who} size={24} />{who}</small>}</button>
    </li>
  )
}, (a, b) => a.task === b.task && a.fresh === b.fresh)

const OTHER = '\n'
function TaskSheet({ on, people, save, onRemove }: { on: Task | Status; people: string[]; save: (old: Task | null, typed: Omit<Task, 'id'>) => void; onRemove: (task: Task) => unknown }) {
  const old = typeof on === 'string' ? null : on
  const [title, setTitle] = useState(old?.title ?? '')
  const [text, setText] = useState(old?.text ?? '')
  const [status, setStatus] = useState<Status>(old?.status ?? (on as Status))
  const [who, setWho] = useState(old?.who ?? '')
  const [name, setName] = useState('')
  const close = () => show(null)
  const names = who && who !== OTHER && !people.includes(who) ? [...people, who] : people
  return (
    <FormSheet title={old ? 'Change the task' : 'New task'} button={old ? 'Save' : 'Add it'} off={!title.trim()} onClose={close} run={() => { save(old, { title, text, status, who: who === OTHER ? name : who }) }}>
      <Field label="What is there to do?" hint="Water the plants" value={title} onChange={setTitle} focus={!old} />
      <LongField label="More about it" rows={text ? Math.min(6, text.split('\n').length + 1) : 2} value={text} onChange={setText} />
      <div className="task-choice"><p>Who</p><Chips label="Who" value={who} options={[{ value: '', name: 'Nobody' }, ...names.map((p) => ({ value: p, name: p })), { value: OTHER, name: 'Someone else' }]} onChange={(p) => { buzz(6); setWho(p) }} /></div>
      {who === OTHER && <Field label="Name" value={name} onChange={setName} focus />}
      <div className="task-choice"><p>Where</p><Chips label="Where" value={status} options={STATES.map((s) => ({ value: s.id, name: s.name }))} onChange={(s) => { buzz(6); setStatus(s) }} /></div>
      {old && <button type="button" className="text-button bad" onClick={() => { close(); void onRemove(old) }}>Delete the task</button>}
    </FormSheet>
  )
}

/** The first thing you see on a device without a task file. */
function Start({ path, create }: { path: string; create: () => Promise<string | null> }) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const make = async () => { setBusy(true); setProblem(await create()); setBusy(false) }
  return (
    <>
      <Bar title="Tasks" />
      <div className="nothing task-start">
        <div className="task-paper" aria-hidden="true">{STATES.map((s) => <p key={s.id}><Ring status={s.id} /><i /></p>)}</div>
        <h2>Start your task list</h2>
        <p>Pi Remote keeps your tasks in one Markdown file on the device. You can read it with any text editor.</p>
        <button className="text-button" onClick={() => open({ is: 'task-file' })}>{path}, change</button>
        {problem && <p className="problem" role="alert">{problem}</p>}
      </div>
      <footer className="thumb"><button className="strong wide" disabled={busy} onClick={() => void make()}>{busy && <i className="spinner" />}{busy ? 'One moment…' : 'Create the file'}</button></footer>
    </>
  )
}

/** Where the tasks are kept: a folder on the device and the name of the file. */
export function TaskFilePage() {
  const [key] = useBoard(false, FRESH)
  const board = useTasks((s) => s.all[key])
  if (!board) return <><Bar title="Task file" /><Spinner text="One moment…" /></>
  return <FileForm key={key} board={key} path={board.path} usual={board.usual} as={board.as} made={board.version !== null} />
}
function FileForm({ board, path, usual, as, made }: { board: string; path: string; usual: string; as: string | null; made: boolean }) {
  const f = usePlaceForm({ board, path, as, made, close: leavePage })
  const way = useRef<HTMLOListElement>(null)
  useLayoutEffect(() => { if (way.current) way.current.scrollLeft = way.current.scrollWidth }, [f.folder])
  const all = crumbs(f.folder)
  return (
    <>
      <Bar title="Task file" note={made ? 'All tasks are in one file' : 'New, or one that you have'}>
        {f.to !== usual && <button type="button" className="text-button" onClick={() => { f.setFolder(parentOf(usual)); f.setName(fileName(usual).replace(/\.md$/, '')) }}>Usual place</button>}
      </Bar>
      {made && <Chips label="Which file" value={f.fresh ? 'new' : 'mine'} options={[{ value: 'mine', name: 'The file I have' }, { value: 'new', name: 'A new empty one' }]} onChange={(v) => { buzz(6); f.choose(v === 'new') }} />}
      <nav className="crumbs" aria-label="Folder"><ol ref={way}>{all.map((c, i) => <li key={c.path}>{i > 1 && <i>/</i>}<button type="button" aria-current={i === all.length - 1 ? 'page' : undefined} onClick={() => f.setFolder(c.path)}>{c.name}</button></li>)}</ol></nav>
      <Scroll>
        {f.unread ? <p className="problem">{f.unread}</p> : !f.now ? <Spinner text="Reading…" /> : !f.shown.length ? <p className="footnote">No folders in here</p> : (
          <div className="card list">{f.shown.map((e) => {
            const folder = opensAs(e) === 'folder'
            return <Row key={e.name} lead={<span className="sheet-icon"><EntryIcon entry={e} /></span>} title={e.name} note={!folder && e.name === f.file ? 'Chosen' : undefined} end={folder ? <Next /> : e.name === f.file && <Icon name="check" size={20} />} onClick={() => (folder ? f.setFolder(joinPath(f.folder, e.name)) : f.setName(e.name.replace(/\.md$/i, '')))} />
          })}</div>
        )}
      </Scroll>
      <footer className="thumb task-file">
        <Field label="Name of the file" value={f.name} onChange={f.setName} end={<span className="peek">.md</span>} />
        <p className={f.why ? 'bad' : ''} role="status">{f.says}</p>
        <button className="strong wide" disabled={f.off} onClick={() => void f.save()}>{f.busy && <i className="spinner" />}{f.busy ? 'One moment…' : f.does}</button>
      </footer>
    </>
  )
}
