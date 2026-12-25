import { num, precisionLabel, si } from '../core/format.ts'
import { BYTES_PER_ELEMENT, kernelWork, type KernelSpec } from '../core/kernels.ts'
import { balancePoint, findCeiling, operationalIntensity } from '../core/roofline.ts'
import { crossover, firstWhole } from '../core/sweep.ts'
import { CHIPS } from '../data/chips.ts'
import { useWidth } from './Chart.tsx'
import { decades, logScale, spread } from './layout.ts'
import { chipColor } from './model.ts'
import type { ViewState } from './urlState.ts'

interface Sweep {
  title: string
  about: string
  axis: string
  slider: string
  /** Range of the input as powers of two. */
  lo: number
  hi: number
  whole: boolean
  show: (x: number) => string
  /** Completes "H100 can turn compute bound …". */
  crossing: (x: number) => string
  spec: (x: number) => KernelSpec
}

const CACHE: Sweep = {
  title: 'GEMM as the cache shrinks',
  about: 'FP32, 4096 cubed. Traffic is a leading-order lower bound for large matrices, so the real OI is lower still.',
  axis: 'Cache size',
  slider: 'Cache size',
  lo: 6,
  hi: 26,
  whole: false,
  show: (x) => si(x * BYTES_PER_ELEMENT.fp32, 'B', 3),
  crossing: (x) => `once the cache holds at least ${si(x * BYTES_PER_ELEMENT.fp32, 'B', 3)}`,
  spec: (x) => ({ kind: 'gemm', precision: 'fp32', params: { n: 4096, cache: x } }),
}
const BATCH: Sweep = {
  title: 'LLM decode as the batch grows',
  about: 'FP16, 7 billion parameters. It ignores KV cache and attention traffic, which grow with the batch, so the real OI is lower.',
  axis: 'Batch size',
  slider: 'Batch size',
  lo: 0,
  hi: 10,
  whole: true,
  show: (x) => num(x),
  crossing: (x) => `from batch ${num(x)} at the earliest`,
  spec: (x) => ({ kind: 'llm', precision: 'fp16', params: { params: 7e9, batch: x } }),
}

