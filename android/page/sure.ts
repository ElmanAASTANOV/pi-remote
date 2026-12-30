/** Turning off what matters is hard on purpose: it says what stops, waits ten seconds, and what cuts you off takes a long press too. */
import { create } from 'zustand'
import { useApp } from '../../src/store'
import type { IconName } from '../../src/ui/icons'
import { buzz } from './buzz'

export interface Cost { icon: IconName; title: string; note?: string | undefined }
export interface Grave {
  icon: IconName
  title: string
  costs: Cost[]
  /** What still helps afterwards. */
  helps?: { title: string; note: string } | undefined
  /** The large button that leaves all as it is. */
  keep: string
  button: string
  /** You may lose the device by this, so the button wants a long press after the wait. */
  hold?: boolean
}
interface Asked extends Grave { answer: (yes: boolean) => void }
export const useSure = create<{ asked: Asked | null }>(() => ({ asked: null }))

// Nobody should agree to a change for a device that is no longer open.
useApp.subscribe((now, before) => { if (now.device !== before.device) useSure.getState().asked?.answer(false) })

export function sure(grave: Grave): Promise<boolean> {
  useSure.getState().asked?.answer(false)
  buzz([10, 60, 10])
  return new Promise((done) => useSure.setState({ asked: { ...grave, answer: (yes) => { useSure.setState({ asked: null }); done(yes) } } }))
}
