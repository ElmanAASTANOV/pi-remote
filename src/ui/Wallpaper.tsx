import { LIVING, useWallpaper, type WallpaperId } from '../wallpaper'
import { Volcano } from './Volcano'

const HILLS = ['M0 640C180 560 330 600 520 560S860 470 1040 560s360 60 560-10v450H0z', 'M0 730c220-70 360 10 560-20s330-120 540-50 330 40 500-10v350H0z', 'M0 800c160 10 330-80 560-30s380 70 590 10 300-50 450-10v230H0z', 'M0 900c260-70 470 0 720-20s460-90 880-10v130H0z']
const PEAKS = ['M0 620 210 430l150 130 230-240 220 250 170-140 230 220 180-130 210 160v400H0z', 'M0 740 180 600l190 130 200-190 240 220 210-150 230 170 160-90 190 110v200H0z', 'M0 830 240 720l200 90 260-130 240 140 250-110 210 110 200-60v240H0z', 'M0 920 300 850l280 50 330-80 320 80 370-50v150H0z']
const WAVES = ['M0 600q200-26 400 0t400 0 400 0 400 0v400H0z', 'M0 690q160 34 320 0t320 0 320 0 320 0 320 0v310H0z', 'M0 790q230-44 460 0t460 0 460 0 460 0v210H0z', 'M0 895q270 46 540 0t540 0 540 0v105H0z']
const SHAPES: Record<Exclude<WallpaperId, 'own' | typeof LIVING>, { paths: string[]; sun: [number, number] | null; mirrored?: boolean }> = {
  dusk: { paths: HILLS, sun: [1130, 520] },
  forest: { paths: PEAKS, sun: [420, 260] },
  sea: { paths: WAVES, sun: [860, 560] },
  berry: { paths: HILLS, sun: [1040, 330], mirrored: true },
  plain: { paths: [], sun: null },
}

/** Our own pictures. Apple's wallpapers can't be shipped with another app. */
export function Picture({ id, small = false }: { id: Exclude<WallpaperId, 'own'>; small?: boolean }) {
  const { paths, sun, mirrored } = SHAPES[id === LIVING ? 'dusk' : id] // only the desktop has the living one, and draws it below
  const sky = `sky-${id}${small ? '-small' : ''}`
  return (
    <svg className={`${small ? 'thumb' : 'wallpaper'} ${id}`} viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <defs>
        <linearGradient id={sky} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" className="sky-top" />
          <stop offset="0.55" className="sky-mid" />
          <stop offset="0.8" className="sky-low" />
        </linearGradient>
      </defs>
      <rect width="1600" height="1000" fill={`url(#${sky})`} />
      <g transform={mirrored ? 'translate(1600 0) scale(-1 1)' : undefined}>
        {sun && <circle cx={sun[0]} cy={sun[1]} r="74" className="sun" />}
        {paths.map((d, i) => <path key={d} className={`h${i + 1}`} d={d} />)}
      </g>
    </svg>
  )
}

export function Wallpaper() {
  const { id, ownUrl } = useWallpaper()
  if (id === LIVING) return <Volcano />
  if (id !== 'own') return <Picture id={id} />
  return ownUrl ? <img className="wallpaper" src={ownUrl} alt="" draggable={false} /> : <Picture id="plain" />
}
