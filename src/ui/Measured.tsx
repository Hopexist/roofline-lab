import type { ReactNode } from 'react'
import { bandwidth, num, rate } from '../core/format.ts'
import { DATASHEET_BANDWIDTH, MEASURED_CHIP, MEASURED_RUNS } from '../data/measured.ts'
import { useWidth } from './Chart.tsx'
import { chipColor } from './model.ts'

const REPO = 'https://github.com/Hopexist/roofline-lab'
const GEMM = MEASURED_RUNS.filter((r) => r.bound === 'compute')
const RISING = MEASURED_RUNS.find((r) => r.name === 'GEMM 2048')!
const HEIGHT = 270
const [LEFT, RIGHT, TOP, BOTTOM] = [34, 12, 16, HEIGHT - 44]

interface FrameProps {
  label: string
  axis: string
  columns: string[]
  ticks: number[]
  children: (x: (column: number) => number, y: (value: number) => number) => ReactNode
}

/** A small linear chart with one column per run. x takes a column position, so 0.5 is the middle of the first. */
function Frame({ label, axis, columns, ticks, children }: FrameProps) {
  const [ref, width] = useWidth()
  const step = Math.max(1, width - LEFT - RIGHT) / columns.length
  const x = (column: number) => LEFT + column * step
  const y = (value: number) => BOTTOM - (value / ticks.at(-1)!) * (BOTTOM - TOP)
  return (
    <div className="chart sweep" ref={ref}>
      {width > 0 && (
        <svg width={width} height={HEIGHT} role="img" aria-label={label}>
          <g className="grid">
            <path className="major" d={ticks.map((t) => `M${LEFT} ${y(t)}H${x(columns.length)}`).join('')} />
            {ticks.map((t) => (
              <text key={t} x={LEFT - 7} y={y(t) + 4} textAnchor="end">
                {t}
              </text>
            ))}
            {columns.map((c, i) => c && <text key={i} x={x(i + 0.5)} y={BOTTOM + 18} textAnchor="middle">{c}</text>)}
            <text className="axis" x={LEFT} y={BOTTOM + 37}>
              {axis}
            </text>
          </g>
          {children(x, y)}
        </svg>
      )}
    </div>
  )
}

const T = (v: number) => v / 1e12
const pct = (fraction: number) => `${(fraction * 100).toFixed(1)}%`
const color = { stroke: chipColor(MEASURED_CHIP.id) }

const ClockFigure = () => (
  <article>
    <h3>GEMM against two roofs</h3>
    <p>
      The solid line is the published roof. The dashed line is a clock-adjusted estimate: the published peak × recorded SM clock ÷ 1590 MHz. Each clock is one reading from a separate pass, not from the timed runs.
    </p>
    <Frame
      label={`GEMM on T4. Published roof ${rate(GEMM[0]!.attainable)}. ${GEMM.map((r) => `${r.name}: measured ${rate(r.achieved, 3)}, clock-adjusted roof ${rate(r.adjustedPeak, 3)}`).join('. ')}.`}
      axis="Across: matrix size. Up: TFLOP/s."
      columns={GEMM.map((r) => r.name.replace('GEMM ', ''))}
      ticks={[0, 2, 4, 6, 8, 10]}
    >
      {(x, y) => (
        <>
          <path className="roof" style={color} d={`M${x(0)} ${y(T(GEMM[0]!.attainable))}H${x(3)}`} />
          <text x={x(0) + 6} y={y(T(GEMM[0]!.attainable)) - 8}>
            Published roof, {num(T(GEMM[0]!.attainable))}
          </text>
          <text x={x(0) + 6} y={y(5.4)}>
            Clock-adjusted roof, estimate
          </text>
          {GEMM.map((r, i) => (
            <g key={r.name}>
              <path className="roof adjusted" style={color} d={`M${x(i)} ${y(T(r.adjustedPeak))}H${x(i + 1)}`} />
              <text x={x(i + 0.5)} y={y(T(r.adjustedPeak)) - 8} textAnchor="middle">
                {T(r.adjustedPeak).toFixed(2)}
              </text>
              <circle className="here" cx={x(i + 0.5)} cy={y(T(r.achieved))} r={5} />
              <text x={x(i + 0.5)} y={y(T(r.achieved)) + 22} textAnchor="middle">
                {T(r.achieved).toFixed(2)} measured
              </text>
            </g>
          ))}
        </>
      )}
    </Frame>
    <ul>
      {GEMM.map((r) => (
        <li key={r.name}>
          {r.name}: {r.clock} MHz, {pct(r.shareOfAdjusted)} of the clock-adjusted roof, {pct(r.efficiency)} of the published one.
        </li>
      ))}
    </ul>
  </article>
)

