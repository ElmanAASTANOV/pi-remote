/** The picture behind the home screen. The drawings are wide, so a phone shows the part where most happens. */
import { memo, type CSSProperties } from 'react'
import { useCovered } from '../../src/living'
import { ALIVE } from '../../src/ui/Wallpaper'
import { Picture } from '../../src/ui/Picture'
import { isLiving, useWallpaper, type WallpaperId } from '../../src/wallpaper'

/** What lies in the middle of the screen, in parts of the width of the drawing. */
const MIDDLE: Record<Exclude<WallpaperId, 'own'>, number> = { volcano: .414, harbour: .809, station: .466, motherboard: .5, dusk: .689, forest: .318, sea: .541, berry: .392, plain: .5 }
/** These are dark at any time of day, so what lies on them is light. Under a picture of your own there is a shade. */
const DARK: WallpaperId[] = ['harbour', 'station', 'motherboard', 'berry', 'own']
export const isDarkWall = (id: WallpaperId, dark: boolean) => dark || DARK.includes(id)

const MOVES = 'wallpaper-moves'
/** Off at first: a picture that moves keeps the phone busy as long as you look at it, and asks the device all the time. */
export const wallMoves = () => localStorage.getItem(MOVES) === 'on'
export function setWallMoves(on: boolean) {
  localStorage.setItem(MOVES, on ? 'on' : 'off')
  useCovered.setState({ rests: !on })
}

/** `still` shows it small and without life, to choose from. */
export const Scenery = memo(function Scenery({ id, still = false, moves = false }: { id: Exclude<WallpaperId, 'own'>; still?: boolean; moves?: boolean }) {
  const Alive = isLiving(id) ? ALIVE[id] : null
  return (
    <div className={`scenery is-${id}`} style={{ '--mid': MIDDLE[id] } as CSSProperties}>
      {Alive ? <Alive small={still} moves={moves} /> : <Picture id={id} small={still} />}
    </div>
  )
})

export function Wall() {
  const { id, ownUrl } = useWallpaper()
  if (id !== 'own') return <Scenery key={id} id={id} />
  return ownUrl ? <img className="own-wall" src={ownUrl} alt="" draggable={false} /> : <Scenery id="plain" />
}
