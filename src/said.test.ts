import { expect, test } from 'vitest'
import { say } from './language'
import { heard } from './said'

const said = (name: string, values = '') => `\x0e${name}${values}\x0f`

test('a name with values becomes a sentence, also inside of another text', () => {
  expect(heard(said('said.nameTooLong'))).toBe(say('said.nameTooLong'))
  expect(heard(said('said.usesPort', '\x1fby=a=b\x1fport=80') + '\n')).toBe(`${say('said.usesPort', { by: 'a=b', port: '80' })}\n`)
  expect(heard(said('said.partsForAnotherSystem', '\x1fn=1\x1fparts=x\x1fchip=ARM'))).toBe(say('said.partsForAnotherSystem', { n: 1, parts: 'x', chip: 'ARM' }))
})

test('a value may be a sentence, and an empty one leaves no space behind', () => {
  expect(heard(said('said.buildItFor', `\x1fwhat=${said('said.programForMac')}\x1ftarget=ARM`))).toBe(say('said.buildItFor', { what: say('said.programForMac'), target: 'ARM' }))
  expect(heard(said('said.didNotWork', '\x1fsays='))).toBe(say('said.didNotWork', { says: '' }).trim())
})

test('answers of any shape are heard, and everything else stays', () => {
  const bytes = new ArrayBuffer(2)
  expect(heard({ kind: 'other', message: said('said.nameTooLong'), list: [{ why: said('said.enterName') }, null, 3], bytes })).toEqual({ kind: 'other', message: say('said.nameTooLong'), list: [{ why: say('said.enterName') }, null, 3], bytes })
  expect(heard('a \x0e of a file, \x0esaid.nothing\x0f')).toBe('a \x0e of a file, \x0esaid.nothing\x0f')
})

test('the app finds the port in this sentence', () => {
  expect(/\bport (\d+)/i.exec(heard(said('said.usesPort', '\x1fby=nginx\x1fport=80')))?.[1]).toBe('80')
})
