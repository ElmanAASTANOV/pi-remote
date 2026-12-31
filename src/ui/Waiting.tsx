import { useEffect, useState } from 'react'
import { digits, say } from '../language'
import { usualTime, useWaiting } from '../waiting'

/** Answers that come sooner than this need no sign. */
const SOON = 300

/** Says in the menu bar what the device was asked and has not answered yet, and how fast the line is. */
export function Waiting() {
  const { waits, answers } = useWaiting()
  const [now, setNow] = useState(() => performance.now())
  const first = waits[0]
  useEffect(() => {
    if (!first) return
    setNow(performance.now())
    const timer = setInterval(() => setNow(performance.now()), 200)
    return () => clearInterval(timer)
  }, [first?.id])

  const usual = usualTime(answers)
  const speed = usual === null ? undefined : say('waiting.usually', { time: usual < 1000 ? `${Math.max(1, Math.round(usual))} ms` : `${digits(usual / 1000, 1)} s` })
  const waited = first ? now - first.since : 0
  if (!first || waited < SOON) {
    // Only worth a place in the bar when it is slow enough to notice.
    return usual !== null && usual >= 150 ? <span className="line-speed" title={speed}>{usual < 1000 ? `${Math.round(usual / 10) * 10} ms` : `${digits(usual / 1000, 1)} s`}</span> : null
  }
  const seconds = Math.floor(waited / 1000)
  const what = waits.length > 1 ? say('waiting.andMore', { what: first.what, n: waits.length - 1 }) : first.what
  return (
    <span className={seconds >= 8 ? 'waiting-sign long' : 'waiting-sign'} role="status" title={[...waits.map((w) => w.what), speed].filter(Boolean).join('\n')}>
      <span className="spinner" />
      <span>{seconds >= 3 ? say('waiting.seconds', { what, seconds }) : say('waiting.dots', { what })}</span>
    </span>
  )
}
