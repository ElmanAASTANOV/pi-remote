import { expect, test } from 'vitest'
import { entryOf, faceOf, knocksOf, portProblem, readSsh, strengthOf } from './ssh'

const PRINT = 'SHA256:+DiY3wvvV6TuJJhbpZisF/zLDA0zPMSvHdkr4UvCOqU'
const TEXT = `@state
me=pi
from=192.168.1.5
active=active
boot=enabled
socket=inactive
@file /etc/ssh/sshd_config
Include /etc/ssh/sshd_config.d/*.conf
PasswordAuthentication yes
UsePAM yes
Match User guest
    PermitRootLogin yes
@file /etc/ssh/sshd_config.d/00-pi-remote.conf
Port 2200
PasswordAuthentication no
@hidden /etc/ssh/sshd_config.d/50-cloud-init.conf
@people
user root no 
user pi yes P
256 ${PRINT} me@my mac (ED25519)
3072 SHA256:HGJV2K3wd9YSPd5JFxwvBEBrtGs4oZX7z3NBc7b7Cvk no comment (RSA)
user anna no 
@signins
1798361332.163956 pi sshd-session[135650]: Accepted publickey for pi from 192.168.1.5 port 57226 ssh2: ED25519 ${PRINT}
1798361340.100000 pi sshd[9]: Invalid user admin from 45.1.2.3 port 999
1798361340.900000 pi sshd[9]: Failed password for invalid user admin from 45.1.2.3 port 999 ssh2
1798361350.000000 pi sshd[9]: Failed password for root from 45.1.2.3 port 1000 ssh2
1798361360.000000 pi sshd[9]: Connection closed by authenticating user pi 10.0.0.2 port 55 [preauth]
`

test('reads how SSH is set up', () => {
  const f = readSsh(TEXT)
  expect(f).toMatchObject({ on: true, boots: true, bySocket: false, from: '192.168.1.5', port: 2200, passwords: false, root: 'key', hidden: ['/etc/ssh/sshd_config.d/50-cloud-init.conf'] })
  expect(f.keys).toEqual([{ print: PRINT, bits: 256, kind: 'ED25519', name: 'me@my mac' }, { print: 'SHA256:HGJV2K3wd9YSPd5JFxwvBEBrtGs4oZX7z3NBc7b7Cvk', bits: 3072, kind: 'RSA', name: '' }])
  expect(f.signIns[0]).toMatchObject({ ok: true, user: 'pi', how: 'publickey', print: PRINT })
  expect(knocksOf(f.signIns)).toEqual([{ from: '45.1.2.3', tries: 2, names: ['admin', 'root'], last: 1798361350000 }, { from: '10.0.0.2', tries: 1, names: ['pi'], last: 1798361360000 }])
  expect(strengthOf(f, true)).toBe(3)
})

test('believes sshd more than the files', () => {
  const f = readSsh(`${TEXT}@effective\nport 22\npermitrootlogin yes\npasswordauthentication yes\n`)
  expect(f).toMatchObject({ port: 22, passwords: true, root: 'yes', hidden: [] })
  expect(strengthOf(f, false)).toBe(0)
  expect(['ef cs1', 'lowdelay throughput', 'cs0 cs0', 'none'].map((v) => readSsh(`@state\n@effective\nipqos ${v}\n`).marks)).toEqual([true, true, false, false])
  expect(readSsh('@state\n').marks).toBe(true)
  expect(readSsh('@state\nactive=inactive\nboot=disabled\n')).toMatchObject({ on: false, boots: false, port: 22, passwords: true, root: 'key', keys: [] })
})

test('checks a port and draws a key', () => {
  expect(['', '0', '70000', '2x', '22', '80', '900', '2222', '65535'].map((p) => portProblem(p, 22) === null)).toEqual([false, false, false, false, false, false, false, true, true])
  expect(portProblem('22', 2222)).toBeNull()
  const { cells, hue } = faceOf(PRINT)
  expect(cells).toHaveLength(25)
  expect(cells.slice(0, 5)).toEqual(cells.slice(0, 5).toReversed())
  expect(hue).toBeLessThan(361)
})

test('knows who may sign in, and with what', () => {
  const who = (name: string, groups: string[] = [], canSignIn = true) => ({ name, groups, canSignIn })
  const all = (more: string) => readSsh(`@state\nme=pi\n@effective\npermitrootlogin without-password\npasswordauthentication yes\n${more}@people\nuser root yes L\n256 ${PRINT} x (ED25519)\nuser pi yes P\nuser anna yes P\n256 ${PRINT} x (ED25519)\nuser bob yes L\nuser eve yes NP\n`)
  const f = all('')
  expect(['root', 'pi', 'anna', 'bob', 'eve'].map((n) => { const e = entryOf(f, who(n)); return [e.open, e.key, e.password] })).toEqual([[true, true, false], [true, false, true], [true, true, true], [true, false, false], [true, false, false]])
  expect(entryOf(f, who('ftp', [], false)).open).toBe(false)
  const open = (more: string, name: string, groups?: string[]) => entryOf(all(more), who(name, groups)).open
  expect([open('denyusers anna\ndenyusers bob\n', 'anna'), open('denyusers anna\n', 'annabel'), open('denyusers an*\n', 'annabel')]).toEqual([false, true, false])
  expect([open('allowusers pi@10.0.0.1\nallowusers bob\n', 'pi'), open('allowusers pi\n', 'anna'), open('allowgroups ssh\n', 'anna', ['ssh']), open('allowgroups ssh\n', 'anna'), open('denygroups kids\n', 'anna', ['kids'])]).toEqual([true, false, true, false, false])
  // From the files, as somebody who is not root.
  const mine = readSsh(TEXT.replace('Port 2200', 'Port 2200\nDenyUsers anna\nDenyUsers bob eve'))
  expect(['anna', 'bob', 'eve', 'pi'].map((n) => entryOf(mine, who(n)).open)).toEqual([false, false, false, true])
  expect(entryOf(mine, who('anna')).known).toBe(false)
})
