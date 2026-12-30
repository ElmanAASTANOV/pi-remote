/** The picture of the device. If nobody has drawn it yet, that waits until the page has come to rest. */
import { useEffect, useState } from 'react'
import { BoardView as Drawn, isDrawn } from '../../src/ui/BoardView'

export function BoardView({ model }: { model: string | null }) {
  const [ready, setReady] = useState(() => isDrawn(model))
  useEffect(() => {
    if (ready) return
    const timer = setTimeout(() => setReady(true), 700)
    return () => clearTimeout(timer)
  }, [ready])
  return ready ? <Drawn model={model} /> : null
}
