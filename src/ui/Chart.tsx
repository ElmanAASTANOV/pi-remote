import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { span } from '../format'

export interface Series { name: string; tone: 1 | 2; values: number[] }

interface Props {
  /** What the chart shows, for people who can't see it. */
  label: string
  series: Series[]
  /** When each value was read, in seconds since the device started. */
  times: number[]
  range: number
  height: number
  format: (n: number) => string
  /** The top of the scale. Without it, the scale grows with the values. */
  max?: number
  /** The smallest top a growing scale may have. */
  atLeast?: number
  /** A line to stay below. */
  limit?: { value: number; name: string }
}

function useWidth() {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useEffect(() => {
    const watcher = new ResizeObserver(([entry]) => setWidth(Math.round(entry!.contentRect.width)))
    watcher.observe(box.current!)
    return () => watcher.disconnect()
  }, [])
  return [box, width] as const
}

/** The next 1, 2 or 5 with zeros behind it. */
function roundUp(n: number): number {
  const ten = 10 ** Math.floor(Math.log10(n))
  return ([1, 2, 5, 10].find((k) => k * ten >= n) ?? 10) * ten
}

/** A smooth line that never goes above or below the values it joins. */
export function linePath(points: [number, number][]): string {
  if (points.length === 0) return ''
  const slopes = points.slice(1).map(([x, y], i) => (y - points[i]![1]) / (x - points[i]![0] || 1))
  const lean = points.map((_, i) => {
    const [a, b] = [slopes[i - 1], slopes[i]]
    if (a === undefined || b === undefined) return 0
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b)
  })
  return points
    .map(([x, y], i) => {
      if (i === 0) return `M${x.toFixed(1)} ${y.toFixed(1)}`
      const [px, py] = points[i - 1]!
      const third = (x - px) / 3
      return `C${(px + third).toFixed(1)} ${(py + lean[i - 1]! * third).toFixed(1)} ${(x - third).toFixed(1)} ${(y - lean[i]! * third).toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`
    })
    .join('')
}

export function Chart({ label, series, times, range, height, format, max, atLeast = 1, limit }: Props) {
  const [box, width] = useWidth()
  const [at, setAt] = useState<number | null>(null)
  const clip = useId()
  const last = times.at(-1) ?? 0
  // One point more than fits, so the line runs in from the edge.
  const first = Math.max(0, times.findIndex((t) => last - t <= range) - 1)
  const shown = times.slice(first)
  const lines = series.map((s) => ({ ...s, values: s.values.slice(first) }))
  const top = max ?? roundUp(Math.max(atLeast, ...lines.flatMap((l) => l.values)))
  const right = width - 6 // room for the end marker
  const x = (t: number) => right - ((last - t) / range) * right
  const y = (v: number) => height - 1 - (Math.min(v, top) / top) * (height - 8)
  const step = shown.length > 1 ? x(last) - x(shown.at(-2)!) : 0
  const index = at === null ? null : Math.min(at, shown.length - 1)

  function onMove(e: PointerEvent) {
    if (!shown.length) return
    const px = e.clientX - box.current!.getBoundingClientRect().left
    let best = 0
    shown.forEach((t, i) => Math.abs(x(t) - px) < Math.abs(x(shown[best]!) - px) && (best = i))
    setAt(best)
  }
  function onKey(e: KeyboardEvent) {
    const by = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
    if (!by || !shown.length) return
    e.preventDefault()
    e.stopPropagation()
    setAt(Math.max(0, Math.min((index ?? shown.length - 1) + (index === null ? 0 : by), shown.length - 1)))
  }

  const now = lines.map((l) => `${l.name} ${l.values.length ? format(l.values.at(-1)!) : 'unknown'}`).join(', ')
  return (
    <figure className="chart">
      <div className="plot" ref={box} style={{ height }} role="img" tabIndex={0} aria-label={`${label}. Now ${now}`}
        onPointerMove={onMove} onPointerLeave={() => setAt(null)} onKeyDown={onKey} onBlur={() => setAt(null)}>
        {width > 0 && (
          <svg width={width} height={height} aria-hidden="true">
            <clipPath id={clip}><rect y="-5" width={width + 14} height={height + 10} /></clipPath>
            {[0, 0.5, 1].map((k) => <line key={k} className="grid" x1="0" x2={width} y1={y(top * k)} y2={y(top * k)} />)}
            <g clipPath={`url(#${clip})`}>
              {/* A new value slides in from the right. The key starts that movement again. */}
              <g key={last} className="slide" style={{ '--step': `${step}px` } as React.CSSProperties}>
                {lines.map((l) => {
                  const points = l.values.map((v, i): [number, number] => [x(shown[i]!), y(v)])
                  if (!points.length) return null
                  const path = linePath(points)
                  const [ex, ey] = points.at(-1)!
                  return (
                    <g key={l.name} className={`tone${l.tone}`}>
                      <path className="area" d={`${path}L${ex} ${height}L${points[0]![0]} ${height}Z`} />
                      <path className="line" d={path} />
                      <circle className="end" cx={ex} cy={ey} r="4" />
                    </g>
                  )
                })}
              </g>
            </g>
            {limit && <><line className="limit" x1="0" x2={width} y1={y(limit.value)} y2={y(limit.value)} /><text className="limit-name" x="2" y={y(limit.value) + 13}>{limit.name}</text></>}
            {index !== null && (
              <g>
                <line className="cross" x1={x(shown[index]!)} x2={x(shown[index]!)} y1="0" y2={height} />
                {lines.map((l) => <circle key={l.name} className={`end tone${l.tone}`} cx={x(shown[index]!)} cy={y(l.values[index]!)} r="4" />)}
              </g>
            )}
          </svg>
        )}
        <span className="scale top">{format(top)}</span>
        {!shown.length && <span className="waiting">Collecting…</span>}
        {index !== null && (
          <div className="bubble" style={x(shown[index]!) > width / 2 ? { right: width - x(shown[index]!) + 10 } : { left: x(shown[index]!) + 10 }}>
            {lines.map((l) => <div key={l.name}><i className={`tone${l.tone}`} /><b>{format(l.values[index]!)}</b> {l.name}</div>)}
            <small>{last - shown[index]! < 1 ? 'now' : `${Math.round(last - shown[index]!)} s ago`}</small>
          </div>
        )}
      </div>
      <figcaption><span>{range < 60 ? `${range} s` : span(range * 1000)} ago</span><span>now</span></figcaption>
    </figure>
  )
}

