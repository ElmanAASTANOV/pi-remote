/** While another app is in front, what moves only for looks stands still. Readings, spinners and progress go on. */
const RESTING = 'resting' // the rules are at the end of styles.css

export const isResting = () => document.documentElement.classList.contains(RESTING)

/**
 * Tells when Pi Remote goes to the back and comes to the front again. A click into the window of an app from the Store
 * takes the focus into its frame. The page loses it then, but nobody left Pi Remote.
 */
export function watchFocus(away: () => void, back: () => void) {
  let here = true
  let timer: ReturnType<typeof setTimeout> | undefined
  const look = () => {
    clearTimeout(timer)
    const now = document.hasFocus()
    // While a frame has the focus, the page does not hear when it goes elsewhere.
    if (now && document.activeElement?.tagName === 'IFRAME') timer = setTimeout(look, 1000)
    if (now === here) return
    here = now
    if (now) back()
    else away()
  }
  addEventListener('blur', () => setTimeout(look)) // only then the document knows where the focus went
  addEventListener('focus', look)
}

export function restInBackground(back = () => {}) {
  const rest = (on: boolean) => {
    document.documentElement.classList.toggle(RESTING, on)
    dispatchEvent(new Event('resting'))
  }
  watchFocus(() => rest(true), () => { rest(false); back() })
}
