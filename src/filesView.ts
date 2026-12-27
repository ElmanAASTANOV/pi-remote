/** How Files windows show what they hold. This Mac remembers it. */
import { useState } from 'react'
import { create } from 'zustand'
import type { GroupKey, Sort } from './arrange'

export type View = 'icons' | 'list' | 'columns' | 'gallery'
/** Each window may differ in these. A new one starts as the last one was left. */
export interface Own { view: View; sort: Sort; group: GroupKey }
/** The same in all windows, and on the desktop as far as it applies. */
interface Shared { hidden: boolean; foldersFirst: boolean; details: boolean; iconSize: number }

const KEY = 'filesView'
const START: Own & Shared = { view: 'icons', sort: { key: 'name', down: false }, group: 'none', hidden: false, foldersFirst: true, details: true, iconSize: 64 }

function load(): Own & Shared {
  try {
    return { ...START, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    return START
  }
}

export const useFilesView = create<Own & Shared>(load)
useFilesView.subscribe((s) => localStorage.setItem(KEY, JSON.stringify(s)))

export const showHidden = (hidden: boolean) => useFilesView.setState({ hidden })
export const flipHidden = () => showHidden(!useFilesView.getState().hidden)

export function useOwnView(): [Own, (part: Partial<Own>) => void] {
  const [own, setOwn] = useState<Own>(() => {
    const { view, sort, group } = useFilesView.getState()
    return { view, sort, group }
  })
  return [own, (part) => {
    setOwn((o) => ({ ...o, ...part }))
    useFilesView.setState(part)
  }]
}
