import { percent, bytes } from '../format'
import { gpuOf, type Gpu, type GpuModel } from '../probe/graphics'
import type { Observed } from '../probe/monitor'
import { useMonitor } from '../monitor'
import { useApp } from '../store'
import { Legend } from './Chart'
import { Card, Fact, Head, Lines, mhz } from './Monitor'

/** Whether there is a GPU the app knows something about. */
export const hasGpu = (model: string | null, now: Observed | null) => !!gpuOf(model) || now?.gpu.busy != null

const speed = (n: number | undefined) => (n === undefined ? null : n > 0 ? mhz(n) : 'asleep')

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
          <h3>{model?.name ?? 'Graphics chip'}</h3>
          <p>{model ? `Sits in the ${model.chip}, the same chip as the CPU. ` : ''}It has no memory of its own and uses the RAM.</p>
          <p className="chips">
            {cores && <span>{cores} cores{groups ? ` in ${groups} groups` : ''}</span>}
            {model && <span>{model.speaks}</span>}
            {chip?.drivers.map((d) => <span key={d}>Driver {d}</span>)}
          </p>
        </div>
        <dl>
          {gpu.busy !== null && <div><dt>In use</dt><dd>{percent(gpu.busy)}</dd></div>}
          {clocks.v3d !== undefined && <div><dt>3D part</dt><dd>{speed(clocks.v3d)}</dd></div>}
          {clocks.core !== undefined && <div><dt>Core</dt><dd>{speed(clocks.core)}</dd></div>}
        </dl>
      </section>
      {!answers && now.chip && <p className="note">The GPU did not answer {user}. {limited ? 'Click "Show everything" above, or add the user to the group "video".' : 'The device lacks the program vcgencmd, or may not use it.'}</p>}
      {gpu.busy !== null && <InUse now={now} gpu={gpu} />}
      {answers && <Speeds now={now} model={model} />}
      <dl className="facts">
        {speed(clocks.h264) && <Fact name="Video part">{speed(clocks.h264)}</Fact>}
        {speed(clocks.isp) && <Fact name="Camera part">{speed(clocks.isp)}</Fact>}
        {gpu.volts && <Fact name="Voltage">{gpu.volts.toFixed(2)} V</Fact>}
        {last && last.temperature !== null && <Fact name="Temperature" title="CPU and GPU share one chip and one sensor.">{last.temperature.toFixed(1)} °C</Fact>}
        {chip?.reserved && <Fact name="Only for the GPU" title="This part of the RAM belongs to the GPU. Programs can't use it.">{bytes(chip.reserved, 1024)}</Fact>}
        {now.sharedMemory > 0 && <Fact name="Can take from RAM" title="Linux clears this part of the RAM when the GPU, a camera or a screen needs it. Until then, programs use it.">{bytes(now.sharedMemory, 1024)}</Fact>}
        {gpu.used !== null && <Fact name="Pictures in RAM">{bytes(gpu.used, 1024)}</Fact>}
        {chip?.firmware && <Fact name="Firmware from">{chip.firmware}</Fact>}
      </dl>
      <div className="cards two">
        <Card title="Screens">
          <ul className="rows">
            {gpu.screens.map((s) => <li key={s.name}><span><b>{s.name}</b></span><small>{s.on ? (s.size ?? 'connected') : 'nothing connected'}</small></li>)}
            {gpu.screens.length === 0 && <li className="none">The device names no screens. That is normal if it runs without a desktop.</li>}
          </ul>
        </Card>
        <Card title="Video formats the chip can handle">
          <ul className="rows">
            {chip?.codecs.map((c) => <li key={c.name}><span><b>{c.name}</b></span><small>{c.on ? 'yes' : 'no'}</small></li>)}
            {!chip?.codecs.length && <li className="none">{chip ? 'The device does not say.' : 'Collecting…'}</li>}
          </ul>
        </Card>
      </div>
      {gpu.busy === null && now.samples.length > 0 && <p className="foot">This GPU does not tell how busy it is. Only the Raspberry Pi 4 and later count that.</p>}
    </>
  )
}

function Speeds({ now, model }: { now: Observed; model: GpuModel | null }) {
  const { v3d = 0, core = 0 } = now.gpu.clocks
  const top = Math.max(model?.v3d ?? 0, model?.core ?? 0, v3d, core, ...now.samples.map((s) => Math.max(s.v3d ?? 0, s.core ?? 0)))
  return (
    <Card title="Frequency" value={<Legend items={[{ name: '3D part', tone: 1, value: mhz(v3d) }, { name: 'Core', tone: 2, value: mhz(core) }]} />}>
      <Lines now={now} label="Frequency of the GPU" height={130} max={top || 1} format={mhz} lines={[{ name: '3D part', tone: 1, of: (s) => s.v3d ?? 0 }, { name: 'core', tone: 2, of: (s) => s.core ?? 0 }]} />
      {model && <p className="foot">Normal top speed: {mhz(model.v3d)} for the 3D part, {mhz(model.core)} for the core, which also feeds the RAM. The app reads this less often than the rest, to keep the device free.</p>}
    </Card>
  )
}

function InUse({ now, gpu }: { now: Observed; gpu: Gpu }) {
  return (
    <Card title="In use" value={percent(gpu.busy ?? 0)}>
      <Lines now={now} label="GPU use" height={130} max={100} format={percent} lines={[{ name: 'GPU', tone: 1, of: (s) => s.gpu ?? 0 }]} />
      <div className="core-bars wide">
        {gpu.jobs.map((j) => <div key={j.name}><small>{j.name}</small><div className="meter"><i style={{ width: `${j.busy}%` }} /></div><small>{percent(j.busy)}</small></div>)}
      </div>
    </Card>
  )
}

/** The chip seen from above. As many of its cores shine as it is busy, or all alike if it does not tell. Without a known number of cores, ten bars show the use. */
function Die({ cores, groups, busy }: { cores: number | null; groups: number | null; busy: number | null }) {
  const count = cores ?? 10
  const columns = cores ? (groups ?? 1) : 1
  const rows = Math.ceil(count / columns)
  const lit = busy === null ? null : busy <= 0 ? 0 : Math.max(1, Math.round((busy / 100) * count))
  return (
    <svg className={lit === null ? 'die' : 'die counts'} viewBox="0 0 120 120" role="img" aria-label={cores ? `A chip with ${cores} cores` : 'A chip'}>
      {Array.from({ length: 9 }, (_, i) => 20 + i * 10).flatMap((p) => [<rect key={`t${p}`} className="pin" x={p - 2} y="3" width="4" height="8" rx="1" />, <rect key={`b${p}`} className="pin" x={p - 2} y="109" width="4" height="8" rx="1" />, <rect key={`l${p}`} className="pin" y={p - 2} x="3" height="4" width="8" rx="1" />, <rect key={`r${p}`} className="pin" y={p - 2} x="109" height="4" width="8" rx="1" />])}
      <rect className="body" x="9" y="9" width="102" height="102" rx="11" />
      <circle className="mark" cx="19" cy="19" r="2.2" />
      {Array.from({ length: count }, (_, i) => {
        const [column, row] = [i % columns, Math.floor(i / columns)]
        const [w, h] = [76 / columns, 76 / rows]
        return <rect key={i} className={lit !== null && count - i <= lit ? 'cell on' : 'cell'} x={22 + column * w + 2.5} y={22 + row * h + 1.8} width={w - 5} height={h - 3.6} rx="2.5" />
      })}
    </svg>
  )
}
