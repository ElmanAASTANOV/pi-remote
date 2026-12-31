import { expect, test } from 'vitest'
import { addressesOf, cleanShare, readShares } from './shares'

const text = (samba: string, local = 'yes') => `@own Pi-Zero
@way 192.168.1.20
@local ${local}
@samba ${samba}
@ours
[Family photos]
path = /mnt/Photos/all = one
guest ok = no
valid users = pi anna
read only = no
force user = pi
root preexec = /usr/bin/mountpoint -q /mnt/Photos
root preexec close = yes
[Open]
path = /srv/open
guest ok = yes
read only = yes
@away
/mnt/Photos
@all
# Global parameters
[global]
	log file = /var/log/samba/log.%m

[homes]
	browseable = No

[print$]
	path = /var/lib/samba/printers

[family photos]
	path = /mnt/Photos/all = one

[Music]
	path = /srv/music
@end
`

test('tells the folders shared here from those made by hand', () => {
  const facts = readShares(text('on'))
  expect(facts).toMatchObject({ samba: 'on', host: 'pi-zero.local', others: [{ name: 'Music', folder: '/srv/music' }, ] })
  expect(facts.others).toHaveLength(1)
  expect(facts.ours).toEqual([
    { name: 'Family photos', folder: '/mnt/Photos/all = one', change: true, guests: false, people: ['pi', 'anna'], away: true },
    { name: 'Open', folder: '/srv/open', change: false, guests: true, people: [], away: false },
  ])
  expect(readShares('@own pi\n@way 192.168.1.20\n@local no\n@samba missing\n')).toEqual({ samba: 'missing', host: '192.168.1.20', ours: [], others: [] })
  expect(readShares('').samba).toBe('none')
})

test('writes the address as each system wants it', () => {
  expect(addressesOf('pi.local', 'Family photos')).toEqual({ mac: 'smb://pi.local/Family%20photos', windows: '\\\\pi.local\\Family photos' })
  expect(addressesOf('192.168.1.20', 'Music').windows).toBe('\\\\192.168.1.20\\Music')
})

test('leaves only signs in a name that all systems take', () => {
  expect(['Family photos', ' [global]', 'a/b\\c', 'Fotos für Əli', '..x. ', '%u', '***'].map(cleanShare)).toEqual(['Family photos', 'global-', 'a-b-c', 'Fotos für Əli', 'x', 'u', ''])
})
