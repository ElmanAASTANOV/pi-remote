/** The files you opened last. This phone keeps them, for each device, so the device is not asked. */
import { create } from 'zustand'
import { say } from '../../src/language'
import { parentOf } from '../../src/files'
import { readFolder } from '../../src/folders'
import { toSshError } from '../../src/backend'
import { fileName, tell, useApp } from '../../src/store'
import { open } from './nav'

export interface Opened { path: string; as: string | null; at: number }
const KEY = 'lately'
const MOST = 5
export const useLately = create<Record<string, Opened[]>>(() => JSON.parse(localStorage.getItem(KEY) ?? '{}'))
useLately.subscribe((s) => localStorage.setItem(KEY, JSON.stringify(s)))

const change = (to: (old: Opened[]) => Opened[]) => {
  const id = useApp.getState().device?.id
  if (id) useLately.setState((s) => ({ [id]: to(s[id] ?? []).slice(0, MOST) }))
}
export const remember = (path: string, as: string | null) => change((old) => [{ path, as, at: Date.now() }, ...old.filter((o) => o.path !== path)])

/** Its folder says whether it is still there, and what it is by now. */
export async function openAgain({ path, as }: Opened) {
  const folder = parentOf(path)
  try {
    const entry = (await readFolder(as, folder)).entries.find((e) => e.name === fileName(path))
    if (entry) return open({ is: 'file', folder, entry, as }, 'files')
    change((old) => old.filter((o) => o.path !== path))
    tell({ bad: true, text: say('lately.noLonger', { path: fileName(path), folder }) })
  } catch (e) {
    tell({ bad: true, text: say('lately.cantOpen', { path: fileName(path), message: toSshError(e).message }) })
  }
}
