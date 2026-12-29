/** Which file on a device holds the tasks. This Mac remembers it for each user of each device, unless it is the usual one. */
import { create } from 'zustand'
import { isWithin, joinPath } from './files'

const KEY = 'tasksPlace'

function load(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}
  } catch {
    return {}
  }
}

export const useTaskPlaces = create<{ all: Record<string, string> }>(() => ({ all: load() }))

export const boardOf = (device: string, as: string | null) => `${device}/${as ?? ''}`
export const usualPlace = (home: string) => joinPath(home, 'Tasks.md')

/** Null goes back to the usual place. */
export function savePlace(board: string, path: string | null) {
  const { [board]: _, ...all } = useTaskPlaces.getState().all
  if (path) all[board] = path
  useTaskPlaces.setState({ all })
  localStorage.setItem(KEY, JSON.stringify(all))
}

/** The tasks stay with their file after it, or a folder above it, gets a new name or place. */
export function tasksRenamed(device: string, as: string | null, home: string | null, from: string, to: string) {
  const { all } = useTaskPlaces.getState()
  const mine = boardOf(device, as)
  for (const [board, path] of Object.entries(home && !all[mine] ? { ...all, [mine]: usualPlace(home) } : all)) {
    if (!board.startsWith(`${device}/`) || !isWithin(path, from)) continue
    const now = to + path.slice(from.length)
    savePlace(board, board === mine && home && now === usualPlace(home) ? null : now)
  }
}
