import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { bringToLife, type Paces } from '../living'

/** The same numbers each time, so a drawing never changes. */
export const some = (i: number, n = 1) => { const x = Math.sin(i * 127.1 + n * 311.7) * 43758.5453; return x - Math.floor(x) }
export const many = <T,>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i))
/** CSS variables, and how far an animation is when it starts, in seconds. */
export const own = (values: Record<string, string | number>, ahead = 0) => ({ ...values, animationDelay: `${-ahead.toFixed(2)}s` }) as CSSProperties
export const fixed = (n: number) => n.toFixed(1)

/** A wallpaper that shows what the device does. The small one is a picture for the settings and stands still. */
export function Living({ name, paces, small, children }: { name: string; paces: Paces; small: boolean; children: ReactNode }) {
  const svg = useRef<SVGSVGElement>(null)
  useLayoutEffect(() => (small ? undefined : bringToLife(svg.current!, paces)), [small, paces])
  return <svg ref={svg} className={`${small ? 'thumb' : 'wallpaper'} living ${name}`} viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMax slice" aria-hidden="true">{children}</svg>
}
