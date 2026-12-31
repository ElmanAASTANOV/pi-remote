/** What Flue is good for, in a picture and four lines, before it is on the device. */
import { say } from '../language'
import { FlueSign } from './FlueSign'
import { Icon, type IconName } from './icons'

export const GOOD_FOR: [IconName, string, string][] = [
  ['network', say('flueScene.namesNotNumbers'), say('flueScene.weatherLocalWorksEvery')],
  ['lock', say('flueScene.httpsHome'), say('flueScene.nobodyWayCanRead')],
  ['picture', say('flueScene.websites'), say('flueScene.dropFolderWithPages')],
  ['group', say('flueScene.severalCopies'), say('flueScene.visitorsAreSharedApp')],
]

/** Visitors come in on the left, pass Flue in the middle and leave to the apps on the right. */
export const Scene = ({ lanes, busy = false }: { lanes: number; busy?: boolean }) => (
  <div className={busy ? 'fl-scene busy' : 'fl-scene'} aria-hidden="true">
    <span className="fl-end"><Icon name="phone" size={22} /><Icon name="mac" size={22} /><Icon name="tablet" size={20} /></span>
    <svg viewBox="0 0 400 120" preserveAspectRatio="none">
      {[20, 60, 100].map((y, i) => <g key={`in-${y}`}><path d={`M0 ${y} C90 ${y} 100 60 180 60`} /><path className="run" d={`M0 ${y} C90 ${y} 100 60 180 60`} pathLength={100} style={{ animationDelay: `${i * -0.9}s` }} /></g>)}
      {Array.from({ length: lanes }, (_, i) => (lanes === 1 ? 60 : 20 + (80 / (lanes - 1)) * i)).map((y, i) => <g key={`out-${y}`}><path d={`M220 60 C300 60 310 ${y} 400 ${y}`} /><path className="run out" d={`M220 60 C300 60 310 ${y} 400 ${y}`} pathLength={100} style={{ animationDelay: `${i * -0.7 - 0.4}s` }} /></g>)}
    </svg>
    <b><FlueSign size={30} /></b>
    <span className="fl-end"><Icon name="node" size={22} /><Icon name="program" size={22} /><Icon name="picture" size={22} /></span>
  </div>
)
