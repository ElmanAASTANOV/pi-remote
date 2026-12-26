/** Fills a rectangle with tiles, each as large as its value, and all as close to a square as possible. */
export interface Placed<T> { item: T; x: number; y: number; width: number; height: number }

export function treemap<T>(items: T[], sizeOf: (item: T) => number, width: number, height: number): Placed<T>[] {
  const left = items.filter((i) => sizeOf(i) > 0).toSorted((a, b) => sizeOf(b) - sizeOf(a))
  const scale = (width * height) / (left.reduce((sum, i) => sum + sizeOf(i), 0) || 1)
  const placed: Placed<T>[] = []
  let [x, y, w, h] = [0, 0, width, height]
  while (left.length) {
    const side = Math.min(w, h)
    // Take more tiles into this row as long as that makes the worst one more like a square.
    const worst = (areas: number[]) => {
      const sum = areas.reduce((a, b) => a + b, 0)
      return Math.max(...areas.map((a) => Math.max((side * side * a) / (sum * sum), (sum * sum) / (side * side * a))))
    }
    const areas = [sizeOf(left[0]!) * scale]
    while (areas.length < left.length && worst([...areas, sizeOf(left[areas.length]!) * scale]) <= worst(areas)) areas.push(sizeOf(left[areas.length]!) * scale)
    const thick = areas.reduce((a, b) => a + b, 0) / side
    let along = 0
    for (const area of areas) {
      const long = area / thick
      placed.push(w >= h ? { item: left.shift()!, x, y: y + along, width: thick, height: long } : { item: left.shift()!, x: x + along, y, width: long, height: thick })
      along += long
    }
    if (w >= h) [x, w] = [x + thick, w - thick]
    else [y, h] = [y + thick, h - thick]
  }
  return placed
}

/** As treemap, but only with tiles that have room for their words. The smallest items go together into one, until the rest fit. */
export function readableTreemap<T>(items: T[], sizeOf: (item: T) => number, together: (small: T[]) => T, width: number, height: number, fits: (tile: Placed<T>) => boolean): { tiles: Placed<T>[]; small: T[] } {
  const sorted = items.filter((i) => sizeOf(i) > 0).toSorted((a, b) => sizeOf(b) - sizeOf(a))
  for (let shown = sorted.length; ; shown--) {
    const small = sorted.slice(shown)
    const tiles = treemap([...sorted.slice(0, shown), together(small)], sizeOf, width, height)
    if (shown <= 1 || tiles.every(fits)) return { tiles, small }
  }
}
