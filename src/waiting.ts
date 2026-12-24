/** Keeps track of what the device was asked and has not answered yet, so the screen can always say what it waits for. */
import { create } from 'zustand'

export interface Wait { id: number; what: string; since: number }

export const useWaiting = create<{ waits: Wait[]; answers: number[] }>(() => ({ waits: [], answers: [] }))
const { getState: get, setState: set } = useWaiting

let next = 1

/** `short` marks questions the device answers at once, so the time they take is the time the line takes. */
export async function track<T>(what: string, short: boolean, work: Promise<T>): Promise<T> {
  const id = next++
  const since = performance.now()
  set((s) => ({ waits: [...s.waits, { id, what, since }] }))
  try {
    const result = await work
    if (short) set((s) => ({ answers: [...s.answers, performance.now() - since].slice(-9) }))
    return result
  } finally {
    set((s) => ({ waits: s.waits.filter((w) => w.id !== id) }))
  }
}

/** The usual time for one answer, in ms. Null until we know. The middle one, so a single slow answer changes little. */
export const usualTime = (answers: number[]) => (answers.length ? answers.toSorted((a, b) => a - b)[answers.length >> 1]! : null)

export const forgetAnswers = () => set({ answers: get().answers.slice(0, 0) })