export function Legend({ items }: { items: { name: string; tone: 1 | 2; value: string }[] }) {
  return <div className="legend">{items.map((i) => <span key={i.name}><i className={`tone${i.tone}`} />{i.name} <b>{i.value}</b></span>)}</div>
}

/** A tiny line without any scale, beside a value that says the same. */
export function Spark({ values, max, width = 52, height = 20 }: { values: number[]; max?: number; width?: number; height?: number }) {
  const top = max ?? Math.max(1, ...values)
  const points = values.map((v, i): [number, number] => [(i / Math.max(1, values.length - 1)) * width, height - 1.5 - (Math.min(v, top) / top) * (height - 3)])
  const path = linePath(points)
  return (
    <svg className="spark" width={width} height={height} aria-hidden="true">
      {points.length > 1 && <><path className="area" d={`${path}L${width} ${height}L0 ${height}Z`} /><path className="line" d={path} /></>}
    </svg>
  )
}

export interface Part { name: string; kind: 'used' | 'cache' | 'free' | 'swap'; value: number }

/** Memory drawn as a stick of RAM that stands upright and fills from the bottom. The parts go from the bottom up. */
export function Stick({ label, parts, size = 'big', high = false }: { label: string; parts: Part[]; size?: 'big' | 'thin'; high?: boolean }) {
  return (
    <span className={`stick ${size}${high ? ' high' : ''}`} role="img" aria-label={label}>
      <span className="cells">{parts.map((p) => <i key={p.name} className={p.kind} style={{ '--n': p.value } as React.CSSProperties} />)}</span>
    </span>
  )
}

/** A round meter. `high` is where it turns red, and then a word says so too. */
export function Ring({ name, part, value, note, high = 0.9, onClick }: { name: string; part: number; value: string; note: string; high?: number; onClick: () => void }) {
  const length = 2 * Math.PI * 38
  const filled = Math.max(0, Math.min(1, part))
  const isHigh = filled >= high
  return (
    <button className={isHigh ? 'ring high' : 'ring'} onClick={onClick} aria-label={`${name}: ${value}, ${note}. Show details`}>
      <span className="dial">
        <svg viewBox="0 0 92 92" aria-hidden="true">
          <circle className="track" cx="46" cy="46" r="38" />
          <circle className="fill" cx="46" cy="46" r="38" strokeDasharray={length} strokeDashoffset={length * (1 - filled)} />
        </svg>
        <b>{value}</b>
      </span>
      <span className="ring-text"><strong>{name}</strong><small>{note}</small>{isHigh && <em>High</em>}</span>
    </button>
  )
}
