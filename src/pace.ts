/** How often the pages read whose facts change seldom. The desktop and the phone keep to the same times. */
import { useEffect, useRef, useState } from 'react'
import { useApp } from './store'

/** Seconds between two readings. Some of them cost a small Pi a lot. */
export const SELDOM = [10, 30, 60, 300]
const USUAL = { units: 30, names: 60, jobs: 60, startup: 60, certs: 300 }
export type Seldom = keyof typeof USUAL

const placeOf = (page: Seldom) => `manager-every-${page}`
function savedPace(page: Seldom) {
  const saved = Number(localStorage.getItem(placeOf(page)))
  return SELDOM.includes(saved) ? saved : USUAL[page]
}

/** Tells whether this page can be seen at all. */
export function usePageVisible() {
  const [visible, setVisible] = useState(!document.hidden)
  useEffect(() => {
    const change = () => setVisible(!document.hidden)
    document.addEventListener('visibilitychange', change)
    return () => document.removeEventListener('visibilitychange', change)
  }, [])
  return visible
}

/** Reads now and then again every so often, as long as `seen` says that somebody can see it. */
export function useReadings(read: () => Promise<unknown>, every: number, seen: boolean) {
  const device = useApp((s) => s.device?.id)
  const [last, setLast] = useState<{ at: number; device: string | undefined }>({ at: 0, device })
  const [asked, setAsked] = useState(0)
  const [reading, setReading] = useState(false)
  const run = useRef(read)
  run.current = read
  const at = last.device === device ? last.at : 0
  const lastAt = useRef(at)
  lastAt.current = at
  const now = useRef(asked)
  useEffect(() => {
    if (!seen) return
    let over = false
    let timer: ReturnType<typeof setTimeout>
    // The next one waits for the answer, so a slow Pi never gets two at once.
    const again = () => {
      setReading(true)
      void run.current().finally(() => {
        if (over) return
        setReading(false)
        setLast({ at: Date.now(), device })
        timer = setTimeout(again, every * 1000)
      })
    }
    // Whoever only looks away for a moment gets the next reading when it is due, and not one more.
    const wait = now.current === asked ? Math.max(0, lastAt.current + every * 1000 - Date.now()) : 0
    now.current = asked
    timer = setTimeout(again, wait)
    return () => {
      over = true
      setReading(false)
      clearTimeout(timer)
    }
  }, [seen, every, device, asked])
  return { /** When the last one was done, 0 before the first. */ at, reading, /** Reads at once. */ again: () => setAsked((n) => n + 1) }
}

/** The same for one of the pages above, with the time that the user chose for it. */
export function useSeldom(page: Seldom, read: () => Promise<unknown>, seen: boolean) {
  const [every, setEvery] = useState(() => savedPace(page))
  const choose = (seconds: number) => {
    localStorage.setItem(placeOf(page), String(seconds))
    setEvery(seconds)
  }
  return { ...useReadings(read, every, seen), every, choose }
}
