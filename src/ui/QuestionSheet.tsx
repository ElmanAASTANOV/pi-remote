import { useEffect, useRef, useState } from 'react'
import { useApp, type Question } from '../store'

type Answer = Question['answers'][number]

export function QuestionSheet() {
  const question = useApp((s) => s.question)
  // The keys go back to where they were before, or a shortcut would do nothing after an answer.
  const before = useRef<HTMLElement | null>(null)
  if (question && !before.current) before.current = document.activeElement as HTMLElement | null
  useEffect(() => {
    if (question) return
    if (document.activeElement === document.body) before.current?.focus({ preventScroll: true })
    before.current = null
  }, [question])
  if (!question) return null
  const answer = (a: Answer) => {
    useApp.setState({ question: null })
    a.run?.()
  }
  const last = question.answers.length - 1
  // Escape takes the answer that does nothing.
  const harmless = question.answers.find((a) => ['Cancel', 'Go back', 'Keep', 'Not now'].includes(a.label))
  return (
    <div className="veil">
      <div className="sheet small" role="alertdialog" aria-labelledby="question-title" onKeyDown={(e) => e.key === 'Escape' && harmless && answer(harmless)}>
        <h2 id="question-title">{question.title}</h2>
        <p>{question.text}</p>
        <div className="buttons">
          {question.answers.map((a, i) => a.wait
            ? <LateButton key={a.label} label={a.label} wait={a.wait} onClick={() => answer(a)} />
            : <button key={a.label} className={i === last ? 'primary' : ''} autoFocus={i === last} onClick={() => answer(a)}>{a.label}</button>)}
        </div>
      </div>
    </div>
  )
}

/** Counts down and fills up before it can be clicked, to leave time for a second thought. */
function LateButton({ label, wait, onClick }: { label: string; wait: number; onClick: () => void }) {
  const [left, setLeft] = useState(wait)
  useEffect(() => {
    const end = Date.now() + wait * 1000
    const timer = setInterval(() => {
      const now = Math.max(0, Math.ceil((end - Date.now()) / 1000))
      setLeft(now)
      if (now === 0) clearInterval(timer)
    }, 200)
    return () => clearInterval(timer)
  }, [wait])
  return (
    <button className={left ? 'late' : 'late ready'} disabled={left > 0} aria-label={left ? `${label}, in ${left} seconds` : label} onClick={onClick}>
      <i style={{ animationDuration: `${wait}s` }} /><span>{label}</span>{left > 0 && <b>{left}</b>}
    </button>
  )
}
