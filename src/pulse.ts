/** The small reading of the device every few seconds. Whoever wants to know shares one, however many there are. */
import { backend, newWatch, toSshError } from './backend'
import { observe, type Observed } from './probe/monitor'

const EVERY = 5
const TRY_AGAIN = 15_000
/** Enough to know if the processor was busy for long. */
const KEEP = 20

const running = new Map<string, { hear: Set<(now: Observed) => void>; last: Observed | null; stop: () => void }>()

/** Tells about the device until the function it gives back is called. */
export function followPulse(device: string, hear: (now: Observed) => void): () => void {
  const one = running.get(device) ?? start(device)
  one.hear.add(hear)
  if (one.last) hear(one.last)
  return () => {
    if (!one.hear.delete(hear) || one.hear.size) return
    one.stop()
    running.delete(device)
  }
}

function start(device: string) {
  let over = false
  let watch = 0
  let retry: ReturnType<typeof setTimeout> | undefined
  const one = {
    hear: new Set<(now: Observed) => void>(),
    last: null as Observed | null,
    stop() {
      over = true
      clearTimeout(retry)
      backend.stopWatch(watch)
    },
  }
  running.set(device, one)
  const run = () => {
    let text = ''
    let seen: Observed | null = null
    const mine = (watch = newWatch())
    backend.watchTool({ id: device, as: null }, mine, 'pulse', [String(EVERY)], (more) => {
      if (over) return backend.stopWatch(mine) // it may have been too early the first time
      text += more
      const ends = text.lastIndexOf('@end\n')
      if (ends < 0) return
      for (const reading of text.slice(0, ends).split('@end\n')) {
        const now = observe(seen, reading)
        seen = { ...now, samples: now.samples.slice(-KEEP) }
      }
      text = text.slice(ends + 5)
      one.last = seen
      one.hear.forEach((hear) => hear(seen!))
    }).catch((e) => {
      if (!over && toSshError(e).kind !== 'stopped') retry = setTimeout(run, TRY_AGAIN)
    })
  }
  run()
  return one
}
