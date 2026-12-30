/** Whether a name is free at home, asked while somebody types it. */
import { useEffect, useState } from 'react'
import { whoHas } from './names'

/** So many ms after the last letter, the Pi asks the network. */
const PAUSE = 600

export type Free = { is: 'nothing' | 'asking' | 'free' | 'unknown' } | { is: 'taken'; by: string }
/** Asks at home whether somebody has the name already. `mine` are addresses that may have it. */
export function useFree(name: string, skip: boolean, mine: (string | null)[] = []): Free {
  const [free, setFree] = useState<Free>({ is: 'nothing' })
  const own = mine.join()
  useEffect(() => {
    if (skip || !name) return setFree({ is: 'nothing' })
    let over = false
    setFree({ is: 'asking' })
    const timer = setTimeout(() => {
      whoHas(name).then((by) => !over && setFree(by && !own.split(',').includes(by) ? { is: 'taken', by } : { is: 'free' }), () => !over && setFree({ is: 'unknown' }))
    }, PAUSE)
    return () => {
      over = true
      clearTimeout(timer)
    }
  }, [name, skip, own])
  return free
}
