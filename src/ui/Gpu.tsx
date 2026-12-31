import { digits, LOCALE, say } from '../language'
import { percent, bytes } from '../format'
import { gpuOf, type Gpu, type GpuModel } from '../probe/graphics'
import type { Observed } from '../probe/monitor'
import { useMonitor } from '../monitor'
import { useApp } from '../store'
import { Die } from './Die'
import { Legend } from './Chart'
import { Card, Fact, Head, Lines, mhz } from './Monitor'

const speed = (n: number | undefined) => (n === undefined ? null : n > 0 ? mhz(n) : say('gpu.asleep'))

/** The firmware writes its day as "Nov 18 2025". */
function dayOf(text: string): string {
  const at = Date.parse(text)
  return isNaN(at) ? text : new Intl.DateTimeFormat(LOCALE, { dateStyle: 'medium' }).format(at)
}

export function GpuPage({ now }: { now: Observed }) {
  const { model: board, user } = useApp((s) => s.info!)
  const limited = useMonitor((s) => s.limited)
  const last = now.samples.at(-1)
  const { gpu, chip } = now
  const model = gpuOf(board)
  const { clocks } = gpu
  const cores = chip?.cores ?? model?.cores ?? null
  const groups = chip?.groups ?? model?.groups ?? null
  const answers = Object.keys(clocks).length > 0
  return (
    <>
      <Head title="GPU" />
      <section className="card gpu-hero">
        <Die cores={cores} groups={groups} busy={gpu.busy} />
        <div>
          <h3>{model?.name ?? say('gpu.graphicsChip')}</h3>
          <p>{model ? say('gpu.sitsIn', { chip: model.chip }) : say('gpu.noMemory')}</p>
          <p className="chips">
            {cores && <span>{groups ? say('gpu.coresGroups', { cores, groups }) : say('gpu.cores', { cores })}</span>}
            {model && <span>{model.speaks}</span>}
            {chip?.drivers.map((d) => <span key={d}>{say('gpu.driver', { name: d })}</span>)}
          </p>
        </div>
        <dl>
          {gpu.busy !== null && <div><dt>{say('gpu.inUse')}</dt><dd>{percent(gpu.busy)}</dd></div>}
          {clocks.v3d !== undefined && <div><dt>{say('gpu.n3dPart')}</dt><dd>{speed(clocks.v3d)}</dd></div>}
          {clocks.core !== undefined && <div><dt>{say('gpu.core')}</dt><dd>{speed(clocks.core)}</dd></div>}
        </dl>
      </section>
      {!answers && now.chip && <p className="note">{say('gpu.gpuDidNotAnswer', { user })} {limited ? say('gpu.clickShowEverythingAbove') : say('gpu.deviceLacksProgramVcgencmd')}</p>}
      {gpu.busy !== null && <InUse now={now} gpu={gpu} />}
      {answers && <Speeds now={now} model={model} />}
      <dl className="facts">
        {speed(clocks.h264) && <Fact name={say('gpu.videoPart')}>{speed(clocks.h264)}</Fact>}
        {speed(clocks.isp) && <Fact name={say('gpu.cameraPart')}>{speed(clocks.isp)}</Fact>}
        {gpu.volts && <Fact name={say('gpu.voltage')}>{digits(gpu.volts, 2)} V</Fact>}
        {last && last.temperature !== null && <Fact name={say('gpu.temperature')} title={say('gpu.cpuGpuShareOne')}>{digits(last.temperature, 1)} °C</Fact>}
        {chip?.reserved && <Fact name={say('gpu.onlyGpu')} title={say('gpu.partRamBelongsGpu')}>{bytes(chip.reserved, 1024)}</Fact>}
        {now.sharedMemory > 0 && <Fact name={say('gpu.canTakeFromRam')} title={say('gpu.linuxClearsPartRam')}>{bytes(now.sharedMemory, 1024)}</Fact>}
        {gpu.used !== null && <Fact name={say('gpu.picturesRam')}>{bytes(gpu.used, 1024)}</Fact>}
        {chip?.firmware && <Fact name={say('gpu.firmwareFrom')}>{dayOf(chip.firmware)}</Fact>}
      </dl>
      <div className="cards two">
        <Card title={say('gpu.screens')}>
          <ul className="rows">
            {gpu.screens.map((s) => <li key={s.name}><span><b>{s.name}</b></span><small>{s.on ? (s.size ?? say('gpu.connected')) : say('gpu.nothingConnected')}</small></li>)}
            {gpu.screens.length === 0 && <li className="none">{say('gpu.deviceNamesNoScreens')}</li>}
          </ul>
        </Card>
        <Card title={say('gpu.videoFormatsChipCan')}>
          <ul className="rows">
            {chip?.codecs.map((c) => <li key={c.name}><span><b>{c.name}</b></span><small>{c.on ? say('gpu.yes') : say('gpu.no')}</small></li>)}
            {!chip?.codecs.length && <li className="none">{chip ? say('gpu.deviceDoesNotSay') : say('gpu.collecting')}</li>}
          </ul>
        </Card>
      </div>
      {gpu.busy === null && now.samples.length > 0 && <p className="foot">{say('gpu.gpuDoesNotTell')}</p>}
    </>
  )
}

function Speeds({ now, model }: { now: Observed; model: GpuModel | null }) {
  const { v3d = 0, core = 0 } = now.gpu.clocks
  const top = Math.max(model?.v3d ?? 0, model?.core ?? 0, v3d, core, ...now.samples.map((s) => Math.max(s.v3d ?? 0, s.core ?? 0)))
  return (
    <Card title={say('gpu.frequency')} value={<Legend items={[{ name: say('gpu.n3dPart'), tone: 1, value: mhz(v3d) }, { name: say('gpu.core'), tone: 2, value: mhz(core) }]} />}>
      <Lines now={now} label={say('gpu.frequencyGpu')} height={130} max={top || 1} format={mhz} lines={[{ name: say('gpu.n3dPart'), tone: 1, of: (s) => s.v3d ?? 0 }, { name: say('gpu.lineCore'), tone: 2, of: (s) => s.core ?? 0 }]} />
      {model && <p className="foot">{say('gpu.normalTopSpeed3d', { v3d: mhz(model.v3d), core: mhz(model.core) })}</p>}
    </Card>
  )
}

function InUse({ now, gpu }: { now: Observed; gpu: Gpu }) {
  return (
    <Card title={say('gpu.inUse')} value={percent(gpu.busy ?? 0)}>
      <Lines now={now} label={say('gpu.gpuUse')} height={130} max={100} format={percent} lines={[{ name: 'GPU', tone: 1, of: (s) => s.gpu ?? 0 }]} />
      <div className="core-bars wide">
        {gpu.jobs.map((j) => <div key={j.name}><small>{j.name}</small><div className="meter"><i style={{ width: `${j.busy}%` }} /></div><small>{percent(j.busy)}</small></div>)}
      </div>
    </Card>
  )
}