const SampleFigure = () => (
  <article>
    <h3>GEMM 2048 slowed down while it was timed</h3>
    <p>
      The 20 runs in order. They start at {num(RISING.samplesMs[0]!, 3)} ms and settle near 4.8 ms, so the median describes the throttled state. The GPU reported its power cap in the separate pass, which is a likely cause. No clock was recorded for each run.
    </p>
    <Frame
      label={`The 20 timed runs of GEMM 2048 in order, in milliseconds: ${RISING.samplesMs.map((s) => s.toFixed(2)).join(', ')}. Median ${num(RISING.medianMs, 4)}.`}
      axis="Across: run, in order. Up: milliseconds."
      columns={RISING.samplesMs.map((_, i) => ((i + 1) % 5 === 0 || i === 0 ? String(i + 1) : ''))}
      ticks={[0, 2, 4, 6]}
    >
      {(x, y) => (
        <>
          <path className="roof adjusted" style={{ stroke: 'var(--ink-2)' }} d={`M${x(0)} ${y(RISING.medianMs)}H${x(20)}`} />
          <text x={x(0) + 6} y={y(5.3)}>
            Median {num(RISING.medianMs, 4)} ms, throttled state
          </text>
          {RISING.samplesMs.map((s, i) => (
            <circle key={i} className="here" cx={x(i + 0.5)} cy={y(s)} r={5} />
          ))}
        </>
      )}
    </Frame>
  </article>
)

export function Measured({ onLoad }: { onLoad: () => void }) {
  return (
    <section className="explore" aria-labelledby="measured">
      <h2 id="measured">Measured on T4</h2>
      <p>
        Twelve FP32 runs on a Colab T4, each the median of 20. These are the only measured times that come with the app. Every other chip is theoretical.{' '}
        <a href={`${REPO}#measured-on-t4`}>Why each one falls short</a>
      </p>
      <p className="actions">
        <button type="button" onClick={onLoad}>
          Replace the chart with these runs
        </button>
      </p>
      <div className="scroll" role="region" aria-label="Measured on T4 table" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th scope="col">Kernel</th>
              <th scope="col" className="n">Attainable, at best</th>
              <th scope="col" className="n">Measured</th>
              <th scope="col" className="n">Efficiency</th>
              <th scope="col" className="n">Efficiency at 300 GB/s</th>
            </tr>
          </thead>
          <tbody>
            {MEASURED_RUNS.map((r) => (
              <tr key={r.name}>
                <th scope="row">
                  {r.name}
                </th>
                <td className="n">{rate(r.attainable, 4)}</td>
                <td className="n">
                  {rate(r.achieved, 4)}
                  {r === RISING && <small className="beside">throttled state, see below</small>}
                </td>
                <td className="n">
                  <b>{pct(r.efficiency)}</b>
                </td>
                <td className="n">{r.bound === 'compute' ? 'no change' : pct(r.efficiencyAtDatasheet)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        NVIDIA’s <a href={MEASURED_CHIP.memory.sourceUrl}>product page</a> prints 320+ GB/s for the T4 and its <a href={DATASHEET_BANDWIDTH.sourceUrl}>datasheet</a> prints {bandwidth(DATASHEET_BANDWIDTH.bytesPerSec)}. The chart uses 320. The last column shows the other figure, which matters only to memory-bound kernels.
      </p>
      <div className="sweeps">
        <ClockFigure />
        <SampleFigure />
      </div>
    </section>
  )
}
