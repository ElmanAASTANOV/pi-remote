import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { calm, glide, lift } from '../lift'
import { usePeople } from '../people'
import { STATES, adding, changing, moving, newId, removing, tidy, type Change, type Status, type Task } from '../probe/tickets'
import { changeWindow, openApp, showMenu, tell, useApp, type Win } from '../store'
import { changeTasks, keepTasksIn, loadTasks, saveAgain, useBoard } from '../tasks'
import { Avatar } from './Avatar'
import { Icon } from './icons'
import { TaskPlace } from './TaskPlace'

/** An empty ring, a half full one, and a tick. */
export const Sign = ({ status }: { status: Status }) => (
  <svg className={`tk-sign ${status}`} viewBox="0 0 20 20" aria-hidden="true">
    <circle cx="10" cy="10" r="7.6" />
    {status === 'doing' && <path className="half" d="M10 5.200a4.800 4.800 0 0 1 0 9.600z" />}
    {status === 'done' && <path className="tick" d="m6.500 10.300 2.500 2.500 4.600-5.200" pathLength={1} />}
  </svg>
)

/** The sheet shows a task to change, or a new one for a column. */
type Open = { task: Task } | { status: Status } | null
interface Lifted { task: Task; width: number; height: number; status: Status; /** The task it would go in front of. */ before: number | null }

