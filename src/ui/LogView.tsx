import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { say } from '../language'
import { toSshError } from '../backend'
import { detailsOf, logOf, useMonitor } from '../monitor'
import { logSources, readDetails, type Details, type Process } from '../probe/monitor'
import { Icon } from './icons'
import { useSeen } from './Monitor'

export const CODES = /\u001b\[[0-9;?]*[A-Za-z]/g // colours meant for a terminal
export const kindOf = (line: string) => (/\b(error|fatal|fail(ed|ure)?|panic|critical|exception)\b/i.test(line) ? 'bad' : /\bwarn(ing)?\b/i.test(line) ? 'warn' : undefined)

/** The latest lines a process wrote, read again every few seconds. */
export function LogView({ process: p }: { process: Process }) {
  const [details, setDetails] = useState<Details | null | undefined>(undefined)
  const [chosen, setChosen] = useState<string | null>(null)
  const [text, setText] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [words, setWords] = useState('')
  const [live, setLive] = useState(true)
  const every = useMonitor((s) => s.every)
  const seen = useSeen('monitor')
  const box = useRef<HTMLDivElement>(null)
  const atEnd = useRef(true)

  useEffect(() => {
    let current = true
    // Its open files tell where it writes to. If it just ended, the journal may still know it.
    detailsOf(p).then((t) => current && setDetails(readDetails(t)), () => current && setDetails(null))
    return () => void (current = false)
  }, [p])
  const sources = useMemo(() => (details === undefined ? [] : logSources(p, details)), [p, details])
  const source = sources.find((s) => s.name === chosen) ?? sources[0]
  const name = source?.name
  const kind = source?.kind

  useEffect(() => {
    if (!kind || !name || !seen) return
    let current = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const read = () =>
      logOf(kind, name)
        .then((t) => { if (current) { setText(t.replace(CODES, '').trimEnd()); setProblem(null) } }, (e) => { if (current) { setProblem(toSshError(e).message); setText((old) => old ?? '') } })
        .finally(() => { if (current && live) timer = setTimeout(read, every * 1000) })
    void read()
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [kind, name, live, every, seen])
  useEffect(() => {
    setText(null)
    atEnd.current = true
  }, [kind, name])
  // Follow new lines, unless you scrolled up to read.
  useLayoutEffect(() => {
    if (atEnd.current && box.current) box.current.scrollTop = box.current.scrollHeight
  }, [text, words])

  const lines = useMemo(() => {
    const all = text ? text.split('\n') : []
    const find = words.trim().toLowerCase()
    return find ? all.filter((l) => l.toLowerCase().includes(find)) : all
  }, [text, words])

  return (
    <div className="log">
      <div className="process-bar">
        <button className="back" onClick={() => useMonitor.setState({ log: null })}><Icon name="back" size={14} /> {say('logView.back')}</button>
        <h3>{p.name}</h3>
        <select aria-label={say('logView.whereLogComesFrom')} value={name ?? ''} onChange={(e) => setChosen(e.target.value)}>
          {sources.map((s) => <option key={`${s.kind}${s.name}`} value={s.name}>{s.label}</option>)}
        </select>
        <label className="search"><Icon name="search" size={15} /><input type="search" placeholder={say('logView.searchLog')} value={words} onChange={(e) => setWords(e.target.value)} /></label>
        <button className="round" title={live ? say('logView.stopReadingNewLines') : say('logView.readNewLines')} aria-label={live ? say('logView.stopReadingNewLines') : say('logView.readNewLines')} onClick={() => setLive(!live)}><Icon name={live ? 'pause' : 'play'} size={15} /></button>
      </div>
      {problem && <p className="problem strip" role="alert">{problem}</p>}
      <div className="log-lines" ref={box} tabIndex={0} aria-label={say('logView.log')} onScroll={(e) => { const b = e.currentTarget; atEnd.current = b.scrollHeight - b.scrollTop - b.clientHeight < 24 }}>
        {lines.map((l, i) => <div key={i} className={kindOf(l)}>{l}</div>)}
        {text === null ? <div className="reading"><span className="spinner" /> {say('logView.readingLog')}</div> : lines.length === 0 && !problem && <p className="empty">{words ? say('logView.noLineMatches') : say('logView.nothingHereChooseAnother')}</p>}
      </div>
      <footer className="status"><span>{say(!words && lines.length >= 400 ? 'logView.latestLines' : 'logView.lines', { n: lines.length })}</span><span>{live ? say('logView.readsEvery', { n: every }) : say('logView.paused')}</span></footer>
    </div>
  )
}