function SweepFigure({ sweep, power, chips, full, onPower, onAdd }: { sweep: Sweep; power: number; chips: string[]; full: boolean; onPower: (p: number) => void; onAdd: (k: KernelSpec) => void }) {
  const [ref, width] = useWidth()
  const at = (p: number) => (sweep.whole ? Math.round(2 ** p) : 2 ** p)
  const oiAt = (value: number) => {
    const work = kernelWork(sweep.spec(value))
    return operationalIntensity(work.flops, work.bytes)
  }
  const value = at(power)
  const oi = oiAt(value)
  const { precision, unit } = kernelWork(sweep.spec(value))

  const lines = CHIPS.filter((c) => chips.includes(c.id)).flatMap((chip) => {
    const ceiling = findCeiling(chip, precision, unit)
    if (!ceiling) return []
    const balance = balancePoint(ceiling.flopsPerSec, chip.memory.bytesPerSec)
    const cross = (sweep.whole ? firstWhole : crossover)(oiAt, balance, 2 ** sweep.lo, 2 ** sweep.hi)
    return [{ chip, balance, cross }]
  })

  const [left, right, top, height] = [44, 66, 14, 270]
  const bottom = height - 40
  const x = logScale(Math.log10(2 ** sweep.lo), Math.log10(2 ** sweep.hi), left, Math.max(left + 40, width - right))
  const steps = Array.from({ length: 41 }, (_, i) => at(sweep.lo + ((sweep.hi - sweep.lo) * i) / 40))
  const [yLo, yHi] = decades([...steps.map(oiAt), ...lines.map((l) => l.balance)], [0, 3])
  const y = logScale(yLo, yHi, bottom, top)
  const ticks = Array.from({ length: (sweep.hi - sweep.lo) / 2 + 1 }, (_, i) => sweep.lo + i * 2)
  const every = Math.max(1, Math.ceil((ticks.length * 62) / Math.max(1, width - left - right)))
  const labels = spread(lines.map((l) => y(l.balance)), 15, top + 4, bottom - 4)

  return (
    <article>
      <h3>{sweep.title}</h3>
      <p>{sweep.about}</p>
      <div className="chart sweep" ref={ref}>
        {width > 0 && (
          <svg width={width} height={height} role="img" aria-label={`${sweep.title}. Operational intensity is ${num(oi, 3)} FLOP per byte at ${sweep.show(value)}.`}>
            <g className="grid">
              <path className="major" d={ticks.map((p) => `M${x(2 ** p)} ${top}V${bottom}`).join('') + Array.from({ length: yHi - yLo + 1 }, (_, i) => `M${left} ${y(10 ** (yLo + i))}H${x(2 ** sweep.hi)}`).join('')} />
              {ticks.map((p, i) => i % every === 0 && <text key={p} x={x(2 ** p)} y={bottom + 16} textAnchor="middle">{sweep.show(2 ** p)}</text>)}
              {Array.from({ length: yHi - yLo + 1 }, (_, i) => <text key={i} x={left - 7} y={y(10 ** (yLo + i)) + 4} textAnchor="end">{num(10 ** (yLo + i))}</text>)}
              <text className="axis" x={left} y={bottom + 34}>
                Across: {sweep.axis.toLowerCase()}. Up: OI, FLOP/byte.
              </text>
            </g>
            {lines.map((l, i) => (
              <g key={l.chip.id} className="roof-label">
                <path className="roof" style={{ stroke: chipColor(l.chip.id) }} d={`M${left} ${y(l.balance)}H${x(2 ** sweep.hi)}L${x(2 ** sweep.hi) + 10} ${labels[i]}`} />
                <text x={x(2 ** sweep.hi) + 14} y={labels[i]! + 4}>
                  {l.chip.shortName}
                </text>
              </g>
            ))}
            <polyline className="oi" points={steps.map((s) => `${x(s)},${y(oiAt(s))}`).join(' ')} />
            {lines.map((l) => l.cross !== null && <circle key={l.chip.id} className="cross" cx={x(l.cross)} cy={y(l.balance)} r={5} style={{ stroke: chipColor(l.chip.id) }} />)}
            <g className="cursor on">
              <line x1={x(value)} x2={x(value)} y1={bottom} y2={top} />
            </g>
            <circle className="here" cx={x(value)} cy={y(oi)} r={6} />
          </svg>
        )}
      </div>
      <label>
        {sweep.slider}: <b>{sweep.show(value)}</b>, OI <b>{num(oi, 4)} FLOP/byte</b>
        <input
          type="range"
          min={sweep.lo}
          max={sweep.hi}
          step={0.25}
          value={power}
          aria-valuetext={`${sweep.show(value)}, OI ${num(oi, 4)} FLOP per byte`}
          onChange={(e) => onPower(Number(e.target.value))}
        />
      </label>
      <ul>
        {lines.map(({ chip, balance, cross }) => (
          <li key={chip.id}>
            {chip.shortName} balances at {num(balance, 3)} FLOP/byte for {precisionLabel(precision)}. This kernel{' '}
            {cross === null ? 'stays memory bound over this range.' : cross <= 2 ** sweep.lo ? 'can be compute bound over this whole range.' : `can turn compute bound ${sweep.crossing(cross)}.`}
          </li>
        ))}
      </ul>
      {lines.length === 0 && <p>Pick a chip above the main chart to see where this kernel turns compute bound.</p>}
      <button type="button" disabled={full} onClick={() => onAdd({ ...sweep.spec(value), name: `${sweep.whole ? 'LLM, batch' : 'GEMM, cache'} ${sweep.show(value)}` })}>
        Add this point to the chart
      </button>
    </article>
  )
}

interface Props {
  view: ViewState
  full: boolean
  onChange: (explore: ViewState['explore']) => void
  onAdd: (k: KernelSpec) => void
}

export function Explore({ view: { explore, chips }, full, onChange, onAdd }: Props) {
  return (
    <section className="explore" aria-labelledby="explore">
      <h2 id="explore">When does a kernel turn compute bound?</h2>
      <p>The dark line is the kernel’s OI. Each coloured line is a chip’s balance point. Before the ring where they meet, memory is the limit. Past it, the kernel can be compute bound. These use published peaks and bandwidth, so what-if changes do not apply here.</p>
      {full && <p className="error">The chart is full. Remove a kernel before adding a point.</p>}
      <div className="sweeps">
        <SweepFigure sweep={CACHE} power={explore.cache} chips={chips} full={full} onPower={(cache) => onChange({ ...explore, cache })} onAdd={onAdd} />
        <SweepFigure sweep={BATCH} power={explore.batch} chips={chips} full={full} onPower={(batch) => onChange({ ...explore, batch })} onAdd={onAdd} />
      </div>
    </section>
  )
}
