import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { say } from '../language'
import { since } from '../format'

export type Tone = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8
/** Null is a gap. `dash` tells two lines of the same colour apart. */
export interface Series { name: string; tone: Tone; values: (number | null)[]; dash?: boolean }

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
  const [flip, setFlip] = useState(false)
  const last = times.at(-1) ?? 0
  // One point more than fits, so the line runs in from the edge.
  const first = Math.max(0, times.findIndex((t) => last - t <= range) - 1)
  const shown = times.slice(first)
  const lines = series.map((s) => ({ ...s, values: s.values.slice(first) }))
  const top = max ?? roundUp(Math.max(atLeast, ...lines.flatMap((l) => l.values.map((v) => v ?? 0))))
  const right = width - 6 // room for the end marker
  const x = (t: number) => right - ((last - t) / range) * right
  const y = (v: number) => height - 1 - (Math.min(v, top) / top) * (height - 8)
  const index = at === null ? null : Math.min(at, shown.length - 1)

  function onMove(e: PointerEvent) {
    if (!shown.length) return
    const px = e.clientX - box.current!.getBoundingClientRect().left
    let best = 0
    shown.forEach((t, i) => Math.abs(x(t) - px) < Math.abs(x(shown[best]!) - px) && (best = i))
    setAt(best)
    // A small chart is no wider than the bubble, so it may stand over the next chart, but not over the edge of the page.
    setFlip(width > 300 ? x(shown[best]!) > width / 2 : (box.current!.closest('.sm-page')?.getBoundingClientRect().right ?? innerWidth) - e.clientX < 170)
  }
  function onKey(e: KeyboardEvent) {
    const by = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
    if (!by || !shown.length) return
    e.preventDefault()
    e.stopPropagation()
    const next = Math.max(0, Math.min((index ?? shown.length - 1) + (index === null ? 0 : by), shown.length - 1))
    setAt(next)
    setFlip(x(shown[next]!) > width / 2)
  }

  const says = (v: number | null | undefined) => (v === null || v === undefined ? 'unknown' : format(v))
  const now = lines.map((l) => `${l.name} ${says(l.values.at(-1))}`).join(', ')
  return (
    <figure className="chart">
      <div className="plot" ref={box} style={{ height }} role="img" tabIndex={0} aria-label={say('chart.now', { label, now })}
        onPointerMove={onMove} onPointerLeave={() => setAt(null)} onKeyDown={onKey} onBlur={() => setAt(null)}>
        {width > 0 && (
          <>
          <svg width={width} height={height} aria-hidden="true">
            {[0, 0.5, 1].map((k) => <line key={k} className="grid" x1="0" x2={width} y1={y(top * k)} y2={y(top * k)} />)}
          </svg>
          <div className="reel" aria-hidden="true">
            {/* A new value slides in from the right. The key starts that movement again. */}
            <svg key={last} className="slide" width={width + 14} height={height + 10} viewBox={`0 -5 ${width + 14} ${height + 10}`}>
              {lines.map((l) => {
                const pieces: [number, number][][] = [[]]
                l.values.forEach((v, i) => (v === null ? pieces.push([]) : pieces.at(-1)!.push([x(shown[i]!), y(v)])))
                const end = pieces.at(-1)!.at(-1)
                return (
                  <g key={l.name} className={`tone${l.tone}`}>
                    {pieces.filter((p) => p.length > 0).map((points) => {
                      const path = linePath(points)
                      return (
                        <g key={points[0]![0]}>
                          {/* Many areas on top of each other hide the lines. */}
                          {lines.length <= 2 && !l.dash && <path className="area" d={`${path}L${points.at(-1)![0]} ${height}L${points[0]![0]} ${height}Z`} />}
                          <path className="line" d={path} strokeDasharray={l.dash ? '1 5' : undefined} />
                        </g>
                      )
                    })}
                    {end && <circle className="end" cx={end[0]} cy={end[1]} r="4" />}
                  </g>
                )
              })}
            </svg>
          </div>
          {(limit || index !== null) && <svg className="over" width={width} height={height} aria-hidden="true">
            {limit && <><line className="limit" x1="0" x2={width} y1={y(limit.value)} y2={y(limit.value)} /><text className="limit-name" x="2" y={y(limit.value) + 13}>{limit.name}</text></>}
            {index !== null && (
              <g>
                <line className="cross" x1={x(shown[index]!)} x2={x(shown[index]!)} y1="0" y2={height} />
                {lines.map((l) => l.values[index] !== null && <circle key={l.name} className={`end tone${l.tone}`} cx={x(shown[index]!)} cy={y(l.values[index]!)} r="4" />)}
              </g>
            )}
          </svg>}
          </>
        )}
        <span className="scale top">{format(top)}</span>
        {!shown.length && <span className="waiting">{say('chart.collecting')}</span>}
        {index !== null && (
          <div className="bubble" style={flip ? { right: width - x(shown[index]!) + 10 } : { left: x(shown[index]!) + 10 }}>
            {lines.map((l) => <div key={l.name}><i className={`tone${l.tone}`} /><b>{l.values[index] === null ? '–' : format(l.values[index]!)}</b> {l.name}</div>)}
            <small>{last - shown[index]! < 1 ? 'now' : say('chart.sAgo', { last: Math.round(last - shown[index]!) })}</small>
          </div>
        )}
      </div>
      <figcaption><span>{say('chart.ago', { value: range < 60 ? `${range} s` : since(range * 1000) })}</span><span>{say('chart.now2')}</span></figcaption>
    </figure>
  )
}

export function Legend({ items }: { items: { name: string; tone: Tone; value: string }[] }) {
  return <div className="legend">{items.map((i) => <span key={i.name}><i className={`tone${i.tone}`} />{i.name} <b>{i.value}</b></span>)}</div>
}

/** A tiny line without any scale, beside a value that says the same. */
export function Spark({ values, max, width = 52, height = 20 }: { values: number[]; max?: number; width?: number; height?: number }) {
  const top = max ?? Math.max(1, ...values)
  const points = values.map((v, i): [number, number] => [(i / Math.max(1, values.length - 1)) * width, height - 1.5 - (Math.min(v, top) / top) * (height - 3)])
  const path = linePath(points)
  return (
    <svg className="spark" width={width} height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
      {points.length > 1 && <><path className="area" d={`${path}L${width} ${height}L0 ${height}Z`} /><path className="line" d={path} /></>}
    </svg>
  )
}

/** How a number went lately, as the background of its box. With `other`, two of them on one scale, each in its colour. */
export function Past({ values, other, atLeast = 1 }: { values: number[]; other?: number[]; /** So that small changes stay small. */ atLeast?: number }) {
  const max = Math.max(atLeast, ...[...values, ...(other ?? [])].map((v) => v * 1.15))
  return <span className={other ? 'past two' : 'past'} aria-hidden="true">{values.length > 1 && <><Spark values={values} max={max} width={200} height={50} />{other && <Spark values={other} max={max} width={200} height={50} />}</>}</span>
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
    <button className={isHigh ? 'ring high' : 'ring'} onClick={onClick} aria-label={say('chart.showDetails', { name, value, note })}>
      <span className="dial">
        <svg viewBox="0 0 92 92" aria-hidden="true">
          <circle className="track" cx="46" cy="46" r="38" />
          <circle className="fill" cx="46" cy="46" r="38" strokeDasharray={length} strokeDashoffset={length * (1 - filled)} />
        </svg>
        <b>{value}</b>
      </span>
      <span className="ring-text"><strong>{name}</strong><small>{note}</small>{isHigh && <em>{say('chart.high')}</em>}</span>
    </button>
  )
}
