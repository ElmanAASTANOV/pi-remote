/** A made-up processor for the demo. See ?speed in demo.ts. */
import type { Backend, Speed, SshError, Target } from './backend'

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

export function demoSpeed(allowed: () => boolean, restart: () => string): { answers: Pick<Backend, 'speed' | 'trySpeed' | 'testSpeed' | 'settleSpeed'>; started: () => void } {
  const how = new URLSearchParams(location.search).get('speed')
  let percent = 0
  let trial: number | null = null
  let next: number | null = null
  let now = 1000
  const obstacle = how === 'hot' ? 'The chip is at 74 °C, too warm for more speed. Let it cool down, or give it a heatsink.' : how === 'hand' ? 'Somebody set the speed by hand in config.txt (arm_freq=1200). The app leaves that alone.' : null
  const may = async (on: Target) => {
    await wait(400)
    if (on.as && !allowed()) throw { kind: 'needsPassword', message: 'The device asks for your password first' } satisfies SshError
  }
  return {
    started: () => { now = 1000 + 10 * (next ?? percent); next = null },
    answers: {
      speed: async () => { await wait(300); return { normal: 1000, now, percent, trial, heat: how === 'hot' ? 74 : 45, mostPercent: 5, obstacle } satisfies Speed },
      trySpeed: async (on, to) => {
        await may(on)
        trial = to
        next = how === 'hangs' ? null : to
        return restart()
      },
      testSpeed: async (on) => { await may(on); await wait(20_000); return { heat: 61.4, problem: how === 'fails' ? 'The chip made a mistake in its sums at this speed.' : null } },
      settleSpeed: async (on, what) => {
        await may(on)
        if (what === 'keep') percent = trial!
        if (what === 'normal') percent = 0
        trial = null
      },
    },
  }
}
