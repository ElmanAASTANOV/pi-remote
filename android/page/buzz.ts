/** A short tick in the hand. */
export const buzz = (ms: number | number[] = 12) => void navigator.vibrate?.(ms)
