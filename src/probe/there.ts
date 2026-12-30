/** What a device has from the Store, as src-tauri/src/store.rs and probe.sh ask for it. */
import type { StoreApp, There } from '../apps'

const isApp = (a: Partial<StoreApp> | null): a is StoreApp => {
  const words = [a?.id, a?.name, a?.about, a?.version, a?.type, a?.icon]
  return words.every((w) => typeof w === 'string') && /^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$/.test(a!.id!) && /^[0-9a-f]{64}$/.test(a!.sum ?? '') && Array.isArray(a!.may)
}

export function readThere(text: string): There {
  const there: There = { machine: '', apps: [], programs: {} }
  for (const line of text.split('\n')) {
    const [, what, value] = /^@(\w+) (.*)/.exec(line) ?? []
    if (what === 'machine') there.machine = value!.trim()
    else if (what) there.programs[what] = value!.trim()
    else if (line.startsWith('{')) {
      try {
        const app = JSON.parse(line)
        if (isApp(app)) there.apps.push(app)
      } catch { /* a damaged one does not count */ }
    }
  }
  return there
}
