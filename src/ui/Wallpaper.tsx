import { isLiving, useWallpaper } from '../wallpaper'
import { Baku } from './Baku'
import { Board } from './Board'
import { Harbour } from './Harbour'
import { Munich, OlympicPark } from './Munich'
import { Picture } from './Picture'
import { Station } from './Station'
import { Volcano } from './Volcano'
import { Wiesn } from './Wiesn'

/** Those that show what the device does. */
export const ALIVE = { volcano: Volcano, harbour: Harbour, station: Station, motherboard: Board, baku: Baku, munich: Munich, park: OlympicPark, wiesn: Wiesn }

export function Wallpaper() {
  const { id, ownUrl } = useWallpaper()
  if (isLiving(id)) {
    const Alive = ALIVE[id]
    return <Alive />
  }
  if (id !== 'own') return <Picture id={id} />
  return ownUrl ? <img className="wallpaper" src={ownUrl} alt="" draggable={false} /> : <Picture id="plain" />
}
