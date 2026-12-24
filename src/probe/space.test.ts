import { expect, test } from 'vitest'
import { readSpace } from './space'

const mb = (n: number) => n * 1024
const text = [
  [mb(3000), '/usr'], [mb(2000), '/usr/lib'], [mb(400), '/usr/share'], [mb(900), '/var'], [mb(300), '/var/log'], [mb(290), '/var/log/journal'],
  [mb(500), '/var/lib'], [mb(480), '/var/lib/docker'], [mb(5000), '/home'], [mb(4900), '/home/pi'], [mb(4700), '/home/pi/my photos'], [mb(10), '/etc'], [mb(20), '/strange'], [mb(9000), '/'],
].map(([kb, path]) => `${kb}\t${path}`).join('\n')
const MB = 1024 * 1024

test('sorts folders into what people know', () => {
  const { shares, folders } = readSpace(text, 9500 * MB)
  expect(shares.map((s) => [s.id, s.bytes / MB])).toEqual([['system', 3010], ['homes', 5000], ['data', 600], ['logs', 300], ['rest', 590]])
  // The folder that really holds it, not the ones above it.
  expect(folders.slice(0, 4).map((f) => f.path)).toEqual(['/home/pi/my photos', '/usr/lib', '/var/lib/docker', '/var/log/journal'])
  expect(folders.some((f) => f.path === '/home')).toBe(false)
})

test('says little when the device says nothing', () => {
  expect(readSpace('', 5 * MB)).toEqual({ shares: [{ id: 'rest', name: 'Other', about: expect.any(String), bytes: 5 * MB }], folders: [] })
})
