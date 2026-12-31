/** The Hardware page: interfaces of the board and its pins. */
import { create } from 'zustand'
import { say } from './language'
import { backend, newWatch, toSshError } from './backend'
import { guard, refused } from './guard'
import { admin } from './manager'
import { readHardware, readPins, type Hardware, type PinState, type WayName } from './probe/hardware'
import { onDevice, tell, useApp } from './store'

interface State {
  hardware: Hardware | null
  pins: Map<number, PinState> | null
  problem: string | null
  /** Why the pins don't show. */
  pinProblem: string | null
  busy: WayName | null
  /** The user agreed to switch pins, for this device and until they leave it. */
  mayswitch: boolean
}
const NOTHING: State = { hardware: null, pins: null, problem: null, pinProblem: null, busy: null, mayswitch: false }
export const useHardware = create<State>(() => NOTHING)
const { getState: get, setState: set } = useHardware
const here = () => useApp.getState().device

useApp.subscribe((now, before) => {
  if (now.device?.id !== before.device?.id) set(NOTHING)
})

export async function loadHardware() {
  const device = here()
  if (!device) return
  try {
    const hardware = readHardware(await backend.tool({ id: device.id, as: null }, 'hw-facts', []))
    if (here()?.id === device.id) set({ hardware, problem: null })
  } catch (e) {
    if (here()?.id === device.id) set({ problem: toSshError(e).message })
  }
}

/** Shows the pins as they change, until the function it gives back is called. */
export function followPins(): () => void {
  let over = false
  let watch: number | null = null
  let text = ''
  const run = (as: string | null) => onDevice(as, (on) => {
    if (over) return Promise.reject({ kind: 'stopped', message: '' })
    watch = newWatch()
    return backend.watchTool(on, watch, 'pins', ['yes'], (more) => {
      if (over) return
      text += more
      const pins = readPins(text)
      if (!pins) return
      text = text.slice(text.lastIndexOf('@end') + 4)
      set({ pins, pinProblem: null })
    })
  })
  // Members of the group gpio may look by themselves, all others need root.
  void run(null).catch((e) => {
    if (toSshError(e).kind !== 'denied') throw e
    return run('root')
  }).catch((e) => {
    const { kind, message } = toSshError(e)
    if (!over && kind !== 'stopped') set({ pinProblem: message })
  })
  return () => {
    over = true
    if (watch !== null) backend.stopWatch(watch)
  }
}

export const WAYS: Record<WayName, { name: string; about: string; loss: string }> = {
  i2c: { name: 'I²C', about: say('hardware.sensorsSmallScreensClocks'), loss: say('hardware.sensorsScreensClocksThese') },
  spi: { name: 'SPI', about: say('hardware.fastPartsSuchAs'), loss: say('hardware.displaysRadioModulesThese') },
  onewire: { name: say('hardware.n1Wire'), about: say('hardware.thermometersSuchAsDs18b20'), loss: say('hardware.thermometersWireNoLonger') },
  serial: { name: say('hardware.serialPort'), about: say('hardware.talksGpsReceiversBoards'), loss: say('hardware.whateverTalksPiOver') },
  console: { name: say('hardware.consoleSerialPort'), about: say('hardware.signOverCableEven'), loss: say('hardware.canNoLongerSign') },
  camera: { name: say('hardware.findCamerasByItself'), about: say('hardware.looksCameraFlatCable'), loss: say('hardware.cameraFlatCableNo') },
}

export async function setWay(name: WayName, to: boolean) {
  if (get().busy) return
  const w = WAYS[name]
  if (!to && !(await guard({ title: say('hardware.turnOff', { name: w.name }), button: say('hardware.turnOff2'), points: [w.loss, say('hardware.canTurnAgainHere')] }))) return
  set({ busy: name })
  try {
    await onDevice(admin(), (on) => backend.tool(on, 'hw-set', [name, to ? 'on' : 'off']))
  } catch (e) {
    refused(e)
  }
  await loadHardware()
  set({ busy: null })
  const now = get().hardware?.ways[name]
  if (now?.set === to) tell({ text: say(now.live === to ? (to ? 'hardware.nowOn' : 'hardware.nowOff') : to ? 'hardware.onAfterRestart' : 'hardware.offAfterRestart', { name: w.name }) })
}

export async function allowSwitching(to: boolean) {
  if (to && !(await guard({
    title: say('hardware.switchPinsByHand'), button: say('hardware.allowIt'),
    points: [
      say('hardware.pinSwitchActsOnce'),
      say('hardware.outputWiredGroundOr'),
      say('hardware.pinsDoJobSystem'),
    ],
  }))) return
  set({ mayswitch: to })
}

export type PinOrder = ['out', 'high' | 'low'] | ['in', 'up' | 'down' | 'none']

export async function setPin(gpio: number, order: PinOrder) {
  const run = (as: string | null) => onDevice(as, (on) => backend.tool(on, 'pin-set', [String(gpio), ...order]))
  try {
    await run(null).catch((e) => {
      if (toSshError(e).kind !== 'denied') throw e
      return run('root')
    })
    // The next look at the pins is up to a second away.
    const old = get().pins?.get(gpio)
    if (old) set({ pins: new Map(get().pins).set(gpio, { ...old, way: order[0], ...(order[0] === 'out' ? { high: order[1] === 'high' } : { pull: order[1] }) }) })
  } catch (e) {
    refused(e, `GPIO ${gpio}:`)
  }
}
