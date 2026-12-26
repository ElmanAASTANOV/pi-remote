/** The made-up device's clock for the demo. ?clock=wrong starts with one that runs 7 minutes late and is set by hand. */
import type { Backend, SshError, Target } from './backend'

const offset = (zone: string, at: number) => {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' }).formatToParts(at).find((p) => p.type === 'timeZoneName')!.value
  return /[+-]\d\d:\d\d/.exec(name)?.[0].replace(':', '') ?? '+0000'
}

export function demoTime(allowed: () => boolean): Pick<Backend, 'timeFacts' | 'setTimeZone' | 'setAutoTime' | 'setClock'> & { fresh: (text: string) => string } {
  const wrong = new URLSearchParams(location.search).get('clock') === 'wrong'
  let zone = 'Europe/Berlin'
  let auto = !wrong
  let off = wrong ? -7 * 60_000 : 0
  const now = () => Date.now() + off
  const wait = () => new Promise((done) => setTimeout(done, 300))
  async function may(on: Target) {
    await wait()
    if (on.as && !allowed()) throw { kind: 'needsPassword', message: 'The device asks for your password first' } satisfies SshError
  }
  return {
    /** Puts the present into the saved answer, and moves the times of its jobs along. */
    fresh: (text) => {
      const [, then] = /== clock\n(\d+)/.exec(text)!
      const by = Math.floor(now() / 1000) - Number(then)
      return text.replace(/(== clock\n).*/, `$1${Math.floor(now() / 1000)} ${offset(zone, now())}`).replace(/(== timezone\n).*/, `$1${zone}`)
        .replace(/("(?:next|last)": )(\d{16})/g, (_, name: string, at: string) => name + (Number(at) + by * 1e6))
    },
    timeFacts: async (_id, all) => {
      await wait()
      const more = all ? `CanNTP:yes\nNTP:${auto ? 'yes' : 'no'}\nNTPSynchronized:${auto ? 'yes' : 'no'}\n${[...Intl.supportedValuesOf('timeZone'), 'UTC'].map((z) => `tz:${z}\n`).join('')}` : ''
      return `${more}zone:${zone}\nnow:${(now() / 1000).toFixed(3)} ${offset(zone, now())}\n`
    },
    setTimeZone: async (on, to) => { await may(on); zone = to },
    setAutoTime: async (on, to) => { await may(on); auto = to; if (to) off = 0 },
    setClock: async (on, to) => {
      await may(on)
      const [sign, h, m] = [offset(zone, now())[0], offset(zone, now()).slice(1, 3), offset(zone, now()).slice(3)]
      off = to ? Date.parse(`${to.replace(' ', 'T')}${sign}${h}:${m}`) - Date.now() : 0
    },
  }
}
