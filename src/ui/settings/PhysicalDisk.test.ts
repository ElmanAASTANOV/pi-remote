import { expect, test, vi } from 'vitest'
import type { Disk, Volume } from '../../probe/read'

vi.mock('../../store', () => ({ openApp: () => {} }))
const { piece, placeName, slices } = await import('./PhysicalDisk')

const disk = (parts: number[], size: number) => ({ name: 'sda', size, parts: parts.map((s, i) => ({ name: `sda${i + 1}`, label: null, size: s, type: 'ext4', mount: i ? null : '/' })) }) as unknown as Disk

test('gives each part a place on the ring by its size, and small ones enough to see', () => {
  const all = slices(disk([1, 600, 300], 1000), [{ source: '/dev/sda2', mount: '/x' } as Volume])
  expect(all.map((s) => s.part?.name ?? null)).toEqual(['sda1', 'sda2', 'sda3', null])
  expect(all.every((s) => s.to - s.from >= 16)).toBe(true)
  expect(all[1]!.to - all[1]!.from).toBeGreaterThan(all[2]!.to - all[2]!.from)
  expect(all.at(-1)!.to + 4).toBeCloseTo(360)
  expect(all.map((s) => s.volume?.mount)).toEqual([undefined, '/x', undefined, undefined])
  expect(slices(disk([], 500), [])).toMatchObject([{ part: null, size: 500 }])
  // Nearly all of it is divided, so the rest is not worth a part of its own.
  expect(slices(disk([995], 1000), [])).toHaveLength(1)
})

test('draws one part that goes all around', () => expect(piece(0, 360, 50, 100)).not.toMatch(/NaN/))
test('names places', () => expect(['/', '[SWAP]', '/boot/firmware', '/mnt/photos'].map(placeName)).toEqual(['System', 'Swap', 'Start files', 'photos']))
