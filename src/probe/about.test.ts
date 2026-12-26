import { expect, test } from 'vitest'
import type { Device } from '../backend'
import { loadInWords, readKernel, sshCommand } from './about'

test('takes the kernel apart', () => {
  expect(readKernel('Linux 6.12.47+rpt-rpi-v8 aarch64')).toEqual({ system: 'Linux', version: '6.12.47', build: 'rpt-rpi-v8', chip: 'aarch64', bits: 64 })
  expect(readKernel('Linux 6.18.65+rpt-rpi-v6 armv6l')).toMatchObject({ version: '6.18.65', chip: 'armv6l', bits: 32 })
  expect(readKernel('Linux 6.8.0-45-generic x86_64')).toMatchObject({ version: '6.8.0', build: '45-generic', bits: 64 })
  expect(readKernel('Linux')).toBeNull()
  expect(readKernel('')).toBeNull()
})

test('says what a load means', () => {
  expect(loadInWords([0.12, 0.08, 0.05], 4)).toEqual({ now: 'Mostly idle', trend: 'even' })
  expect(loadInWords([1.4, 0.9, 0.3], 1)).toEqual({ now: 'Overloaded', trend: 'up' })
  expect(loadInWords([1.4, 2.2, 3.1], 4)).toEqual({ now: 'At work', trend: 'down' })
  expect(loadInWords([0.9], 1)).toEqual({ now: 'Busy', trend: 'even' })
})

test('writes the command that leads to the device', () => {
  const device: Device = { id: 'saved:1', name: 'Pi', target: 'pi-zero.local', user: 'pi', port: null, source: 'saved' }
  expect(sshCommand(device)).toBe('ssh pi@pi-zero.local')
  expect(sshCommand({ ...device, port: 2222 })).toBe('ssh -p 2222 pi@pi-zero.local')
  expect(sshCommand({ ...device, target: 'attic', user: null, address: '10.0.0.9', source: 'config' })).toBe('ssh -o HostName=10.0.0.9 attic')
})
