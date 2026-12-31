/** Asks before a change that can do harm. The button only works after ten seconds, and then comes the password of root. */
import { create } from 'zustand'
import { list, say, sentences } from './language'
import { toSshError } from './backend'
import { ask, askForAdmin, tell, useApp } from './store'

export const THINK = 10

export interface Danger {
  title: string
  /** What happens, one line each. */
  points: string[]
  /** What the button says. */
  button: string
  /** Has to be typed first, for what nobody can bring back. */
  type?: string
}

interface Asked extends Danger { answer: (yes: boolean) => void }
export const useGuard = create<{ asked: Asked | null }>(() => ({ asked: null }))

// Nobody should confirm a change for a device that is no longer open.
useApp.subscribe((now, before) => {
  if (now.device !== before.device) useGuard.getState().asked?.answer(false)
})

/** True once the user agreed and gave the password, if the device wants one. */
export async function guard(danger: Danger): Promise<boolean> {
  useGuard.getState().asked?.answer(false)
  const yes = await new Promise<boolean>((done) => {
    const answer = (y: boolean) => {
      useGuard.setState({ asked: null })
      done(y)
    }
    useGuard.setState({ asked: { ...danger, answer } })
  })
  return yes && askForAdmin()
}

/**
 * The one question before an app leaves the device, the same for each app from the Store. `text` says what stops and what
 * stays. `lost` is for apps with data of their own on the device: what goes too if the user wants that. Only this one asks
 * twice, since nobody can bring it back. `along` is an app that can't stay without this one, so both go.
 */
export function askToRemoveApp(app: string, text: string, go: (everything: boolean) => Promise<void>, lost?: string[], along?: string) {
  const name = along ? list([app, along]) : app
  ask({
    title: say('guard.removeFromDevice', { name }),
    text: sentences(along && say('guard.needsSoBoth', { along, app }), text, say(along ? 'guard.getThemAgain' : 'guard.getItAgain')),
    answers: [
      { label: along ? say('guard.removeBoth') : say('guard.remove'), is: 'harm', run: () => void askForAdmin().then((yes) => { if (yes) void go(false) }) },
      ...(lost ? [{ label: say(along ? 'guard.removeDeleteTheir' : 'guard.removeDeleteIts'), is: 'harm' as const, run: () => void guard({ title: say(along ? 'guard.removeAllTheir' : 'guard.removeAllIts', { name }), button: say('guard.deleteAll'), type: 'delete', points: lost }).then((yes) => { if (yes) void go(true) }) }] : []),
      { label: say('guard.cancel') },
    ],
  })
}

/** Says why something did not work. Stays quiet if the user stopped it. */
export function refused(e: unknown, before = '') {
  const error = toSshError(e)
  if (error.kind !== 'stopped') tell({ bad: true, text: sentences(before, error.message) })
}
