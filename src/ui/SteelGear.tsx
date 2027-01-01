import { useId } from 'react'

const TEETH = 24
const at = (radius: number, part: number) => {
  const turn = (part / TEETH) * 2 * Math.PI
  return `${(32 + radius * Math.sin(turn)).toFixed(2)} ${(32 - radius * Math.cos(turn)).toFixed(2)}`
}
const RIM = `${Array.from({ length: TEETH }, (_, i) => `${i ? 'L' : 'M'}${at(20.4, i - 0.3)}L${at(23, i - 0.19)}L${at(23, i + 0.19)}L${at(20.4, i + 0.3)}A20.4 20.4 0 0 1 ${at(20.4, i + 0.7)}`).join('')}ZM16.4 32a15.6 15.6 0 1 0 31.2 0a15.6 15.6 0 1 0-31.2 0Z`
const SPOKES = `M32 28V15.5M${at(4, 8)}L${at(16.5, 8)}M${at(4, 16)}L${at(16.5, 16)}`

const Shape = ({ paint }: { paint: string }) => (
  <>
    <path d={RIM} fill={paint} fillRule="evenodd" stroke={paint} strokeWidth=".9" strokeLinejoin="round" />
    <path d={SPOKES} fill="none" stroke={paint} strokeWidth="4.4" />
    <circle cx="32" cy="32" r="6.5" fill={paint} />
  </>
)

/** The sign of Settings: a gear of polished steel. It brings its own colours, so a copy of it needs nothing from the first one. */
export function SteelGear() {
  const steel = useId()
  return (
    <g>
      <linearGradient id={steel} gradientUnits="userSpaceOnUse" x1="14" y1="8" x2="50" y2="56">
        <stop stopColor="#fff" /><stop offset=".333" stopColor="#b9c3cd" /><stop offset=".667" stopColor="#f6f8fa" /><stop offset="1" stopColor="#8f9ba7" />
      </linearGradient>
      <g transform="translate(0 1.6)" opacity=".38"><Shape paint="#000" /></g>
      <Shape paint={`url(#${steel})`} />
      <circle cx="32" cy="32" r="15.4" fill="none" stroke="#00000030" strokeWidth=".8" />
      <circle cx="32" cy="32" r="3" fill="#2a313a" /><circle cx="32" cy="32" r="1.3" fill="#8fd3ff" />
    </g>
  )
}

/** The dark tile below it, with light on its upper edge. */
export function GraphiteTile() {
  const id = useId()
  return (
    <g>
      <linearGradient id={`${id}tile`} x2="0" y2="1"><stop stopColor="#4d5762" /><stop offset="1" stopColor="#1f252c" /></linearGradient>
      <linearGradient id={`${id}edge`} x2="0" y2="1"><stop stopColor="#fff" stopOpacity=".44" /><stop offset="1" stopColor="#fff" stopOpacity=".03" /></linearGradient>
      <rect x="3" y="3" width="58" height="58" rx="14" fill={`url(#${id}tile)`} />
      <rect x="3.6" y="3.6" width="56.8" height="56.8" rx="13.4" fill="none" stroke={`url(#${id}edge)`} strokeWidth="1.2" />
    </g>
  )
}
