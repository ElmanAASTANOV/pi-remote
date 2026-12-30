import { useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { bringToLife, preview, type OnDegrees, type Paces } from '../living'

/** The same numbers each time, so a drawing never changes. */
export const some = (i: number, n = 1) => { const x = Math.sin(i * 127.1 + n * 311.7) * 43758.5453; return x - Math.floor(x) }
export const many = <T,>(n: number, make: (i: number) => T) => Array.from({ length: n }, (_, i) => make(i))
/** CSS variables, and how far an animation is when it starts, in seconds. */
export const own = (values: Record<string, string | number>, ahead = 0) => ({ ...values, animationDelay: `${-ahead.toFixed(2)}s` }) as CSSProperties
export const fixed = (n: number) => n.toFixed(1)

/** `small` is the picture for the settings, which moves only while `moves` is set. `tall` is the one for a phone: the same parts, put one below the other. */
export interface LivingProps { small?: boolean; moves?: boolean; tall?: boolean }

/** A wallpaper that shows what the device does. `whole` is the part of the drawing that always stays in sight. Without it, a wide window cuts off some sky. */
export function Living({ name, paces, small = false, moves = false, tall = false, onDegrees, whole, high = '0 0 780 1700', children }: LivingProps & { name: string; paces: Paces; whole?: string; /** The part of a tall drawing that shows. */ high?: string; onDegrees?: OnDegrees; children: ReactNode }) {
  const svg = useRef<SVGSVGElement>(null)
  useLayoutEffect(() => (small ? undefined : bringToLife(svg.current!, paces, onDegrees)), [small, paces, onDegrees])
  const run = useRef<((on: boolean) => void) | null>(null)
  useEffect(() => {
    if (!moves) return
    run.current ??= preview(svg.current!, paces)
    run.current(true)
    return () => run.current!(false)
  }, [moves, paces])
  if (tall) return <svg ref={svg} className={`${small ? 'thumb' : 'wallpaper'} living tall ${name}`} viewBox={high} preserveAspectRatio="xMidYMid slice" aria-hidden="true">{children}</svg>
  return <svg ref={svg} className={`${small ? 'thumb' : 'wallpaper'} living ${name}`} viewBox={whole && !small ? whole : '0 0 1600 1000'} preserveAspectRatio={whole ? `xMidYMid ${small ? 'slice' : 'meet'}` : 'xMidYMax slice'} aria-hidden="true">{children}</svg>
}