export function Tasks({ win, active }: { win: Win; active: boolean }) {
  const [key, board] = useBoard(active)
  const as = useApp((s) => s.as)
  const user = useApp((s) => s.info!.user)
  const home = useApp((s) => s.home)
  const known = usePeople((s) => s.people?.all)
  const [open, setOpen] = useState<Open>(null)
  const [placing, setPlacing] = useState(false)
  const [only, setOnly] = useState<string | null>(null)
  const [lifted, setLifted] = useState<Lifted | null>(null)
  /** The one that was just done, so only its tick is drawn. */
  const [fresh, setFresh] = useState(0)
  const box = useRef<HTMLDivElement>(null)
  const ghost = useRef<HTMLDivElement>(null)
  // The board is that of whoever the desktop belongs to, so the title says the same.
  useEffect(() => { if (win.as !== as) changeWindow(win.id, { as }) }, [as, win.as, win.id])

  const tasks = board?.tasks ?? []
  const me = as ?? user
  const people = [...new Set([me, ...tasks.map((t) => t.who).filter(Boolean), ...(known?.filter((p) => p.canSignIn && p.name !== 'root').map((p) => p.name) ?? [])])]
  const busy = people.filter((p) => tasks.some((t) => t.who === p))
  const who = only !== null && busy.includes(only) ? only : null
  const shown = who === null ? tasks : tasks.filter((t) => t.who === who)
  const done = tasks.filter((t) => t.status === 'done').length

  const slide = (change: () => void) => glide(box.current, 'task', change)
  const change = (c: Change) => changeTasks(key, c)
  const move = (task: Task, status: Status, before: number | null) => {
    if (status === 'done' && task.status !== 'done') setFresh(task.id)
    change(moving(task.id, status, before))
  }
  const toTop = (task: Task, status: Status) => slide(() => move(task, status, tasks.find((t) => t.status === status)?.id ?? null))
  const remove = (task: Task) => {
    const at = Math.max(0, tasks.findIndex((t) => t.id === task.id))
    slide(() => change(removing(task.id)))
    tell({ text: `Deleted “${task.title}”.`, action: { label: 'Undo', run: () => slide(() => change(adding(task, at))) } })
  }

  function carry(e: PointerEvent<HTMLElement>, task: Task) {
    if ((e.target as Element).closest('.tk-tick')) return
    const card = e.currentTarget.getBoundingClientRect()
    const from = { x: e.clientX, y: e.clientY }
    let now: Lifted | null = null

    lift(e, (m) => {
      const lanes = [...box.current!.querySelectorAll<HTMLElement>('[data-lane]')]
      const near = (r: DOMRect) => Math.max(r.left - m.clientX, m.clientX - r.right, 0)
      const lane = lanes.reduce((a, b) => (near(b.getBoundingClientRect()) < near(a.getBoundingClientRect()) ? b : a))
      const list = lane.querySelector('ul')!
      const edge = list.getBoundingClientRect()
      if (m.clientY < edge.top + 26) list.scrollTop -= 9
      if (m.clientY > edge.bottom - 26) list.scrollTop += 9
      // Its middle counts, not the pointer. offsetHeight does not see cards that still slide.
      const middle = card.y + m.clientY - from.y + card.height / 2 - edge.top + list.scrollTop
      let y = 0
      let before: number | null = null
      for (const el of list.querySelectorAll<HTMLElement>('[data-task]')) {
        if (Number(el.dataset.task) === task.id) continue
        if (middle < y + el.offsetHeight / 2 + 4) { before = Number(el.dataset.task); break }
        y += el.offsetHeight + 8
      }
      const status = lane.dataset.lane as Status
      if (!now || now.status !== status || now.before !== before) {
        now = { task, width: card.width, height: card.height, status, before }
        slide(() => setLifted(now))
      }
      if (ghost.current) ghost.current.style.transform = `translate(${card.x + m.clientX - from.x}px, ${card.y + m.clientY - from.y}px)`
    }, (dropped) => {
      const land = () => slide(() => {
        if (dropped && now) move(task, now.status, now.before)
        setLifted(null)
      })
      const gap = box.current?.querySelector('.tk-gap')?.getBoundingClientRect()
      if (!dropped || !gap || !ghost.current || calm()) return land()
      ghost.current.classList.add('lands')
      void ghost.current.animate([{ transform: ghost.current.style.transform }, { transform: `translate(${gap.x}px, ${gap.y}px)` }], { duration: 170, easing: 'cubic-bezier(.2, .9, .3, 1)', fill: 'forwards' }).finished.then(land, land)
    })
  }

  if (!board?.doc) {
    const path = board?.path ?? ''
    return (
      <div className="tk-app tk-wait">
        {board?.gone ? <><Icon name="file" size={34} /><b>Your tasks are not in {path}</b><p>Maybe its disk is not plugged in, or somebody moved the file.</p></>
          : board?.trouble ? <><Icon name="warning" size={34} /><b>Your tasks can’t be read</b><p>{board.trouble}</p></>
            : <p><span className="spinner" /> Reading your tasks…</p>}
        {(board?.gone || board?.trouble) && <div className="buttons"><button onClick={() => setPlacing(true)}>{board.gone ? 'New file, or another one' : 'Choose another file'}</button><button className="primary" onClick={() => loadTasks(key)}>Try again</button></div>}
        {placing && board && <TaskPlace board={key} path={board.path} usual={board.usual} as={as} made={false} close={() => setPlacing(false)} />}
      </div>
    )
  }
  const tilde = (path: string) => (home && path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path)
  const place = placing && <TaskPlace board={key} path={board.path} usual={board.usual} as={as} made={board.version !== null} close={() => setPlacing(false)} />
  if (board.version === null && !tasks.length && !board.waiting.length) return <Start path={tilde(board.path)} create={() => keepTasksIn(key, board.path, 'new')} choose={() => setPlacing(true)}>{place}</Start>

  function save(old: Task | null, typed: Omit<Task, 'id'>) {
    const task = tidy(typed)
    slide(() => {
      if (!old) return change(adding({ ...task, id: newId() }))
      // Only what you changed, so it does not undo what somebody else did.
      const { title, text, who } = task
      const changed = { ...(title !== old.title && { title }), ...(text !== old.text && { text }), ...(who !== old.who && { who }) }
      if (Object.keys(changed).length) change(changing(old, changed))
      if (task.status !== old.status) move(old, task.status, tasks.find((t) => t.status === task.status)?.id ?? null)
    })
  }

  const menuOf = (task: Task) => [
    { label: 'Open', run: () => setOpen({ task }) }, null,
    ...STATES.map((s) => ({ label: s.name, on: s.id === task.status, run: () => { if (s.id !== task.status) toTop(task, s.id) } })), null,
    { label: 'Delete', run: () => remove(task) },
  ]

  return (
    <div className="tk-app">
      <header className="tk-bar">
        <span className="tk-count" role="status">{tasks.length > 0 && <i style={{ '--part': done / tasks.length } as React.CSSProperties}><b /></i>}{tasks.length ? `${done} of ${tasks.length} done` : 'No tasks yet'}</span>
        <span className="tk-people">
          {busy.length > 1 && busy.map((p) => (
            <button key={p} aria-pressed={p === who} aria-label={`Only tasks of ${p}`} title={p === who ? 'Show all tasks' : `Only tasks of ${p}`} className={who !== null && p !== who ? 'off' : ''} onClick={() => setOnly(p === who ? null : p)}><Avatar name={p} size={26} />{p === who && <span>{p}</span>}</button>
          ))}
        </span>
        <button className="tk-new" onClick={() => setOpen({ status: 'todo' })}><Icon name="plus" size={15} /> New task</button>
      </header>

      <div className="tk-board" ref={box}>
        {STATES.map(({ id, name }) => {
          const all = shown.filter((t) => t.status === id)
          const cards = lifted ? all.filter((t) => t.id !== lifted.task.id) : all
          const gap = lifted?.status === id ? <li key="gap" className="tk-gap" style={{ height: lifted.height }} /> : null
          const rows = cards.map((t) => <Card key={t.id} task={t} fresh={fresh === t.id} carry={carry} open={() => setOpen({ task: t })} tick={() => toTop(t, t.status === 'done' ? 'todo' : 'done')} menu={(e) => showMenu(e, menuOf(t))} />)
          const at = cards.findIndex((t) => t.id === lifted?.before)
          if (gap) rows.splice(at < 0 ? rows.length : at, 0, gap)
          return (
            <section key={id} data-lane={id} className={`tk-lane ${id}${gap ? ' over' : ''}`} aria-label={name}>
              <h3><Sign status={id} />{name}<small>{cards.length + (gap ? 1 : 0)}</small><button aria-label={`New task in ${name}`} title={`New task in ${name}`} onClick={() => setOpen({ status: id })}><Icon name="plus" size={16} /></button></h3>
              <ul>
                {rows}
                {!rows.length && <li className="tk-none">{id === 'todo' ? (tasks.length ? 'Nothing left to do' : <button onClick={() => setOpen({ status: 'todo' })}>Write down your first task</button>) : id === 'doing' ? 'Drag a task here when you start it' : 'Drag a task here when it is done'}</li>}
              </ul>
            </section>
          )
        })}
      </div>

      <footer className="tk-foot">
        <button title="Make a new task file, or choose another place" onClick={() => setPlacing(true)} onContextMenu={(e) => showMenu(e, [{ label: 'New file, or another place…', run: () => setPlacing(true) }, { label: 'Open the file', disabled: board.version === null, run: () => openApp('editor', false, board.path) }])}><Icon name="file" size={14} />{tilde(board.path)}</button>
        {board.locked ? <span>{board.locked}</span>
          : board.trouble ? <span className="bad" role="alert"><Icon name="warning" size={14} />{board.waiting.length ? 'Not saved. ' : ''}{board.trouble} <button onClick={() => (board.waiting.length ? saveAgain(key) : loadTasks(key))}>Try again</button></span>
            : <span role="status">{board.waiting.length ? 'Saving…' : 'Saved'}</span>}
      </footer>

      {open && <Sheet open={open} people={people} save={save} remove={remove} close={() => setOpen(null)} />}
      {place}
      {lifted && createPortal(<div className={`tk-ghost ${lifted.status}`} ref={ghost} style={{ width: lifted.width }}><span className="tk-tick"><Sign status={lifted.status} /></span><Face task={lifted.task} /></div>, document.body)}
    </div>
  )
}

