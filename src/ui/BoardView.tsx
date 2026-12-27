import { useMemo } from 'react'
import { build, kindOf, shortModel } from '../board/boards'
import { takePicture } from '../board/render'

/** About twice as many dots as the place shows, so it stays sharp there. */
const HIGH = 640
const pictures = new Map<string, string | null>()

/** Pictures from earlier starts, since drawing one takes much memory for a moment. This file's address changes with each version. */
const KEPT = 'board-pictures'
const MOST = 4
const from = import.meta.url
function kept(): Record<string, string> {
  try {
    const saved = JSON.parse(localStorage.getItem(KEPT) ?? 'null')
    return import.meta.env.PROD && saved?.from === from ? saved.pictures : {}
  } catch {
    return {}
  }
}
function keep(key: string, picture: string) {
  const all = [...Object.entries(kept()).filter(([k]) => k !== key), [key, picture]].slice(-MOST)
  try {
    localStorage.setItem(KEPT, JSON.stringify({ from, pictures: Object.fromEntries(all) }))
  } catch { /* No room. Then it is drawn again next time. */ }
}

function pictureOf(model: string | null, key: string) {
  const old = kept()[key]
  if (old) return old
  const picture = takePicture(build(kindOf(model), model ? shortModel(model) : ''), HIGH * 2, HIGH)
  if (picture) keep(key, picture)
  return picture
}

/** A still picture of the device. */
export function BoardView({ model }: { model: string | null }) {
  const picture = useMemo(() => {
    const key = model ?? ''
    if (!pictures.has(key)) pictures.set(key, pictureOf(model, key))
    return pictures.get(key)
  }, [model])
  return picture ? <img className="board-view" src={picture} alt="" draggable={false} /> : null
}
