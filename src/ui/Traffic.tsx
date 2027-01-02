/** How much the public apps of the device are used: one card for both apps, with their own buttons. */
import { useState, type ComponentType } from 'react'
import { bytes } from '../format'
import { count, dates, list, say } from '../language'
import { amounts, began, sum, type Amount, type Span, type Traffic } from '../probe/traffic'
import type { PublicName } from '../probe/tunnel'
import { Icon } from './icons'

type Choice = ComponentType<{ label: string; value: Span; options: { value: Span; name: string }[]; onChange: (value: Span) => void }>
const DAY = dates({ day: 'numeric', month: 'short', timeZone: 'UTC' })
const HOUR = dates({ hour: '2-digit', minute: '2-digit' })
const SPANS: { value: Span; name: string }[] = [{ value: 'hours', name: say('traffic.hours') }, { value: 'days', name: say('traffic.days') }]

export function TrafficCard({ traffic: t, names, Choice }: { traffic: Traffic; names: PublicName[]; Choice: Choice }) {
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
        ) : <b className="tr-which">{names[0]?.name}</b>}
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
