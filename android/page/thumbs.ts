/**
 * Small pictures for rows of files. A camera puts one into the start of each photo, so the device only sends that part.
 * They are read two at a time, only for what is in sight, and the last ones stay in memory as they are drawn: small.
 */
import { useEffect, useRef, useState } from 'react'
import { backend, type Entry } from '../../src/backend'
import { joinPath, opensAs } from '../../src/files'
import { pictureType } from '../../src/kinds'
import { onDevice } from '../../src/store'

const HEAD = 96 * 1024
/** A file up to this size comes as a whole. */
const SMALL = 400 * 1024
const SIDE = 260
const KEEP = 240
const AT_ONCE = 2
const SHOWS = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/bmp', 'image/svg+xml'])

/** The small picture inside of a photo, and how many degrees it has to turn. Null if there is none. */
export function insideOf(b: Uint8Array): { bytes: Uint8Array<ArrayBuffer>; turn: number } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  try {
    if (v.getUint16(0) !== 0xffd8) return null
    let at = 2
    while (v.getUint16(at) !== 0xffe1 || v.getUint32(at + 4) !== 0x45786966 /* Exif */) {
      if (b[at] !== 0xff || b[at + 1] === 0xda) return null
      at += 2 + v.getUint16(at + 2)
    }
    const tiff = at + 10
    const little = b[tiff] === 0x49
    const two = (o: number) => v.getUint16(o, little)
    const four = (o: number) => v.getUint32(o, little)
    /** All values of one list, and where the next list is. */
    const list = (from: number) => {
      const n = two(from)
      const tags = new Map<number, number>()
      for (let i = 0, o = from + 2; i < n; i++, o += 12) tags.set(two(o), two(o + 2) === 3 ? two(o + 8) : four(o + 8))
      return { tags, next: four(from + 2 + n * 12) }
    }
    const main = list(tiff + four(tiff + 4))
    if (!main.next) return null
    const small = list(tiff + main.next).tags
    const [from, long] = [small.get(0x0201), small.get(0x0202)]
    if (!from || !long || tiff + from + long > b.length || v.getUint16(tiff + from) !== 0xffd8) return null
    return { bytes: b.slice(tiff + from, tiff + from + long), turn: { 3: 180, 6: 90, 8: 270 }[main.tags.get(0x0112) ?? 1] ?? 0 }
  } catch {
    return null // it ends too early
  }
}

/** Draws it small and upright. */
async function drawn(blob: Blob, turn: number): Promise<Blob> {
  const whole = await createImageBitmap(blob)
  const by = Math.min(1, SIDE / Math.min(whole.width, whole.height))
  const [w, h] = [Math.max(1, Math.round(whole.width * by)), Math.max(1, Math.round(whole.height * by))]
  const canvas = turn % 180 ? new OffscreenCanvas(h, w) : new OffscreenCanvas(w, h)
  const pen = canvas.getContext('2d')!
  pen.translate(canvas.width / 2, canvas.height / 2)
  pen.rotate((turn * Math.PI) / 180)
  pen.drawImage(whole, -w / 2, -h / 2, w, h)
  whole.close()
  return canvas.convertToBlob({ type: 'image/webp', quality: 0.82 })
}

async function fetchSmall(folder: string, e: Entry, as: string | null): Promise<string | null> {
  const type = pictureType(e.name)!
  const whole = e.size <= SMALL
  const bytes = new Uint8Array(await onDevice(as, (on) => backend.peek(on, joinPath(folder, e.name), whole ? SMALL : HEAD, whole)))
  const inside = type === 'image/jpeg' ? insideOf(bytes) : null
  if (!inside && !whole) return null
  const blob = new Blob([inside ? inside.bytes : bytes], { type })
  return URL.createObjectURL(type === 'image/svg+xml' || (inside && !inside.turn) ? blob : await drawn(blob, inside?.turn ?? 0))
}

/** Null for a file that has none. */
const seen = new Map<string, string | null>()
interface Ask { key: string; run: () => Promise<string | null>; done: (url: string | null) => void }
let asked: Ask[] = []
let running = 0
function next() {
  while (running < AT_ONCE && asked.length) {
    const ask = asked.shift()!
    if (seen.has(ask.key)) { ask.done(seen.get(ask.key)!); continue }
    running++
    void ask.run().catch(() => null).then((url) => {
      running--
      seen.set(ask.key, url)
      if (seen.size > KEEP) {
        const [old, was] = seen.entries().next().value!
        seen.delete(old)
        if (was) URL.revokeObjectURL(was)
      }
      ask.done(url)
      next()
    })
  }
}

const mayHave = (e: Entry) => {
  const type = e.usable && e.size > 0 && opensAs(e) === 'file' ? pictureType(e.name) : null
  return !!type && SHOWS.has(type) && (e.size <= SMALL || type === 'image/jpeg')
}

/** Its picture once it has been in sight for a moment. Give `box` to what takes its place until then. */
export function useThumb(folder: string, e: Entry, as: string | null) {
  const key = mayHave(e) ? `${as ?? ''}:${joinPath(folder, e.name)}:${e.modified}:${e.size}` : null
  const box = useRef<HTMLSpanElement>(null)
  const [got, setGot] = useState<{ key: string; url: string | null } | null>(null)
  const url = key ? (got?.key === key ? got.url : (seen.get(key) ?? null)) : null
  useEffect(() => {
    if (!key || seen.has(key)) return
    let ask: Ask | null = null
    let rest: ReturnType<typeof setTimeout> | undefined
    const drop = () => { clearTimeout(rest); asked = asked.filter((a) => a !== ask); ask = null }
    const eye = new IntersectionObserver(([now]) => {
      drop()
      if (!now!.isIntersecting) return
      // What only flies past, or comes in with a page that still moves, asks for nothing.
      rest = setTimeout(() => {
        asked.push(ask = { key, run: () => fetchSmall(folder, e, as), done: (found) => { eye.disconnect(); setGot({ key, url: found }) } })
        next()
      }, 260)
    })
    eye.observe(box.current!)
    return () => { eye.disconnect(); drop() }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key says all of it
  }, [key])
  return { box, url }
}
