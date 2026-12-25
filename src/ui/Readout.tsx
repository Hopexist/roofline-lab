import { bandwidth, num, percent, precisionLabel, rate, sentence, si, time } from '../core/format.ts'
import { findCeiling, type Sourced } from '../core/roofline.ts'
import { CHIPS } from '../data/chips.ts'
import type { Result } from './model.ts'

const Source = ({ label, value, source }: { label: string; value: string; source: Sourced }) => (
  <li>
    <a href={source.sourceUrl} target="_blank" rel="noreferrer">
      {label}, {value}
    </a>
    <span>
      {source.note} Read on {source.retrieved}.
    </span>
  </li>
)

/** Everything behind one result: the sentence, the arithmetic, the assumptions and the sources. */
export function Readout({ result, changed }: { result: Result; changed: boolean }) {
  const { analysis: a, work, chip } = result
  // Sources quote what the vendor printed, even while a what-if changes the numbers above.
  const published = CHIPS.find((c) => c.id === chip.id)!
  const ceiling = a.status === 'ok' && findCeiling(published, a.ceiling.precision, a.ceiling.unit)
  return (
    <div className="readout">
      <p className="verdict">{sentence(a, chip.shortName)}</p>
      {a.status === 'ok' && (
        <dl className="sums">
          <div>
            <dt>OI</dt>
            <dd>
              {si(work.flops, 'FLOP')} ÷ {si(work.bytes, 'B')} = <b>{num(a.oi)} FLOP/byte</b>
            </dd>
          </div>
          <div>
            <dt>Memory allows</dt>
            <dd>
              {num(a.oi)} × {bandwidth(a.bandwidth)} = <b>{a.memoryLimit === Infinity ? 'no limit' : rate(a.memoryLimit)}</b>
            </dd>
          </div>
          <div>
            <dt>Compute allows</dt>
            <dd>
              {precisionLabel(a.ceiling.precision)} {a.ceiling.unit} peak = <b>{rate(a.peak)}</b>
            </dd>
          </div>
          <div className="total">
            <dt>Attainable</dt>
            <dd>
              the smaller = <b>{rate(a.attainable)}</b> at best
            </dd>
          </div>
          <div>
            <dt>Minimum time</dt>
            <dd>
              <b>{time(a.minTime)}</b>
            </dd>
          </div>
          {a.efficiency !== undefined && (
            <div>
              <dt>Your measured run</dt>
              <dd>
                {rate(a.achieved!)}, <b>{percent(a.efficiency)}</b> of attainable
              </dd>
            </div>
          )}
        </dl>
      )}
      {a.status === 'ok' && a.efficiency !== undefined && a.efficiency > 1 && (
        <p className="notice" role="status">
          Warning: efficiency is above 100%, which a roofline does not allow. Check the FLOPs, the bytes and the measured time.
        </p>
      )}
      <h3>Assumptions</h3>
      <ul>
        {work.assumptions.map((line) => (
          <li key={line}>{line}</li>
        ))}
        {changed && <li>What-if changes are applied, so the arithmetic above does not use the published numbers below.</li>}
      </ul>
      <h3>Sources</h3>
      <ul className="sources">
        <Source label={`${chip.name} memory bandwidth`} value={bandwidth(published.memory.bytesPerSec)} source={published.memory} />
        {ceiling && <Source label={`${precisionLabel(ceiling.precision)} ${ceiling.unit} peak`} value={rate(ceiling.flopsPerSec)} source={ceiling} />}
      </ul>
    </div>
  )
}
