import { useEffect, useRef } from 'react'
import { say, sentences } from '../language'
import { useFlue } from '../flue'
import { BALANCES, balanceOf, waysTo, type Balance } from '../probe/flue'
import { copyPorts, MOST_COPIES, phaseText, shortSpan, type Draft, type Service } from '../probe/services'
import { change, showPart, useServices } from '../services'
import { runsOnce, useThere } from '../apps'
import { bytes } from '../format'
import { useApp } from '../store'
import type { Tone } from './Chart'
import { lined, Wires } from './FlueWires'
import { Icon } from './icons'

/** Flue in the middle, with a line to each copy. */
export function Fan({ copies, balance }: { copies: { /** Null for one that gets its port with the change. */ port: number | null; up: boolean }[]; balance: Balance | null }) {
  return (
    <div className="fl-copies" aria-hidden="true">
      <span><Icon name="people" size={20} /><small>{say('serviceCopies.visitors')}</small></span>
      <Wires from={lined(['on'])} to={lined(copies.map((c) => (c.up ? 'on' : 'dead')))} balance={balance ?? 'turns'} asleep={!balance} />
      <ul style={{ height: `calc(${lined(copies.map(() => 'on')).height} * var(--px))` }}>{copies.map((c, i) => <li key={c.port ?? -i} className={c.up ? 'up' : 'down'}><i />{c.port ? say('serviceCopies.port', { port: c.port }) : say('serviceCopies.newCopy')}</li>)}</ul>
    </div>
  )
}

/** How often an app runs, and how its visitors are shared. The picture above it shows both. */
export function Copies({ draft: d, set }: { draft: Draft; set: (part: Partial<Draft>) => void }) {
  const cores = useApp((s) => s.info!.cores) ?? 1
  const own = d.ports.split(/[\s,]+/).filter(Boolean).map(Number)
  const single = own.length === 1 && own[0]! > 0
  const many = d.times > 1
  const once = useThere((s) => runsOnce(d.dir, s.apps))
  const part = useServices((s) => s.place.at === 'service' && s.place.show)
  const row = useRef<HTMLDivElement>(null)
  useEffect(() => showPart(row.current), [part])
  const go = (times: number) => set({ times: Math.min(MOST_COPIES, Math.max(1, times)) })
  return (
    <>
      <div className="sm-row" ref={row}><span>{say('serviceCopies.copies')}<small>{once ? say('serviceCopies.appRunsOnce') : !single ? say('serviceCopies.appWithOnePort') : many ? say('serviceCopies.ifOneFailsOr') : say('serviceCopies.withTwoOrMore')}</small></span>
        <div className="fl-step"><button type="button" aria-label={say('serviceCopies.oneLess')} disabled={d.times <= 1} onClick={() => go(d.times - 1)}>−</button><output key={d.times}>{d.times}</output><button type="button" aria-label={say('serviceCopies.oneMore')} disabled={once || !single || d.times >= MOST_COPIES} onClick={() => go(d.times + 1)}>+</button></div></div>
      {many && (
        <>
          <div className="fl-balance" role="radiogroup" aria-label={say('serviceCopies.howVisitorsAreShared')}>
            {(Object.keys(BALANCES) as Balance[]).map((b) => <button key={b} type="button" role="radio" aria-checked={d.balance === b} onClick={() => set({ balance: b })}><b>{BALANCES[b].name}</b><small>{BALANCES[b].about}</small></button>)}
          </div>
          <p className="hint">{sentences(say('serviceCopies.eachPort'), cores === 1 ? say('serviceCopies.oneCore') : say('serviceCopies.manyCores', { cores }))}</p>
        </>
      )}
    </>
  )
}

const SHARED = { turns: 'serviceCopies.visitorsTurns', fewest: 'serviceCopies.visitorsFewest', visitor: 'serviceCopies.visitorsSame' } as const satisfies Record<Balance, string>

/** The colour of a copy, in the tiles and in the charts. It stays the same, whichever others are chosen. */
/** So many colours there are. */
export const TONES = 8
export const toneOf = (at: number) => ((at % TONES) + 1) as Tone

/** The copies of an app that runs. Those that are chosen get a line of their own in the charts. */
export function CopiesNow({ service: s, chosen, choose }: { service: Service; chosen: number[]; choose: (ports: number[]) => void }) {
  const f = useFlue((x) => x.settings)
  const busy = useServices((x) => x.busy.has(s.name))
  if (!s.copies || s.copies.length < 2) return null
  const up = s.copies.filter((c) => c.phase === 'running').length
  const balance = f && waysTo(f, copyPorts(s)).length > 0 ? balanceOf(f, copyPorts(s)) : null
  return (
    <section className="fl-now">
      <header><h3>{up === s.copies.length ? say('serviceCopies.copiesRun', { up }) : say('serviceCopies.copiesRun2', { up, n: s.copies.length })}</h3><small>{balance ? say(SHARED[balance]) : say('serviceCopies.noAddressSharesVisitors')}</small>
        <button className="pill" disabled={busy || !up} title={say('serviceCopies.oneAfterOtherSo')} onClick={() => void change(s, 'restart')}><Icon name="refresh" size={14} /> {say('serviceCopies.restartOneByOne')}</button></header>
      <Fan copies={s.copies.map((c) => ({ port: c.port, up: c.phase === 'running' }))} balance={balance} />
      <ul role="group" aria-label={say('serviceCopies.whatChartsShow')}>
        <li>
          <button className="all" aria-pressed={chosen.length === 0} onClick={() => choose([])}>
            <i className="mark" /><b>{say('serviceCopies.allTogether')}</b><small>{say('serviceCopies.in', { memory: bytes(s.memory, 1024), n: up })}</small>
          </button>
        </li>
        {s.copies.map((c, i) => {
          const on = chosen.includes(c.port)
          return (
            <li key={c.port}>
              <button className={`tone${toneOf(i)}`} aria-pressed={on} title={on ? say('serviceCopies.takeOutCharts') : say('serviceCopies.showCharts')} onClick={() => choose(on ? chosen.filter((p) => p !== c.port) : [...chosen, c.port])}>
                <i className="mark">{on && <Icon name="check" size={11} />}</i><b>{say('serviceCopies.port', { port: c.port })}</b><span className={`sm-phase is-${c.phase}`} title={phaseText(c)}><i /></span>
                <small>{c.pid === null ? `${phaseText(c)}${c.message ? `. ${c.message}` : ''}` : c.uptime_s === null ? bytes(c.memory, 1024) : say('serviceCopies.memoryFor', { memory: bytes(c.memory, 1024), span: shortSpan(c.uptime_s) })}{c.restarts > 0 && `, ${say('services.restarts', { n: c.restarts })}`}</small>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
