import { useMemo } from 'react'
import { build, kindOf, shortModel } from '../board/boards'
import { takePicture } from '../board/render'

/** About twice as many dots as the place shows, so it stays sharp there. */
const HIGH = 640
const pictures = new Map<string, string | null>()

/** A still picture of the device. */
export function BoardView({ model }: { model: string | null }) {
  const picture = useMemo(() => {
    const key = model ?? ''
    if (!pictures.has(key)) pictures.set(key, takePicture(build(kindOf(model), model ? shortModel(model) : ''), HIGH * 2, HIGH))
    return pictures.get(key)
  }, [model])
  return picture ? <img className="board-view" src={picture} alt="" draggable={false} /> : null
}
