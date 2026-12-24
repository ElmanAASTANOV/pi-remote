import { expect, test } from 'vitest'
import { maskOf, readAddress, sizeOf } from './address'

test('turns masks into sizes and back', () => {
  expect([8, 20, 24, 30, 32].map(maskOf)).toEqual(['255.0.0.0', '255.255.240.0', '255.255.255.0', '255.255.255.252', '255.255.255.255'])
  expect(['255.255.240.0', '24', '/16', ' 255.255.255.0 ', '255.0.255.0', '33', '0', ''].map(sizeOf)).toEqual([20, 24, 16, 24, null, null, null, null])
})

const typed = { address: '192.168.1.50', mask: '255.255.255.0', router: '192.168.1.1', dns: '' }

test('takes a good address, and asks the router for names if no DNS server is given', () => {
  expect(readAddress(typed)).toEqual({ address: '192.168.1.50/24', router: '192.168.1.1', dns: ['192.168.1.1'] })
  expect(readAddress({ ...typed, dns: '1.1.1.1, 9.9.9.9' })).toMatchObject({ dns: ['1.1.1.1', '9.9.9.9'] })
  expect(readAddress({ address: '10.200.3.4', mask: '8', router: '10.0.0.1', dns: '' })).toMatchObject({ address: '10.200.3.4/8' })
})

test.each([
  [{ address: '192.168.1' }, 'such as'], [{ address: '192.168.1.256' }, 'such as'], [{ mask: '255.0.255.0' }, 'mask'], [{ router: '' }, 'router'],
  [{ router: '192.168.1.50' }, 'another address'], [{ router: '192.168.2.1' }, 'same network'], [{ address: '192.168.1.255' }, 'kept for'], [{ address: '192.168.1.0' }, 'kept for'], [{ dns: 'google' }, '"google"'],
])('refuses %o', (part, words) => expect(readAddress({ ...typed, ...part })).toContain(words))
