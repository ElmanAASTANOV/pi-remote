/** Files on their way to another folder: you go there, then put them down. */
import { create } from 'zustand'
import type { How } from '../../src/actions'
import { useApp } from '../../src/store'
import { cutTo, open, useNav } from './nav'

export type As = string | null
export const useCarry = create<{ load: { how: How; folder: string; names: string[]; as: As } | null }>(() => ({ load: null }))
export const carry = (how: How, folder: string, names: string[], as: As) => useCarry.setState({ load: { how, folder, names, as } })
export const drop = () => useCarry.setState({ load: null })
useApp.subscribe((now, before) => now.device !== before.device && drop())

/** Back to a folder that is open below this one, or on into it. */
export function goInto(path: string, as: As) {
  const { stacks, app } = useNav.getState()
  const at = app === 'files' ? (stacks.files ?? []).findIndex((p) => p.is === 'folder' && p.path === path && p.as === as) : -1
  if (at >= 0) cutTo(at + 1)
  else open({ is: 'folder', path, as }, 'files')
}
