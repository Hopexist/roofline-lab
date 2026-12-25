import { bandwidth, num, precisionLabel, rate } from '../core/format.ts'
import type { KernelSpec } from '../core/kernels.ts'
import { balancePoint, NO_CHANGE, PRECISIONS, type Chip, type Unit } from '../core/roofline.ts'
import { CHIPS } from '../data/chips.ts'
import { buildResults, chipColor } from './model.ts'

interface Row {
  label: string
  a: number | undefined
  b: number | undefined
  show: (v: number) => string
}

const UNITS: Unit[] = ['vector', 'matrix']

/** Two chips side by side, with published figures only: what-if changes do not apply here. */
export function Compare({ pair, kernels, onPair }: { pair: [string, string]; kernels: KernelSpec[]; onPair: (pair: [string, string]) => void }) {
  const [a, b] = pair.map((id) => CHIPS.find((c) => c.id === id)!) as [Chip, Chip]
  const peak = (chip: Chip, p: string, u: Unit) => chip.ceilings.find((c) => c.precision === p && c.unit === u)?.flopsPerSec
  const peaks = PRECISIONS.flatMap((p) => UNITS.map((u) => ({ name: `${precisionLabel(p)} ${u}`, a: peak(a, p, u), b: peak(b, p, u) }))).filter((r) => r.a ?? r.b)
  const balance = (chip: Chip, value: number | undefined) => value && balancePoint(value, chip.memory.bytesPerSec)

  const results = (id: string) => buildResults([id], kernels, NO_CHANGE)
  const [left, right] = [results(a.id), results(b.id)]
  const attainable = (r: (typeof left)[number] | undefined) => (r?.analysis.status === 'ok' ? r.analysis.attainable : undefined)

  const groups: { title: string; rows: Row[] }[] = [
    { title: 'Memory', rows: [{ label: 'Bandwidth', a: a.memory.bytesPerSec, b: b.memory.bytesPerSec, show: bandwidth }] },
    { title: 'Peak rate, dense', rows: peaks.map((r) => ({ label: r.name, a: r.a, b: r.b, show: rate })) },
    {
      title: 'Balance point, FLOP/byte',
      rows: peaks.map((r) => ({ label: r.name, a: balance(a, r.a), b: balance(b, r.b), show: (v) => num(v, 4) })),
    },
    {
      title: 'Your kernels, attainable at best',
      rows: left.map((r, i) => ({ label: `${r.name}, ${precisionLabel(r.work.precision)}`, a: attainable(r), b: attainable(right[i]), show: rate })),
    },
  ]

  const picker = (index: 0 | 1, chip: Chip) => (
    <label>
      {index ? 'Second chip' : 'First chip'}
      <select value={chip.id} onChange={(e) => onPair(index ? [a.id, e.target.value] : [e.target.value, b.id])}>
        {CHIPS.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </label>
  )

  return (
    <section className="compare" aria-labelledby="compare">
      <h2 id="compare">Compare two chips</h2>
      <div className="pair">
        {picker(0, a)}
        {picker(1, b)}
      </div>
      <div className="scroll" role="region" aria-label="Chip comparison table" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th scope="col">Figure</th>
              {[a, b].map((c, i) => (
                <th scope="col" className="n" key={i}>
                  <i className="swatch" style={{ background: chipColor(c.id) }} />
                  {c.shortName}
                </th>
              ))}
              <th scope="col" className="n">
                {b.shortName} ÷ {a.shortName}
              </th>
            </tr>
          </thead>
          {groups.map(
            ({ title, rows }) =>
              rows.length > 0 && (
                <tbody key={title}>
                  <tr className="first group">
                    <th scope="colgroup" colSpan={4}>
                      {title}
                    </th>
                  </tr>
                  {rows.map((r, i) => (
                    <tr key={i}>
                      <th scope="row">{r.label}</th>
                      <td className="n">{r.a ? r.show(r.a) : 'not on record'}</td>
                      <td className="n">{r.b ? r.show(r.b) : 'not on record'}</td>
                      <td className="n">{r.a && r.b ? `${num(r.b / r.a, 3)}×` : ''}</td>
                    </tr>
                  ))}
                </tbody>
              ),
          )}
        </table>
      </div>
      <p>
        A lower balance point means less OI is needed to reach the peak. A matrix kernel uses the vector peak of its precision where no matrix peak is on record. These are published peaks, so what-if changes do not apply here. The source for each figure is in the table on the chart page.
      </p>
    </section>
  )
}
