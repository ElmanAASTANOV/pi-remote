import { say } from '../language'
import { gpuOf } from '../probe/graphics'
import type { Observed } from '../probe/monitor'

/** Whether there is a GPU the app knows something about. */
export const hasGpu = (model: string | null, now: Observed | null) => !!gpuOf(model) || now?.gpu.busy != null

/** The chip seen from above. As many of its cores shine as it is busy, or all alike if it does not tell. Without a known number of cores, ten bars show the use. */
export function Die({ cores, groups, busy }: { cores: number | null; groups: number | null; busy: number | null }) {
  const count = cores ?? 10
  const columns = cores ? (groups ?? 1) : 1
  const rows = Math.ceil(count / columns)
  const lit = busy === null ? null : busy <= 0 ? 0 : Math.max(1, Math.round((busy / 100) * count))
  return (
    <svg className={lit === null ? 'die' : 'die counts'} viewBox="0 0 120 120" role="img" aria-label={cores ? say('die.chipWithCores', { cores }) : say('die.aChip')}>
      {Array.from({ length: 9 }, (_, i) => 20 + i * 10).flatMap((p) => [<rect key={`t${p}`} className="pin" x={p - 2} y="3" width="4" height="8" rx="1" />, <rect key={`b${p}`} className="pin" x={p - 2} y="109" width="4" height="8" rx="1" />, <rect key={`l${p}`} className="pin" y={p - 2} x="3" height="4" width="8" rx="1" />, <rect key={`r${p}`} className="pin" y={p - 2} x="109" height="4" width="8" rx="1" />])}
      <rect className="body" x="9" y="9" width="102" height="102" rx="11" />
      <circle className="mark" cx="19" cy="19" r="2.2" />
      {Array.from({ length: count }, (_, i) => {
        const [column, row] = [i % columns, Math.floor(i / columns)]
        const [w, h] = [76 / columns, 76 / rows]
        return <rect key={i} className={lit !== null && count - i <= lit ? 'cell on' : 'cell'} x={22 + column * w + 2.5} y={22 + row * h + 1.8} width={w - 5} height={h - 3.6} rx="2.5" />
      })}
    </svg>
  )
}
