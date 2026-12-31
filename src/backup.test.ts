import { describe, expect, it, vi } from 'vitest'
import type { BackupPlan, BackupRun } from './backend'

for (const name of ['localStorage', 'sessionStorage']) vi.stubGlobal(name, { getItem: () => null, setItem: () => {}, removeItem: () => {} })
vi.stubGlobal('document', { documentElement: { style: { setProperty() {} } } })
const { cleanPath, DAY, extras, flip, folderProblem, holds, isDue, PARTS } = await import('./backup')

const plan: BackupPlan = { to: null, folders: ['/home', '/root', '/etc', '/var/www'], leaveOut: [], daily: true, days: 7, weeks: 4 }
const run = { at: 1000 } as BackupRun

describe('backups', () => {
  it('turns a whole part on and off and leaves the rest alone', () => {
    const [home, system] = PARTS
    expect(holds(plan, home)).toBe(true)
    const without = flip(plan, home)
    expect(without.folders).toEqual(['/etc', '/var/www'])
    expect(flip(without, home).folders).toEqual(['/etc', '/var/www', '/home', '/root'])
    expect(holds(flip(plan, system), system)).toBe(false)
    expect(extras(plan)).toEqual(['/var/www'])
    // Half a part counts as off, and one click makes it whole.
    expect(flip({ ...plan, folders: ['/home'] }, home).folders).toEqual(['/home', '/root'])
  })
  it('takes only folders that can come back', () => {
    for (const bad of ['www', '/', '/proc/1', '/sys', '/tmp/x', '/home/../etc', '/var/www']) expect(folderProblem(bad, plan.folders)).toBeTruthy()
    for (const good of ['/var/lib/docker', '/system', '/home/pi/.config']) expect(folderProblem(good, plan.folders)).toBeNull()
    expect([' /var//www/ ', '/'].map(cleanPath)).toEqual(['/var/www', '/'])
  })
  it('is due a day after the last one, and never before the first', () => {
    expect(isDue({ plan, runs: [run] }, 1000 + DAY)).toBe(true)
    expect(isDue({ plan, runs: [run] }, 999 + DAY)).toBe(false)
    expect(isDue({ plan, runs: [] }, 1000 + DAY)).toBe(false)
    expect(isDue({ plan: { ...plan, daily: false }, runs: [run] }, 1000 + 9 * DAY)).toBe(false)
  })
})
