import { expect, test } from 'vitest'
import { cleanLabel, growsInto, readDiskFacts } from './disks'

const GB = 2 * 1024 * 1024
const text = (sda: string, places: string) => `@disks
{"blockdevices": [
 {"name":"mmcblk0","size":32000000000,"type":"disk","fstype":null,"pttype":"dos","ro":false,"rm":false,"tran":null,"children":[
  {"name":"mmcblk0p1","size":536870912,"type":"part","fstype":"vfat","mountpoint":"/boot/firmware","label":"bootfs","uuid":"AAAA-1111"},
  {"name":"mmcblk0p2","size":16000000000,"type":"part","fstype":"ext4","mountpoint":"/","label":"rootfs","uuid":"u-2"}]},
 ${sda}]}
@places
loop9 0 0 0 1
mmcblk0 0 ${30 * GB} 0 111
mmcblk0p1 8192 ${GB / 2} 1 112
mmcblk0p2 ${GB / 2 + 8192} ${15 * GB} 2 113
${places}
@system
mmcblk0
@always
proc /proc proc defaults 0 0
UUID=u-3 /mnt/Photos ext4 nofail 0 2
@df
/dev/root 16000000000 5000000000 11000000000 32% /
/dev/sda1 1000 400 600 40% /mnt/Photos
@tools
mkfs.ext4
mkfs.vfat
sfdisk
wipefs
resize2fs
`
const STICK = '{"name":"sda","size":8589934592,"type":"disk","fstype":null,"pttype":"gpt","ro":false,"rm":true,"tran":"usb","model":"Ultra","vendor":"SanDisk","children":[{"name":"sda2","size":1,"type":"part","fstype":"vfat","mountpoint":null,"label":"TWO","uuid":"B"},{"name":"sda1","size":1,"type":"part","fstype":"ext4","mountpoint":"/mnt/Photos","label":"Photos","uuid":"u-3"}]}'

test('finds parts, the space between them, and the disk of the system', () => {
  const f = readDiskFacts(text(STICK, `sda 0 ${8 * GB} 0 211\nsda1 2048 ${2 * GB} 1 212\nsda2 ${4 * GB} ${GB} 2 213`))
  const [card, stick] = f.disks
  expect(card).toMatchObject({ name: 'mmcblk0', id: '111', system: true, table: 'dos', full: null })
  expect(growsInto(card!.parts[1]!, f)).toBe((30 * GB - 15.5 * GB - 8192) * 512)
  expect(stick).toMatchObject({ name: 'sda', kind: 'usb', model: 'SanDisk Ultra', system: false })
  expect(stick!.parts.map((p) => [p.name, p.always, p.used, p.room])).toEqual([['sda1', true, 400, 2 * GB - 2048], ['sda2', false, null, 3 * GB - 34]])
  expect(stick!.gaps).toEqual([{ start: 2 * GB + 2048, length: 2 * GB - 2048, size: (2 * GB - 2048) * 512 }, { start: 5 * GB, length: 3 * GB - 2048, size: (3 * GB - 2048) * 512 }])
  expect(growsInto(stick!.parts[1]!, f)).toBe(0) // vfat does not grow
  expect(f).toMatchObject({ kinds: ['ext4', 'vfat'], canGrow: true, canDivide: true })
})

test('takes disks without parts and with too many', () => {
  const whole = readDiskFacts(text('{"name":"sda","size":8,"type":"disk","fstype":"exfat","label":"CAM","tran":"usb"}', `sda 0 ${8 * GB} 0 211`)).disks[1]!
  expect(whole).toMatchObject({ table: null, parts: [], gaps: [], whole: { name: 'sda', type: 'exfat', label: 'CAM' } })
  const four = [1, 2, 3, 4].map((n) => `{"name":"sda${n}","type":"part"}`).join(',')
  const places = (last: number) => [1, 2, 3, 4].map((n) => `sda${n} ${n * GB} ${n === 4 ? last : GB} ${n} 21${n}`).join('\n')
  const disk = `{"name":"sda","size":8,"type":"disk","pttype":"dos","tran":"usb","children":[${four}]}`
  expect(readDiskFacts(text(disk, `sda 0 ${8 * GB} 0 211\n${places(GB)}`)).disks[1]!.full).toContain('at most 4')
  expect(readDiskFacts(text(disk, `sda 0 ${8 * GB} 0 211\n${places(2)}`)).disks[1]).toMatchObject({ gaps: [] })
  expect(readDiskFacts('@disks\n@places\n')).toMatchObject({ disks: [], canDivide: false })
})

test('makes a name that every file system takes', () => {
  expect(['Fotos für Zoë', '-- x', 'ok_1', '😀'].map(cleanLabel)).toEqual(['Fotos-fur-Z', 'x', 'ok_1', ''])
})
