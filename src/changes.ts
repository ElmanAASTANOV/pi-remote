/**
 * Changes to files that are on their way to a device that may be far away. The screen lays them over the last listing
 * it has, so you see them at once. A listing that was asked for after a change was done already has it.
 */
import type { Entry } from './backend'

export type Edit =
  | { kind: 'create'; entry: Entry }
  | { kind: 'remove'; names: string[] }
  | { kind: 'rename'; from: string; to: string }
  | { kind: 'mode'; name: string; mode: string }

export interface Change {
  id: number
  folder: string
  edit: Edit
  /** The full paths it is about. */
  paths: string[]
  /** When the device had done it, on the same count as `asked`. Null while it is on its way. */
  done: number | null
  /** Ends when the device has answered, with or without success. */
  settled: Promise<unknown>
}

const within = (path: string, folder: string) => path === folder || path.startsWith(folder === '/' ? '/' : `${folder}/`)

/** What has to finish before `path` can be used: a change to it, or to a folder above it. */
export const holdsUp = (c: Change, path: string) => c.done === null && c.paths.some((p) => within(path, p))
/** What has to finish before another change to `paths`. That is also so for changes to something inside them. */
export const clashes = (c: Change, paths: string[]) => c.done === null && c.paths.some((p) => paths.some((q) => within(p, q) || within(q, p)))

/** The entries as they will be, and the names that are still on their way. */
export function layOver(entries: Entry[], asked: number, changes: Change[]): { entries: Entry[]; waiting: ReadonlySet<string> } {
  const waiting = new Set<string>()
  let shown = entries
  for (const { edit, done } of changes) {
    if (done !== null && done < asked) continue
    const mark = (name: string) => done === null && waiting.add(name)
    if (edit.kind === 'create') {
      if (!shown.some((e) => e.name === edit.entry.name)) shown = [...shown, edit.entry]
      mark(edit.entry.name)
    } else if (edit.kind === 'remove') {
      const gone = new Set(edit.names)
      shown = shown.filter((e) => !gone.has(e.name))
    } else if (edit.kind === 'rename') {
      if (shown.some((e) => e.name === edit.from)) shown = shown.filter((e) => e.name !== edit.to).map((e) => (e.name === edit.from ? { ...e, name: edit.to } : e))
      mark(edit.to)
    } else {
      shown = shown.map((e) => (e.name === edit.name ? { ...e, mode: edit.mode } : e))
      mark(edit.name)
    }
  }
  return { entries: shown, waiting }
}
