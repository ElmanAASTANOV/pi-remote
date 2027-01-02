/** How much the public apps of the device are used: one card and one view for both apps, with their own buttons. */
import { useState, type ComponentType } from 'react'
import { bytes, percent, whole } from '../format'
import { count, dates, list, say } from '../language'
import { amounts, began, statsOf, sum, type Amount, type Span, type Traffic } from '../probe/traffic'
import type { Speed } from '../probe/speed'
import type { PublicName } from '../probe/tunnel'
import { measure, useTunnel } from '../tunnel'
import { Icon } from './icons'

type Choice = ComponentType<{ label: string; value: Span; options: { value: Span; name: string }[]; onChange: (value: Span) => void }>
const DAY = dates({ day: 'numeric', month: 'short', timeZone: 'UTC' })
const HOUR = dates({ hour: '2-digit', minute: '2-digit' })
const SPANS: { value: Span; name: string }[] = [{ value: 'hours', name: say('traffic.hours') }, { value: 'days', name: say('traffic.days') }]

export function TrafficCard({ traffic: t, names, Choice, inside = false }: { traffic: Traffic; names: PublicName[]; Choice: Choice; /** It stands below the name of its only address. */ inside?: boolean }) {
  const [span, setSpan] = useState<Span>('hours')
  const [chosen, setChosen] = useState('')
  const [looked, setLooked] = useState<number | null>(null)
  const one = names.find((n) => n.name === chosen)
  const shown = one ? [one.name] : names.map((n) => n.name)
  // Where nobody can tell requests apart, their number would only mislead.
  const unknown = shown.filter((name) => [...t.days.values()].some((day) => day.get(name)?.asks === null))
  const known = shown.filter((name) => !unknown.includes(name))
  const all = amounts(t, span, shown)
  const asks = amounts(t, span, known).map((b) => b.amount.asks ?? 0)
  const total = sum(all.map((b) => b.amount))
  const size = (a: Amount, i: number) => (known.length ? asks[i]! : a.from + a.to)
  const sizes = all.map((b, i) => size(b.amount, i))
  const top = Math.max(...sizes, 1)
  const when = (at: number) => (span === 'hours' ? HOUR : DAY).format(began(span, at))
  const tell = (i: number) => {
    const data = bytes(all[i]!.amount.from + all[i]!.amount.to)
    return known.length ? say('traffic.bar', { when: when(all[i]!.at), n: asks[i]!, data }) : say('traffic.barData', { when: when(all[i]!.at), data })
  }
  const most = sizes.indexOf(Math.max(...sizes))
  const busiest = { when: when(all[most]!.at), most: known.length ? count(sizes[most]!) : bytes(sizes[most]!) }
  const nobody = total.from + total.to === 0
  return (
    <section className="tr-card">
      <header>
        {names.length > 1 ? (
          <label className="tr-which"><span>{one ? one.name : say('traffic.all')}</span><Icon name="chevron" size={13} />
            <select aria-label={say('traffic.which')} value={one?.name ?? ''} onChange={(e) => setChosen(e.target.value)}><option value="">{say('traffic.all')}</option>{names.map((n) => <option key={n.name}>{n.name}</option>)}</select>
          </label>
        ) : !inside && <b className="tr-which">{names[0]?.name}</b>}
        <Choice label={say('traffic.span')} value={span} options={SPANS} onChange={(s) => { setSpan(s); setLooked(null) }} />
      </header>
      <dl>
        {known.length > 0 && <div><dt>{say('traffic.requests')}</dt><dd>{count(asks.reduce((a, b) => a + b, 0))}</dd></div>}
        <div><dt>{say('traffic.sent')}</dt><dd>{bytes(total.to)}</dd></div>
        <div><dt>{say('traffic.received')}</dt><dd>{bytes(total.from)}</dd></div>
      </dl>
      <div className="tr-bars" role="img" aria-label={nobody ? say('traffic.nobody') : say(known.length ? 'traffic.chart' : 'traffic.chartData', busiest)} onPointerLeave={() => setLooked(null)}>
        {all.map((b, i) => <i key={b.at} className={looked === i ? 'on' : undefined} onPointerEnter={() => setLooked(i)} onPointerDown={() => setLooked(i)}><u style={{ height: sizes[i] ? `max(3px, ${(sizes[i]! / top) * 100}%)` : 0 }} /></i>)}
      </div>
      <p className="tr-axis" aria-hidden="true"><span>{when(all[0]!.at)}</span><b>{looked !== null ? tell(looked) : nobody ? say('traffic.nobody') : '\u00a0'}</b><span>{say(span === 'hours' ? 'traffic.now' : 'traffic.todayShort')}</span></p>
      <small>{[say('traffic.note'), !known.length ? say('traffic.onlyData') : unknown.length ? say('traffic.without', { names: list(unknown) }) : ''].filter(Boolean).join(' ')}</small>
    </section>
  )
}

