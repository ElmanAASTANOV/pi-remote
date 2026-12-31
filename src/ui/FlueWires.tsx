import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { say } from '../language'
import { nextVisitor, OPENING, visitorsOf, type Balance, type Flow, type Visitor } from '../probe/flue'
import { isResting } from '../rest'
import { FlueSign } from './FlueSign'

/** With 'none' there is no wire at all. */
export type Wire = 'on' | 'off' | 'dead' | 'none'
/** One side of the picture: how high it is, and where each wire ends. */
export interface Ends { height: number; at: number[]; wires: Wire[] }

/** The heights in the form: a box with a port, and lines of text under it. */
const BOX = 96
const LINE = 32
const GAP = 7
export const boxed = (wires: Wire[]): Ends => ({ height: BOX + (wires.length - 1) * (LINE + GAP), at: wires.map((_, i) => (i === 0 ? BOX / 2 : BOX + (i - 1) * (LINE + GAP) + GAP + LINE / 2)), wires })
/** Lines only, all alike. */
export const lined = (wires: Wire[]): Ends => {
  const height = Math.max(54, wires.length * 31)
  return { height, at: wires.map((_, i) => ((i + 0.5) / wires.length) * height), wires }
}

const EVERY = 640
const TRAVEL = 2100
const COLOURS = ['#7ff0dc', '#ffc65c', '#8fb8ff', '#ff9ed2', '#cfa8ff', '#c5e86c']

/** Sends visitors through the picture the way Flue would. Nothing of it is measured. */
function useVisitors(balance: Balance, froms: number, up: boolean[], on: boolean) {
  const [flow, setFlow] = useState<Flow>(OPENING)
  const [sent, setSent] = useState<Visitor[]>([])
  const ups = up.join()
  useEffect(() => {
    setFlow(OPENING)
    setSent([])
    if (!on || !froms || !up.includes(true) || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    let now = OPENING
    const send = () => {
      if (isResting() || document.hidden) return
      const [next, visitor] = nextVisitor(now, balance, up)
      now = next
      setFlow(next)
      setSent((all) => [...all.slice(-Math.ceil(TRAVEL / EVERY)), visitor])
    }
    send()
    const timer = setInterval(send, EVERY)
    return () => clearInterval(timer)
  }, [balance, froms, ups, on])
  return { flow, sent }
}

/** All ways in, through Flue, to all copies. How the visitors are shared shows in where they go. */
export function Wires({ from, to, balance, asleep, open }: { from: Ends; to: Ends; balance: Balance; asleep: boolean; open?: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const watcher = new ResizeObserver(() => setWidth(box.current?.querySelector('svg')?.clientWidth ?? 0))
    watcher.observe(box.current!)
    return () => watcher.disconnect()
  }, [])
  const doors = from.wires.flatMap((w, i) => (w === 'on' ? [i] : []))
  const up = to.wires.map((w) => w === 'on')
  const { flow, sent } = useVisitors(balance, doors.length, up, !asleep)
  const many = to.wires.length > 1 && !asleep

  // Drawn in real pixels, so that a visitor is round and as fast on every wire.
  const path = (ends: Ends, i: number, into: boolean) => {
    const [y, hub] = [ends.at[i], ends.height / 2]
    return into ? `M0 ${y} C${width * 0.55} ${y} ${width * 0.5} ${hub} ${width} ${hub}` : `M0 ${hub} C${width * 0.5} ${hub} ${width * 0.45} ${y} ${width} ${y}`
  }
  const side = (ends: Ends, into: boolean) => (
    <svg aria-hidden="true" viewBox={`0 0 ${width || 1} ${ends.height}`} preserveAspectRatio="none" style={{ height: `calc(${ends.height} * var(--px))` }}>
      {ends.wires.map((w, i) => w !== 'none' && <path key={i} className={w} d={path(ends, i, into)} />)}
      {width > 0 && sent.map((v) => {
        const i = into ? doors[v.who % doors.length] : v.to
        return i !== undefined && ends.wires[i] === 'on' && <path key={v.n} className={into ? 'goes in' : 'goes'} d={path(ends, i, into)} pathLength={100} style={{ stroke: COLOURS[balance === 'visitor' ? v.who % COLOURS.length : 0], strokeWidth: balance === 'fewest' ? 5 + v.size * 1.3 : 7 }} />
      })}
    </svg>
  )
  return (
    <div ref={box} className={asleep ? 'fl-wires off' : 'fl-wires'}>
      {side(from, true)}
      {open ? <button type="button" className="hub" title={say('flueWires.whatFlueDoesHere')} aria-label={say('flueWires.whatFlueDoesHere')} onClick={open}><FlueSign size={21} /></button> : <b className="hub"><FlueSign size={21} /></b>}
      <div aria-hidden="true">
        {side(to, false)}
        {many && balance !== 'turns' && to.wires.map((w, i) => w === 'on' && (
          <span key={`${balance}${i}`} style={{ top: `${(to.at[i]! / to.height) * 100}%` }}>
            {balance === 'fewest' ? <em><i style={{ width: `${Math.min(100, (flow.load[i] ?? 0) * 13)}%` }} /></em> : visitorsOf(i, up).map((who) => <u key={who} style={{ background: COLOURS[who % COLOURS.length] }} />)}
          </span>
        ))}
      </div>
    </div>
  )
}
