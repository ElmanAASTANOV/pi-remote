/** While another app is in front, what moves only for looks stands still. Readings, spinners and progress go on. */
const RESTING = 'resting' // the rules are at the end of styles.css

export const isResting = () => document.documentElement.classList.contains(RESTING)

export function restInBackground() {
  addEventListener('blur', () => document.documentElement.classList.add(RESTING))
  addEventListener('focus', () => document.documentElement.classList.remove(RESTING))
}
