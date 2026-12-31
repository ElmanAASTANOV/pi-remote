/** How large the text of the app is. The styles give every size as so many "--px", and this says how long one of them is. */
import { create } from 'zustand'
import { say } from './language'

export const TEXT_SIZES = [
  { name: say('textSize.smallest'), scale: 0.88 },
  { name: say('textSize.small'), scale: 0.94 },
  { name: say('textSize.normal'), scale: 1 },
  { name: say('textSize.large'), scale: 1.12 },
  { name: say('textSize.largest'), scale: 1.25 },
]

const KEY = 'textSize'
const known = (scale: number) => TEXT_SIZES.some((s) => s.scale === scale)

export const useTextSize = create<{ scale: number }>(() => ({ scale: 1 }))

/** The height of the menu bar. The Mac's own three buttons lie in it, so it never gets lower than usual. */
export const menuBar = () => Math.max(32, Math.round(32 * useTextSize.getState().scale))

function apply(scale: number) {
  useTextSize.setState({ scale })
  document.documentElement.style.setProperty('--px', `${scale}px`)
  document.documentElement.style.setProperty('--menu-bar', `${menuBar()}px`)
}

export function chooseTextSize(scale: number) {
  localStorage.setItem(KEY, String(scale))
  apply(scale)
}

export function loadTextSize() {
  const scale = Number(localStorage.getItem(KEY))
  if (known(scale)) apply(scale)
}
