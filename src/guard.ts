/** Asks before a change that can do harm. The button only works after ten seconds, and then comes the password of root. */
import { create } from 'zustand'
import { toSshError } from './backend'
import { askForAdmin, tell, useApp } from './store'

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

/** Says why something did not work. Stays quiet if the user stopped it. */
export function refused(e: unknown, before = '') {
  const error = toSshError(e)
  if (error.kind !== 'stopped') tell({ bad: true, text: before + error.message })
}
