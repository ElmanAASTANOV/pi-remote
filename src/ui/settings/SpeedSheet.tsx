import { useState, type ReactNode } from 'react'
import { whole } from '../../format'
import { rich, say, sentences } from '../../language'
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
      <section className="speed-row" aria-label={say('speed.processorSpeed')}>
        <Tile icon="gauge" tint="amber" size={40} />
        <div>
          <small>{say('speed.processorSpeed')}</small>
          <b>{say('speed.mhz', { now: s.now })}</b>
          <small>{trial ? say('speed.trialUntilNextRestart') : s.percent > 0 ? say('speed.fasterThanNormal', { percent: s.percent }) : s.obstacle ?? say('speed.normalModel')}</small>
        </div>
        {trial ? <button className="pill" onClick={() => void test()}>{say('speed.testKeep')}</button>
          : (!s.obstacle || s.percent > 0) && <button className="pill" onClick={() => useSpeed.setState({ open: true })}>{s.percent > 0 ? say('speed.change') : say('speed.speedUp')}</button>}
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
      <div className="buttons"><button className="primary" autoFocus onClick={close}>{say('speed.done')}</button></div>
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
      <div className="speed-now">{rich('speed.mhz2', { faster: faster(s, percent) })}<small>{percent ? say('speed.fasterThanNormal', { percent }) : say('speed.normalSpeed')}</small></div>
      <h2 id="speed-title" hidden>{say('speed.processorSpeed')}</h2>
      <label className="speed-slide">
        <span>{say('speed.normal')}</span>
        <input type="range" min={0} max={s.mostPercent} step={1} value={percent} aria-label={say('speed.speed')} aria-valuetext={`${faster(s, percent)} MHz`} style={{ '--part': `${(percent / s.mostPercent) * 100}%` } as object} onChange={(e) => setPercent(Number(e.target.value))} />
        <span>+{whole(s.mostPercent)}</span>
      </label>
      <ul className="speed-care">
        <Care icon="heat" title={say('speed.getsWarmer')}>{sentences(s.heat !== null && say('speed.nowHeat', { heat: Math.round(s.heat) }), say('speed.giveHeatsink'))}</Care>
        <Care icon="power" title={say('speed.needsGoodPowerSupply')}>{say('speed.ifPowerWeakPrograms')}</Care>
        <Care icon="lock" title={say('speed.onlyRootMayDo')}>{user === 'root' ? say('speed.areSignedAsRoot') : say('speed.deviceAsksPasswordUnless')}</Care>
        <Care icon="refresh" title={say('speed.firstTrial')}>{say('speed.deviceRestartsOnceWith', { TEST_SECONDS })}</Care>
      </ul>
      {s.obstacle && percent > 0 && !same && <p className="problem">{s.obstacle}</p>}
      <p className="hint">{say('speed.moreThanNotOffer', { mostPercent: s.mostPercent })}</p>
      <div className="buttons">
        <button onClick={close}>{say('speed.cancel')}</button>
        {percent === 0
          ? <button className="primary" disabled={same} onClick={() => void backToNormal()}>{say('speed.restartNormalSpeed')}</button>
          : <button className="primary" disabled={same || s.obstacle !== null} onClick={() => void trySpeed(percent)}>{say('speed.restartTry')}</button>}
      </div>
    </div>
  )
}

const Care = ({ icon, title, children }: { icon: IconName; title: string; children: ReactNode }) => <li><Icon name={icon} size={19} /><span><b>{title}</b><small>{children}</small></span></li>

function Testing({ since, speed }: { since: number; speed: Speed }) {
  const seconds = Math.min(TEST_SECONDS, Math.max(0, (useNow(250) - since) / 1000))
  return (
    <div className="sheet small speed-sheet" role="dialog" aria-label={say('speed.testingSpeed')}>
      <Dial part={seconds / TEST_SECONDS} busy />
      <div className="speed-now">{rich('speed.mhz3', { now: speed.now })}</div>
      <h2>{say('speed.testingNewSpeed')}</h2>
      <p role="status">{say('speed.allCoresWorkAs')}</p>
      <State good>{seconds < TEST_SECONDS ? say('speed.secondsLeft', { TEST_SECONDS: Math.ceil(TEST_SECONDS - seconds) }) : say('speed.almostDone')}</State>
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
