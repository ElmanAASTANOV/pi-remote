import { expect, test } from 'vitest'
import { busyWith, gpuOf, readChip, readGpu, readQueues, readScreens, readUsed } from './graphics'
import { observe } from './monitor'

test('knows the GPU of every board', () => {
  const chip = (model: string) => gpuOf(model)?.chip
  expect(chip('Raspberry Pi Zero W Rev 1.1')).toBe('BCM2835')
  expect(chip('Raspberry Pi Zero 2 W Rev 1.0')).toBe('BCM2710A1')
  expect(chip('Raspberry Pi Model B Rev 2')).toBe('BCM2835')
  expect(chip('Raspberry Pi 2 Model B Rev 1.1')).toBe('BCM2836')
  expect(chip('Raspberry Pi 3 Model B Rev 1.2')).toBe('BCM2837')
  expect(chip('Raspberry Pi 3 Model B Plus Rev 1.3')).toBe('BCM2837B0')
  expect(chip('Raspberry Pi 4 Model B Rev 1.4')).toBe('BCM2711')
  expect(chip('Raspberry Pi 400 Rev 1.0')).toBe('BCM2711')
  expect(chip('Raspberry Pi Compute Module 4 Rev 1.0')).toBe('BCM2711')
  expect(chip('Raspberry Pi 5 Model B Rev 1.0')).toBe('BCM2712')
  expect(chip('Raspberry Pi 500 Rev 1.0')).toBe('BCM2712')
  expect([gpuOf(null), gpuOf('LENOVO 20XW')]).toEqual([null, null])
})

test('reads speeds, voltage and screens', () => {
  expect(readGpu(['core frequency(1)=250000000', 'v3d frequency(46)=0', 'h264 ', 'volts volt=1.3500V'])).toEqual({ clocks: { core: 250, v3d: 0 }, volts: 1.35 })
  expect(readGpu(["core Can't open device file: /dev/vcio", 'volts '])).toEqual({ clocks: {}, volts: null })
  expect(readScreens(['card1-HDMI-A-1 connected 1920x1080', 'card1-HDMI-A-2 disconnected ', 'card1-Writeback-1 unknown '])).toEqual([{ name: 'HDMI 1', on: true, size: '1920x1080' }, { name: 'HDMI 2', on: false, size: null }])
})

test('reads what never changes', () => {
  const lines = ['cpu 700000 1000000 ondemand', 'ram sdram_freq=450', 'ramvolts volt=1.2000V', 'reserved gpu=64M', 'firmware Nov 18 2025 16:12:21', 'codec H264=enabled', 'codec MPG2=disabled', 'driver DRIVER=vc4-drm', 'driver DRIVER=vc4-drm', 'Revision:   1', 'Slices:     3', 'QPUs:       12']
  expect(readChip(lines)).toEqual({ cpu: { min: 700, max: 1000, governor: 'ondemand' }, ram: { speed: 450, volts: 1.2 }, reserved: 64 * 1024 ** 2, codecs: [{ name: 'H.264', on: true }, { name: 'MPEG-2', on: false }], drivers: ['vc4-drm'], firmware: 'Nov 18 2025', cores: 12, groups: 3 })
  // A Pi 1 without the program, and one that names its speed only in the settings file
  expect(readChip([])).toEqual({ cpu: null, ram: { speed: null, volts: null }, reserved: null, codecs: [], drivers: [], firmware: null, cores: null, groups: null })
  expect(readChip(['ram sdram_freq=0', 'ram sdram_freq=500']).ram.speed).toBe(500)
})

test('counts how busy the GPU is, where the kernel counts', () => {
  const queues = (at: number, bin: number, render: number) => readQueues(['queue\ttimestamp\tjobs\truntime', `bin\t${at}\t10\t${bin}`, `render\t${at}\t10\t${render}`, `cache_clean\t${at}\t1\t9`])
  expect(busyWith(queues(2000, 300, 900), queues(1000, 200, 400))).toEqual({ busy: 50, jobs: [{ name: 'Shapes', busy: 10 }, { name: 'Drawing', busy: 50 }] })
  expect(busyWith(queues(2000, 300, 900), undefined).busy).toBe(0)
  expect(busyWith(readQueues([]), undefined)).toEqual({ busy: null, jobs: [] })
})

test('adds up the pictures of both drivers', () => {
  expect(readUsed(['      V3D:    512kb BOs (3)', '  total purged BO:   4096kb BOs (1)', 'allocated bos:          7', 'allocated bo size (kb): 1024'])).toBe(1536 * 1024)
  expect(readUsed([])).toBeNull()
})

test('keeps what comes seldom until the next time', () => {
  const reading = (at: number, more: string) => `@time\n${at} 0\n@clock\n0 700000\n1 1000000\n${more}`
  const one = observe(null, reading(100, '@gpu\ncore frequency(1)=400000000\nv3d frequency(46)=300000000\nvolts volt=1.2V'))
  const two = observe(one, reading(101, '@chip\nreserved gpu=64M'))
  const three = observe(two, reading(103, '@mem\nCmaTotal: 1024 kB'))
  expect(three.samples.at(-1)).toMatchObject({ clock: 1000, v3d: 300, core: 400, gpu: null })
  expect(three).toMatchObject({ gpu: { volts: 1.2, busy: null }, chip: { reserved: 64 * 1024 ** 2 }, sharedMemory: 1024 ** 2 })
})
