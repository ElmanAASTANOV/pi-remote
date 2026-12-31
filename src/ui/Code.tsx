import { useMemo } from 'react'
import { encode } from 'uqr'
import { say } from '../language'

/** A picture for the camera of a phone. Always dark on white, as not every camera reads the other way round. */
export function Code({ text }: { text: string }) {
  const { size, path } = useMemo(() => {
    const { size, data } = encode(text, { ecc: 'M', border: 2 })
    return { size, path: data.map((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : '')).join('')).join('') }
  }, [text])
  return <svg className="ht-code" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={say('code.codeFor', { text })} shapeRendering="crispEdges"><path d={path} /></svg>
}
