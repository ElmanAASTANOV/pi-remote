import { expect, test } from 'vitest'
import { moodOf, readHealth, tooHot } from './health'

const disk = (name: string, answer: object | string) => `@disk ${name} 42\n${typeof answer === 'string' ? answer : JSON.stringify(answer, null, 2)}\n`
const sata = (raw: Record<number, number>, passed = true) => ({ smart_status: { passed }, temperature: { current: 34 }, power_on_time: { hours: 1200 }, ata_smart_attributes: { table: Object.entries(raw).map(([id, value]) => ({ id: Number(id), raw: { value } })) } })

test('reads what disks say about their health', () => {
  const all = readHealth([
    disk('sda', sata({ 5: 0, 197: 0 })), disk('sdb', sata({ 5: 8, 197: 2 })), disk('sdc', sata({}, false)),
    disk('sdd', 'Unknown USB bridge'), disk('sde', { smartctl: { messages: [{ string: 'Device is in STANDBY mode, exit(2)' }] } }),
    disk('nvme0n1', { smart_status: { passed: true }, nvme_smart_health_information_log: { critical_warning: 0, percentage_used: 93, media_errors: 0 }, temperature: { current: 48 } }),
    disk('nvme1n1', { smart_status: { passed: true }, nvme_smart_health_information_log: { critical_warning: 2, percentage_used: 3 } }),
    disk('nvme2n1', { smart_status: { passed: true }, nvme_smart_health_information_log: { critical_warning: 4, percentage_used: 3 } }),
  ].join(''))
  expect(all.sda).toEqual({ id: '42', passed: true, heat: 34, hours: 1200, worn: null, bad: 0, asleep: false })
  expect(all.sde).toMatchObject({ passed: null, asleep: true })
  expect(Object.fromEntries(Object.entries(all).map(([name, h]) => [name, moodOf(h, null)]))).toEqual({
    sda: 'good', sdb: 'aging', sdc: 'failing', sdd: null, sde: null, nvme0n1: 'aging', nvme1n1: 'good', nvme2n1: 'failing',
  })
  expect(readHealth('')).toEqual({})
})

test('takes the word of a memory card, and knows nothing about others', () => {
  expect(moodOf(undefined, null)).toBe(null)
  expect(moodOf(undefined, { part: 0.1, ending: false })).toBe('good')
  expect(moodOf(undefined, { part: 1, ending: false })).toBe('aging')
  expect(moodOf(undefined, { part: null, ending: true })).toBe('failing')
  expect([tooHot(56, 'hdd'), tooHot(56, 'ssd'), tooHot(71, 'nvme')]).toEqual([true, false, true])
})