/** The first thing you see on a device without a task file. */
function Start({ path, create, choose, children }: { path: string; create: () => Promise<string | null>; choose: () => void; children: ReactNode }) {
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  async function make() {
    setBusy(true)
    setProblem(await create())
    setBusy(false)
  }
  return (
    <div className="tk-app tk-start">
      <div className="tk-paper" aria-hidden="true">{STATES.map((s) => <span key={s.id} className={s.id}><Sign status={s.id} /><i /></span>)}</div>
      <h2>Start your task list</h2>
      <p>Pi Remote keeps your tasks in one Markdown file on the device.<br />You can read it with any text editor.</p>
      <button className="tk-at" title="Choose another place, or a file that you have" onClick={choose}><Icon name="file" size={15} />{path}<b>Change</b></button>
      <button className="tk-new" disabled={busy} autoFocus onClick={() => void make()}>{busy ? 'One moment…' : 'Create file'}</button>
      {problem && <p className="bad" role="alert">{problem}</p>}
      {children}
    </div>
  )
}

/** What a card shows, also while it is carried. */
const Face = ({ task }: { task: Task }) => (
  <>
    <b>{task.title || 'No title'}</b>
    {task.text && <p>{task.text}</p>}
    {task.who && <span className="tk-who"><Avatar name={task.who} size={20} />{task.who}</span>}
  </>
)

