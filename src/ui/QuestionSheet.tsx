import { useApp, type Question } from '../store'

export function QuestionSheet() {
  const question = useApp((s) => s.question)
  if (!question) return null
  const answer = (a: Question['answers'][number]) => {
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
          {question.answers.map((a, i) => (
            <button key={a.label} className={i === last ? 'primary' : ''} autoFocus={i === last} onClick={() => answer(a)}>{a.label}</button>
          ))}
        </div>
      </div>
    </div>
  )
}
