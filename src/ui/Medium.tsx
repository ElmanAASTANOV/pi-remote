import { useId } from 'react'
import { bytes } from '../format'
import type { Volume } from '../probe/read'
import type { Share } from '../probe/space'

export const partOf = (v: Volume) => v.used / (v.used + v.free || 1)
export const isCard = (name: string) => /mmcblk/.test(name)

const ROWS = 14
const COLUMNS = 7

/** The card or disk itself. Each of its cells is one part of the space, lit in the colour of what is in it. */
export function Medium({ card, part, shares = [], size, small = false }: { card: boolean; part: number; shares?: Share[]; size?: number; small?: boolean }) {
  const id = useId()
  const [rows, columns] = small ? [7, 4] : [ROWS, COLUMNS]
  const cells = rows * columns
  const lit = Math.max(part > 0 ? 1 : 0, Math.round(part * cells))
  const total = shares.reduce((sum, s) => sum + s.bytes, 0) || 1
  const kindAt = (i: number) => {
    let sum = 0
    for (const s of shares) if ((sum += s.bytes / total) * lit > i + 0.5) return s.id
    return shares.at(-1)?.id ?? (part >= 0.9 ? 'full' : 'used')
  }
  return (
    <svg className={small ? 'medium small' : 'medium'} viewBox="0 0 168 226" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}body`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#3a4c56" /><stop offset=".5" stopColor="#22313a" /><stop offset="1" stopColor="#131d23" /></linearGradient>
        <linearGradient id={`${id}gold`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f6dc93" /><stop offset="1" stopColor="#b98a35" /></linearGradient>
        <linearGradient id={`${id}shine`} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#fff" stopOpacity=".16" /><stop offset=".45" stopColor="#fff" stopOpacity="0" /></linearGradient>
      </defs>
      {card ? (
        <>
          <path d="M20 6h104a10 10 0 0 1 10 10v46l18 20v22l-8 8v98a10 10 0 0 1-10 10H20a10 10 0 0 1-10-10V16A10 10 0 0 1 20 6z" fill={`url(#${id}body)`} stroke="#ffffff2e" />
          {Array.from({ length: 8 }, (_, i) => <rect key={i} x={19 + i * 14} y={14} width="9.5" height={i === 0 || i === 7 ? 26 : 30} rx="2" fill={`url(#${id}gold)`} />)}
          <path d="M20 6h50L34 220H20a10 10 0 0 1-10-10V16A10 10 0 0 1 20 6z" fill={`url(#${id}shine)`} />
        </>
      ) : (
        <>
          <rect x="10" y="6" width="142" height="214" rx="13" fill={`url(#${id}body)`} stroke="#ffffff2e" />
          {[[21, 17], [141, 17], [21, 209], [141, 209]].map(([x, y]) => <circle key={`${x} ${y}`} cx={x} cy={y} r="3.4" fill="#0d1418" stroke="#ffffff38" />)}
          <rect x="34" y="14" width="94" height="22" rx="4" fill="#ffffff0f" />
          <path d="M23 6h50L34 220H23a13 13 0 0 1-13-13V19A13 13 0 0 1 23 6z" fill={`url(#${id}shine)`} />
        </>
      )}
      {size !== undefined && <text x={card ? 78 : 81} y={card ? 58 : 30} textAnchor="middle" className="medium-size">{bytes(size)}</text>}
      <g transform={`translate(${card ? 21 : 24} ${card ? 66 : 46})`}>
        {Array.from({ length: cells }, (_, i) => {
          const [x, y] = [i % columns, rows - 1 - Math.floor(i / columns)]
          return <rect key={i} x={x * (114.8 / columns)} y={(y * (card ? 145.6 : 162.4)) / rows} width={114.8 / columns - (small ? 3.5 : 2.2)} height={(card ? 145.6 : 162.4) / rows - (small ? 3.5 : 2)} rx={small ? 3.5 : 2} className={i < lit ? `cell cell-${kindAt(i)}` : 'cell'} style={i < lit ? { animationDelay: `${i * 6}ms` } : undefined} />
        })}
      </g>
    </svg>
  )
}
