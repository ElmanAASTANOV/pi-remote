/** The sheet for what is hard to turn off: a ring that runs down around the sign, and a large button to leave all as it is. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { LANGUAGE, say } from '../../src/language'
import { THINK } from '../../src/guard'
import { Icon, type IconName } from '../../src/ui/icons'
import { buzz } from './buzz'
import { move, SPRING } from './move'
import { Sheet, useCountdown } from './parts'
import { isOwner } from './phone'
import type { Cost, Grave } from './sure'

const LONG = 1500
const Sign = ({ icon }: { icon: IconName }) => (
  <div className="grave-sign" aria-hidden="true">
    <svg viewBox="0 0 84 84"><circle cx="42" cy="42" r="38" /><circle className="run" cx="42" cy="42" r="38" pathLength="100" /></svg><Icon name={icon} size={36} />
  </div>
)

export function GraveSheet({ icon, title, costs, helps, keep, button, hold = false, ready = true, children, onAnswer }: Grave & { /** All that has to be typed is there. */ ready?: boolean; children?: ReactNode; onAnswer: (yes: boolean) => void }) {
  const left = useCountdown(THINK)
  const [pressed, setPressed] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const risk = useRef<HTMLButtonElement>(null)
  const yes = () => void isOwner(title).then((is) => is && onAnswer(true))
  useEffect(() => { if (!left) void move(risk.current, [{ transform: 'scale(.95)' }, { transform: 'none' }], 460, SPRING) }, [left])
  useEffect(() => () => clearTimeout(timer.current), [])
  const letGo = () => { clearTimeout(timer.current); setPressed(false) }
  const press = { onPointerDown: () => { setPressed(true); timer.current = setTimeout(() => { letGo(); buzz(24); yes() }, LONG) }, onPointerUp: letGo, onPointerCancel: letGo, onPointerLeave: letGo }
  return (
    <Sheet label={title} role="alertdialog" solid onClose={() => onAnswer(false)}>
      <form className="sheet-form grave" onSubmit={(e) => e.preventDefault()}>
        <Sign icon={icon} />
        <h2>{title}</h2>
        <ul className="card">{costs.map((c) => <Costs key={c.title} {...c} />)}</ul>
        {helps && <div className="grave-help"><span><Icon name="putBack" size={21} /></span><p><b>{helps.title}</b>{helps.note}</p></div>}
        {children}
        <button type="button" className="strong grave-keep" onClick={() => onAnswer(false)}>{keep}</button>
        {/* A reader for the blind taps without a finger on the glass, so that counts at once. */}
        <button ref={risk} type="button" className={pressed ? 'harm grave-risk pressed' : 'harm grave-risk'} disabled={left > 0 || !ready} {...(hold && press)} onClick={(e) => { if (!hold || e.detail === 0) yes() }} onContextMenu={(e) => e.preventDefault()}>
          <i /><span>{left ? say('grave.inS', { button, left }) : hold ? say('grave.holdTo', { action: LANGUAGE === 'en' ? button[0]!.toLowerCase() + button.slice(1) : button }) : button}</span>
        </button>
      </form>
    </Sheet>
  )
}
const Costs = ({ icon, title, note }: Cost) => <li><span className="cost-sign"><Icon name={icon} size={21} /></span><span><b>{title}</b>{note && <small>{note}</small>}</span></li>
