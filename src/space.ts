/** Measures what fills a disk of the device. That takes a while, so the result is kept until you leave the device. */
import { create } from 'zustand'
import { backend, toSshError } from './backend'
import { readSpace, type Space } from './probe/space'
import { onDevice, useApp } from './store'

export interface Measured {
  space: Space | null
  busy: boolean
  /** True when folders of other users could not be counted. */
  partial: boolean
  problem: string | null
}

export const useSpace = create<Record<string, Measured>>(() => ({}))
const { getState: get, setState: set } = useSpace

useApp.subscribe((now, before) => {
  if (now.device !== before.device) set({}, true)
})

/** With `insist`, asks for the password if the device wants one. Otherwise it counts what this user may see. */
export async function measure(mount: string, used: number, insist = false) {
  const { device, info } = useApp.getState()
  if (!device || get()[mount]?.busy) return
  const put = (part: Partial<Measured>) => useApp.getState().device === device && set((s) => ({ [mount]: { ...(s[mount] ?? { space: null, busy: false, partial: false, problem: null }), ...part } }))
  put({ busy: true, problem: null })
  const all = info?.user === 'root' ? null : 'root'
  let partial = false
  try {
    const text = insist
      ? await onDevice(all, (on) => backend.space(on, mount))
      : await backend.space({ id: device.id, as: all }, mount).catch((e) => {
          if (!['needsPassword', 'wrongPassword', 'noAdmin'].includes(toSshError(e).kind)) throw e
          partial = true
          return backend.space({ id: device.id, as: null }, mount)
        })
    put({ space: readSpace(text, used), partial })
  } catch (e) {
    const { kind, message } = toSshError(e)
    if (kind !== 'stopped') put({ problem: message })
  }
  put({ busy: false })
}