function Card({ task, fresh, carry, open, tick, menu }: { task: Task; fresh: boolean; carry: (e: PointerEvent<HTMLElement>, task: Task) => void; open: () => void; tick: () => void; menu: (e: React.MouseEvent) => void }) {
  const done = task.status === 'done'
  return (
    <li data-task={task.id} className={`tk-card ${task.status}${fresh ? ' fresh' : ''}`} onPointerDown={(e) => carry(e, task)} onContextMenu={menu}>
      <button className="tk-open" aria-label={`Open ${task.title}`} onClick={open} />
      <button className="tk-tick" aria-label={done ? `${task.title} is not done` : `${task.title} is done`} title={done ? 'Not done after all' : 'Done'} onClick={tick}><Sign status={task.status} /></button>
      <Face task={task} />
    </li>
  )
}

/** One sheet for a new task and for a change. */
function Sheet({ open, people, save: keep, remove, close }: { open: NonNullable<Open>; people: string[]; save: (old: Task | null, typed: Omit<Task, 'id'>) => void; remove: (task: Task) => void; close: () => void }) {
  const old = 'task' in open ? open.task : null
  const [title, setTitle] = useState(old?.title ?? '')
  const [text, setText] = useState(old?.text ?? '')
  const [status, setStatus] = useState<Status>(old?.status ?? ('status' in open ? open.status : 'todo'))
  const [who, setWho] = useState(old?.who ?? '')
  const [other, setOther] = useState<string | null>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const el = area.current!
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [text])

  function save() {
    if (!title.trim()) return
    close()
    keep(old, { title, text, status, who: other ?? who })
  }

  const names = who && !people.includes(who) ? [...people, who] : people
  const at = STATES.findIndex((s) => s.id === status)
  return (
    <div className="tk-veil" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <form tabIndex={-1} className="tk-sheet" role="dialog" aria-modal="true" aria-label={old ? old.title : 'New task'} onSubmit={(e) => { e.preventDefault(); save() }}
        onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close() } if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save() } }}>
        <input className="tk-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What needs to be done?" aria-label="Title" autoFocus autoComplete="off" />
        <textarea ref={area} value={text} onChange={(e) => setText(e.target.value)} placeholder="Description" aria-label="Description" rows={3} />

        <div className="tk-states" role="radiogroup" aria-label="Status" data-at={status} style={{ '--at': at } as React.CSSProperties}>
          <i />
          {STATES.map((s) => <button key={s.id} type="button" role="radio" aria-checked={s.id === status} onClick={() => setStatus(s.id)}><Sign status={s.id} />{s.name}</button>)}
        </div>

        <div className="tk-give" role="radiogroup" aria-label="Assignee">
          <button type="button" role="radio" aria-checked={!who && other === null} onClick={() => { setWho(''); setOther(null) }}><i className="tk-nobody" />Nobody</button>
          {names.map((p) => <button key={p} type="button" role="radio" aria-checked={p === who && other === null} onClick={() => { setWho(p); setOther(null) }}><Avatar name={p} size={22} />{p}</button>)}
          {other === null
            ? <button type="button" onClick={() => setOther('')}><i className="tk-nobody"><Icon name="plus" size={13} /></i>Someone else</button>
            : <label><Avatar name={other || '?'} size={22} /><input value={other} onChange={(e) => setOther(e.target.value)} placeholder="Name" aria-label="Name of the assignee" autoFocus maxLength={40} autoComplete="off" data-1p-ignore data-lpignore="true" /></label>}
        </div>

        <footer>
          {old && <button type="button" className="tk-drop" onClick={() => { close(); remove(old) }}><Icon name="trash" size={15} /> Delete</button>}
          <button type="button" onClick={close}>Cancel</button>
          <button className="tk-new" disabled={!title.trim()}>{old ? 'Save' : 'Add task'}</button>
        </footer>
      </form>
    </div>
  )
}
