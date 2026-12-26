import { useState, type ReactNode } from 'react'
import type { Speed } from '../../backend'
import { backToNormal, faster, onTrial, TEST_SECONDS, test, trySpeed, useSpeed } from '../../speed'
import { useApp } from '../../store'
import { useNow } from '../Desktop'
import { Icon, type IconName } from '../icons'
import { OverAll, State, Tile } from './parts'

const close = () => useSpeed.setState({ open: false, result: null })

/** A line on the About page. Only Raspberry Pis whose normal speed the app knows have it. */
export function SpeedRow() {
  const { speed: s, open } = useSpeed()
  if (!s) return null
  const trial = onTrial(s)
  return (
    <>
      <section className="speed-row" aria-label="Processor speed">
        <Tile icon="gauge" tint="amber" size={40} />
        <div>
          <small>Processor speed</small>
          <b>{s.now} MHz</b>
          <small>{trial ? 'on trial, until the next restart' : s.percent > 0 ? `${s.percent}% faster than normal` : s.obstacle ?? 'normal for this model'}</small>
        </div>
        {trial ? <button className="pill" onClick={() => void test()}>Test and keep…</button>
          : (!s.obstacle || s.percent > 0) && <button className="pill" onClick={() => useSpeed.setState({ open: true })}>{s.percent > 0 ? 'Change…' : 'Speed up…'}</button>}
      </section>
      {open && <OverAll><Sheet speed={s} /></OverAll>}
    </>
  )
}

function Sheet({ speed: s }: { speed: Speed }) {
  const { testing, result } = useSpeed()
  if (testing) return <Testing since={testing} speed={s} />
  if (result) return (
    <div className="sheet small speed-sheet" role="dialog" aria-label={result.title} onKeyDown={(e) => e.key === 'Escape' && close()}>
      <span className={result.good ? 'speed-end good' : 'speed-end'}><Icon name={result.good ? 'check' : 'warning'} size={30} /></span>
      <h2>{result.title}</h2>
      <p role="status">{result.text}</p>
      <div className="buttons"><button className="primary" autoFocus onClick={close}>Done</button></div>
    </div>
  )
  return <Choose speed={s} />
}

function Choose({ speed: s }: { speed: Speed }) {
  const [percent, setPercent] = useState(s.percent || s.mostPercent)
  const same = percent === s.percent
  const user = useApp((a) => a.info?.user)
  return (
    <div className="sheet speed-sheet" role="dialog" aria-labelledby="speed-title" onKeyDown={(e) => e.key === 'Escape' && close()}>
      <Dial part={percent / s.mostPercent} />
      <div className="speed-now"><b>{faster(s, percent)}</b> MHz<small>{percent ? `${percent}% faster than normal` : 'normal speed'}</small></div>
      <h2 id="speed-title" hidden>Processor speed</h2>
      <label className="speed-slide">
        <span>Normal</span>
        <input type="range" min={0} max={s.mostPercent} step={1} value={percent} aria-label="Speed" aria-valuetext={`${faster(s, percent)} MHz`} style={{ '--part': `${(percent / s.mostPercent) * 100}%` } as object} onChange={(e) => setPercent(Number(e.target.value))} />
        <span>+{s.mostPercent}%</span>
      </label>
      <ul className="speed-care">
        <Care icon="heat" title="It gets warmer">{s.heat !== null && `Now ${Math.round(s.heat)} °C. `}In a closed case, give it a heatsink. At 80 °C the chip slows itself down.</Care>
        <Care icon="power" title="It needs a good power supply">If the power is weak, programs can crash and files can break.</Care>
        <Care icon="lock" title="Only root may do it">{user === 'root' ? 'You are signed in as root.' : 'The device asks for your password, unless it lets you act as root without one.'}</Care>
        <Care icon="refresh" title="First on trial">The device restarts once with the new speed, and the app tests it for {TEST_SECONDS} seconds. It keeps the speed only if all goes well. If the device hangs, unplug it and plug it in again. It then starts at its old speed.</Care>
      </ul>
      {s.obstacle && percent > 0 && !same && <p className="problem">{s.obstacle}</p>}
      <p className="hint">More than {s.mostPercent}% is not on offer, and the app never changes the voltage.</p>
      <div className="buttons">
        <button onClick={close}>Cancel</button>
        {percent === 0
          ? <button className="primary" disabled={same} onClick={() => void backToNormal()}>Restart at normal speed</button>
          : <button className="primary" disabled={same || s.obstacle !== null} onClick={() => void trySpeed(percent)}>Restart and try it</button>}
      </div>
    </div>
  )
}

const Care = ({ icon, title, children }: { icon: IconName; title: string; children: ReactNode }) => <li><Icon name={icon} size={19} /><span><b>{title}</b><small>{children}</small></span></li>

function Testing({ since, speed }: { since: number; speed: Speed }) {
  const seconds = Math.min(TEST_SECONDS, Math.max(0, (useNow(250) - since) / 1000))
  return (
    <div className="sheet small speed-sheet" role="dialog" aria-label="Testing the speed">
      <Dial part={seconds / TEST_SECONDS} busy />
      <div className="speed-now"><b>{speed.now}</b> MHz</div>
      <h2>Testing the new speed</h2>
      <p role="status">All cores work as hard as they can. The app checks their sums, the heat and the power.</p>
      <State good>{seconds < TEST_SECONDS ? `${Math.ceil(TEST_SECONDS - seconds)} seconds left` : 'Almost done'}</State>
    </div>
  )
}

/** A dial from a quarter past seven to a quarter to five. */
function Dial({ part, busy }: { part: number; busy?: boolean }) {
  const arc = 'M32 118A62 62 0 1 1 128 118'
  return (
    <svg className={busy ? 'speed-dial busy' : 'speed-dial'} viewBox="0 0 160 126" aria-hidden="true">
      <defs><linearGradient id="dial-colour" x1="0" x2="1"><stop offset="0" stopColor="#46b982" /><stop offset=".6" stopColor="#efb04a" /><stop offset="1" stopColor="#e8743b" /></linearGradient></defs>
      <path d={arc} className="track" pathLength={100} />
      <path d={arc} className="fill" pathLength={100} strokeDasharray={`${part * 100} 100`} opacity={part > 0 ? 1 : 0} />
      {[0, 1, 2, 3, 4, 5].map((i) => { const a = ((-219 + i * 51.6) * Math.PI) / 180; return <line key={i} x1={80 + Math.cos(a) * 48} y1={78 + Math.sin(a) * 48} x2={80 + Math.cos(a) * 43} y2={78 + Math.sin(a) * 43} /> })}
    </svg>
  )
}
