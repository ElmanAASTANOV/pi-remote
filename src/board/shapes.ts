/** Builds the triangles of a small model. Lengths are millimetres: x to the right, y to the back, z up. */
export type Color = readonly [number, number, number]
export type Point = [number, number]
type Vec = [number, number, number]

export interface Look { shine?: number; bevel?: number; smooth?: boolean }

/** Turns a shape that was drawn lying down, so that its top looks another way. */
type Turn = (x: number, y: number, z: number) => Vec
const UP: Turn = (x, y, z) => [x, y, z]
export const TO_FRONT: Turn = (x, y, z) => [x, -z, y]
export const TO_RIGHT: Turn = (x, y, z) => [z, x, y]

/** Numbers per corner: place 3, direction 3, colour 3, shine. */
export const STRIDE = 10

export const rect = (x: number, y: number, w: number, d: number): Point[] => [[x - w / 2, y - d / 2], [x + w / 2, y - d / 2], [x + w / 2, y + d / 2], [x - w / 2, y + d / 2]]
export const circle = (x: number, y: number, r: number, n = 20): Point[] => Array.from({ length: n }, (_, i) => [x + r * Math.cos((i / n) * 2 * Math.PI), y + r * Math.sin((i / n) * 2 * Math.PI)])
export function rounded(x: number, y: number, w: number, d: number, r: number): Point[] {
  const corners: [number, number, number][] = [[1, -1, -90], [1, 1, 0], [-1, 1, 90], [-1, -1, 180]]
  return corners.flatMap(([sx, sy, from]) =>
    Array.from({ length: 7 }, (_, i): Point => {
      const a = ((from + i * 15) * Math.PI) / 180
      return [x + sx * (w / 2 - r) + r * Math.cos(a), y + sy * (d / 2 - r) + r * Math.sin(a)]
    }))
}

export class Shapes {
  data: number[] = []

  get count() {
    return this.data.length / STRIDE
  }

  private corner(p: Vec, n: Vec, c: Color, look: Look) {
    this.data.push(...p, ...n, ...c, look.shine ?? 0.15)
  }

  /** Pulls an outline up from z0 to z1. The outline goes against the clock and has no dents. */
  prism(outline: Point[], z0: number, z1: number, color: Color, look: Look = {}, turn: Turn = UP) {
    const bevel = Math.min(look.bevel ?? 0, (z1 - z0) / 2)
    const cx = outline.reduce((a, p) => a + p[0], 0) / outline.length
    const cy = outline.reduce((a, p) => a + p[1], 0) / outline.length
    const inner = outline.map(([x, y]): Point => {
      if (!bevel) return [x, y]
      if (outline.length === 4) return [x - Math.sign(x - cx) * bevel, y - Math.sign(y - cy) * bevel]
      const far = Math.hypot(x - cx, y - cy)
      return [cx + ((x - cx) * (far - bevel)) / far, cy + ((y - cy) * (far - bevel)) / far]
    })
    const quad = (corners: Vec[], normals: Vec[]) => {
      for (const i of [0, 1, 2, 0, 2, 3]) this.corner(turn(...corners[i]!), turn(...normals[i]!), color, look)
    }
    outline.forEach((a, i) => {
      const b = outline[(i + 1) % outline.length]!
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
      const flat: Vec = [(b[1] - a[1]) / long, (a[0] - b[0]) / long, 0]
      const round = (p: Point): Vec => { const far = Math.hypot(p[0] - cx, p[1] - cy); return [(p[0] - cx) / far, (p[1] - cy) / far, 0] }
      const [na, nb] = look.smooth ? [round(a), round(b)] : [flat, flat]
      quad([[a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1 - bevel], [a[0], a[1], z1 - bevel]], [na, nb, nb, na])
      if (bevel) {
        const [ia, ib] = [inner[i]!, inner[(i + 1) % inner.length]!]
        const lean = (n: Vec): Vec => [n[0] * 0.707, n[1] * 0.707, 0.707]
        quad([[a[0], a[1], z1 - bevel], [b[0], b[1], z1 - bevel], [ib[0], ib[1], z1], [ia[0], ia[1], z1]], [lean(na), lean(nb), lean(nb), lean(na)])
      }
      if (i > 1) for (const p of [inner[0]!, inner[i - 1]!, inner[i]!]) this.corner(turn(p[0], p[1], z1), turn(0, 0, 1), color, look)
    })
  }

  box(x: number, y: number, z: number, w: number, d: number, h: number, color: Color, look?: Look) {
    this.prism(rect(x, y, w, d), z, z + h, color, look)
  }

  /** A flat plate on a side that looks to the front (at y) or to the right (at x). */
  onFront(x: number, y: number, z: number, w: number, h: number, thick: number, color: Color, look?: Look) {
    this.prism(rect(x, z, w, h), -y, -y + thick, color, look, TO_FRONT)
  }
  onRight(x: number, y: number, z: number, w: number, h: number, thick: number, color: Color, look?: Look) {
    this.prism(rect(y, z, w, h), x, x + thick, color, look, TO_RIGHT)
  }
}
