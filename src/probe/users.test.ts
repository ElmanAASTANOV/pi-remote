import { expect, test } from 'vitest'
import { nameProblem, readPeople, suggestName } from './users'

const text = `me:pi
admin:me
tool:useradd
user:root:0:/root:/bin/bash:root:root
user:pi:1000:/home/pi:/bin/bash:pi video:,,,
user:zoe:1002:/home/zoe:/bin/bash:zoe sudo:Zoe Ray,Room 1,,
user:backup2:1003:/srv/backup:/usr/sbin/nologin:backup2:
in:zoe
runs:pi:7
runs:root:41
`

test('reads who has an account', () => {
  const people = readPeople(text)
  expect(people).toMatchObject({ me: 'pi', canChange: true })
  expect(people.all.map((p) => p.name)).toEqual(['pi', 'backup2', 'zoe', 'root'])
  expect(people.all[0]).toEqual({ name: 'pi', about: '', id: 1000, home: '/home/pi', canSignIn: true, admin: true, groups: ['pi', 'video'], signedIn: true, programs: 7 })
  expect(people.all[1]).toMatchObject({ canSignIn: false, admin: false, signedIn: false, programs: 0 })
  expect(people.all[2]).toMatchObject({ about: 'Zoe Ray', admin: true, signedIn: true })
  expect(readPeople('')).toEqual({ me: '', canChange: false, all: [] })
})

test('checks and suggests user names', () => {
  const people = readPeople(text)
  expect([nameProblem('zoe', people), nameProblem('New', people), nameProblem('1a', people), nameProblem('', people)].map((p) => p !== null)).toEqual([true, true, true, true])
  expect(nameProblem('new-one_2', people)).toBeNull()
  expect(['Anna Weiß', 'Zoë', '  Max  ', '3 Kings', ''].map(suggestName)).toEqual(['anna', 'zoe', 'max', '', ''])
})
