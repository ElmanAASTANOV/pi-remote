import { useEffect, useState } from 'react'
import { rich, say } from '../language'
import { THINK, useGuard, type Danger } from '../guard'
import { Icon } from './icons'

const ROUND = 2 * Math.PI * 44

export function GuardSheet() {
  const asked = useGuard((s) => s.asked)
  return asked && <Sheet key={asked.title} danger={asked} answer={asked.answer} />
}

function Sheet({ danger: { title, points, button, type }, answer }: { danger: Danger; answer: (yes: boolean) => void }) {
  const [left, setLeft] = useState(THINK)
  const [typed, setTyped] = useState('')
  useEffect(() => {
    const end = Date.now() + THINK * 1000
    const timer = setInterval(() => {
      const now = Math.max(0, Math.ceil((end - Date.now()) / 1000))
      setLeft(now)
      if (now === 0) clearInterval(timer)
    }, 200)
    return () => clearInterval(timer)
  }, [])
  const ready = left === 0 && (!type || typed.trim() === type)
  return (
    <div className="veil guard-veil">
      <form className="sheet small guard" role="alertdialog" aria-labelledby="guard-title" aria-describedby="guard-points"
        onSubmit={(e) => { e.preventDefault(); if (ready) answer(true) }} onKeyDown={(e) => e.key === 'Escape' && answer(false)}>
        <div className={left ? 'guard-ring' : 'guard-ring over'} aria-hidden="true">
          <svg viewBox="0 0 100 100">
            <circle cx="50" cy="50" r="44" />
            <circle className="run" cx="50" cy="50" r="44" style={{ strokeDasharray: ROUND, animationDuration: `${THINK}s`, ['--round' as string]: ROUND }} />
          </svg>
          <Icon name="shield" size={34} />
          <b key={left}>{left || <Icon name="check" size={13} />}</b>
        </div>
        <h2 id="guard-title">{title}</h2>
        <ul id="guard-points">{points.map((p, i) => <li key={p} style={{ animationDelay: `${120 + i * 90}ms` }}><Icon name="warning" size={15} /><span>{p}</span></li>)}</ul>
        {type && (
          <label className="guard-type">
            <span>{rich('guard.typeGo', { type })}</span>
            <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} />
          </label>
        )}
        <div className="buttons">
          <button type="submit" className="guard-go" disabled={!ready} aria-label={left ? say('guard.inSeconds', { button, left }) : button}>{left ? say('guard.in', { button, left }) : button}</button>
          <button type="button" className="primary" autoFocus onClick={() => answer(false)}>{say('guard.cancel')}</button>
        </div>
      </form>
    </div>
  )
}