/** All numbers of one address. */
export function TrafficStats({ traffic: t, name: n, names, Choice }: { traffic: Traffic; name: PublicName; names: PublicName[]; Choice: Choice }) {
  const twin = n.on ? names.find((o) => o.on && o.port === n.port) : undefined
  const s = statsOf(t, n.name, names.map((o) => o.name))
  const known = s.month.asks !== null
  const much = (a: Amount) => (a.asks === null ? bytes(a.from + a.to) : say('traffic.much', { n: a.asks, data: bytes(a.from + a.to) }))
  const facts = [
    s.busiest && { name: say('traffic.busiest'), value: say('traffic.onDay', { day: DAY.format(began('days', s.busiest.at)), much: much(s.busiest.amount) }) },
    s.busiest && { name: say('traffic.perDay'), value: much(s.perDay) },
    s.share !== null && { name: say('traffic.share'), value: whole(s.share * 100) },
  ].filter((f) => !!f)
  return (
    <div className="tr-stats">
      {twin && twin.name !== n.name && <p>{say('traffic.twin', { name: twin.name })}</p>}
      <TrafficCard traffic={t} names={[n]} Choice={Choice} inside />
      <table>
        <thead><tr><td />{known && <th scope="col">{say('traffic.requests')}</th>}<th scope="col">{say('traffic.sent')}</th><th scope="col">{say('traffic.received')}</th></tr></thead>
        <tbody>{([['traffic.todayShort', s.today], ['traffic.yesterday', s.yesterday], ['traffic.week', s.week], ['traffic.month', s.month]] as const).map(([label, a]) => (
          <tr key={label}><th scope="row">{say(label)}</th>{known && <td>{count(a.asks ?? 0)}</td>}<td>{bytes(a.to)}</td><td>{bytes(a.from)}</td></tr>
        ))}</tbody>
      </table>
      {facts.length > 0 && <dl>{facts.map((f) => <div key={f.name}><dt>{f.name}</dt><dd>{f.value}</dd></div>)}</dl>}
      <SpeedNow />
    </div>
  )
}

const ms = (n: number) => say('speed.ms', { n: Math.max(1, Math.round(n)) })
interface Fact { name: string; value: string; more?: string; bad?: boolean }
function speedFacts(s: Speed): Fact[] {
  const a = s.answer
  const facts: (Fact | null | false)[] = [
    a === 'none' ? { name: say('speed.answer'), value: say('speed.noAnswer'), bad: true } : a && { name: say('speed.answer'), value: ms(a.middle), more: say('speed.between', { least: ms(a.least), most: ms(a.most) }) },
    s.way !== null && { name: say('speed.way'), value: ms(s.way) },
    s.cpu !== null && { name: say('speed.processor'), value: say('speed.ofOneCore', { percent: percent(s.cpu) }) },
    s.memory !== null && { name: say('speed.memory'), value: bytes(s.memory), ...(s.total && { more: say('speed.ofDevice', { percent: percent((s.memory / s.total) * 100) }) }) },
    s.errors && { name: say('speed.errors'), value: say('speed.errorsOf', { bad: count(s.errors.bad), all: count(s.errors.all) }) },
  ]
  return facts.filter((f) => !!f)
}
const ROWS = [say('speed.answer'), say('speed.way'), say('speed.processor'), say('speed.memory'), say('speed.errors')]
/** How fast the open address is right now, and what its app uses. */
function SpeedNow() {
  const speed = useTunnel((s) => s.speed)
  // The rows are there from the start, so that nothing moves when the numbers come.
  const facts: Fact[] = !speed ? ROWS.map((name) => ({ name, value: '…' })) : speed === 'failed' ? [] : speedFacts(speed)
  return (
    <section className="tr-speed" aria-busy={!speed}>
      <header><h3>{say('speed.title')}</h3><button type="button" disabled={!speed} onClick={() => void measure()}>{say(speed ? 'speed.again' : 'speed.measuring')}</button></header>
      {facts.length > 0 && <dl>{facts.map((f) => <div key={f.name}><dt>{f.name}</dt><dd className={f.bad ? 'tr-bad' : undefined}>{f.value}{f.more && <small>{f.more}</small>}</dd></div>)}</dl>}
      {speed && !facts.length && <p role="alert">{say('speed.failed')}</p>}
      <small>{say('speed.note')}</small>
    </section>
  )
}
