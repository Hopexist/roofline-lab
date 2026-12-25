import { Fragment, useState } from 'react'
import { bandwidth, num, percent, precisionLabel, rate, time } from '../core/format.ts'
import { kernelWork } from '../core/kernels.ts'
import { analyze, isChanged, NO_CHANGE, type WhatIf } from '../core/roofline.ts'
import { CHIPS } from '../data/chips.ts'
import { STARTER_KERNELS } from '../data/presets.ts'
import { chipColor, resultKey, type Result } from './model.ts'
import { Readout } from './Readout.tsx'

const CONTROLS: { key: keyof WhatIf; label: string }[] = [
  { key: 'flops', label: 'FLOPs' },
  { key: 'bytes', label: 'Bytes' },
  { key: 'bandwidth', label: 'Bandwidth' },
  { key: 'peak', label: 'Peak' },
]

export function WhatIfPanel({ value, onChange }: { value: WhatIf; onChange: (w: WhatIf) => void }) {
  return (
    <section className="what-if" aria-labelledby="what-if">
      <h2 id="what-if">What if</h2>
      {CONTROLS.map(({ key, label }) => (
        <label key={key}>
          <span>
            {label} <b>× {num(value[key], 3)}</b>
          </span>
          <input
            type="range"
            min={-3}
            max={3}
            step={0.25}
            value={Math.log2(value[key])}
            aria-valuetext={`times ${num(value[key], 3)}`}
            onChange={(e) => onChange({ ...value, [key]: Number((2 ** Number(e.target.value)).toPrecision(4)) })}
          />
        </label>
      ))}
      <button type="button" onClick={() => onChange(NO_CHANGE)} disabled={!isChanged(value)}>
        Reset
      </button>
    </section>
  )
}

const saxpy = kernelWork(STARTER_KERNELS[0]!)

/** The numbers come from the model, so this text cannot drift from the chart. */
export function Guide({ onTry }: { onTry: (whatIf: WhatIf) => void }) {
  const chip = CHIPS[0]!
  const now = analyze(chip, saxpy)
  if (now.status !== 'ok') return null
  return (
    <section className="guide" aria-labelledby="guide">
      <h2 id="guide">Why SAXPY cannot use an H100’s compute</h2>
      <ol>
        <li>
          SAXPY does 2 FLOPs per element and moves 12 bytes to do them. That is {num(now.oi, 3)} FLOPs for each byte, which is where its line stands on the chart.
        </li>
        <li>
          An H100 needs {num(now.balance, 3)} FLOPs per byte to keep its FP32 units busy. At {bandwidth(now.bandwidth)}, memory can feed SAXPY at most {rate(now.attainable)}. That is{' '}
          {percent(now.fractionOfPeak, 2)} of peak.
        </li>
        <li>
          So a faster chip does not help, but faster memory does. Try both and watch the point.
          <span className="actions">
            <button type="button" onClick={() => onTry({ ...NO_CHANGE, peak: 2 })}>
              Double the peak
            </button>
            <button type="button" onClick={() => onTry({ ...NO_CHANGE, bandwidth: 2 })}>
              Double the bandwidth
            </button>
          </span>
        </li>
      </ol>
    </section>
  )
}

interface TableProps {
  results: Result[]
  selected: string | null
  changed: boolean
  onSelect: (r: Result) => void
}

export function ResultsTable({ results, selected, changed, onSelect }: TableProps) {
  const [opened, setOpened] = useState<string | null>(null)
  return (
    <div className="scroll" role="region" aria-label="Results table" tabIndex={0}>
      <table>
        <thead>
          <tr>
            <th scope="col">Kernel</th>
            <th scope="col">Chip</th>
            <th scope="col" className="n">OI, FLOP/byte</th>
            <th scope="col" className="n">Attainable, at best</th>
            <th scope="col" className="n">Of peak</th>
            <th scope="col">Bound</th>
            <th scope="col" className="n">Min time</th>
            <th scope="col">
              <span className="sr">Working</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {results.map((r, i) => {
            const a = r.analysis
            const key = resultKey(r)
            const open = key === opened
            const first = results[i - 1]?.kernel !== r.kernel
            return (
              <Fragment key={key}>
                <tr className={`${first ? 'first' : ''}${key === selected ? ' on' : ''}`}>
                  <th scope="row">
                    <span className={first ? '' : 'sr'}>
                      {r.name} <small>{precisionLabel(r.work.precision)}</small>
                    </span>
                  </th>
                  <td className="chip-cell">
                    <i className="swatch" style={{ background: chipColor(r.chip.id) }} />
                    {r.chip.shortName}
                  </td>
                  <td className="n">{a.status === 'copy' ? 'none' : num(a.oi)}</td>
                  {a.status === 'ok' ? (
                    <>
                      <td className="n">
                        <b>{rate(a.attainable)}</b>
                      </td>
                      <td className="n">{percent(a.fractionOfPeak)}</td>
                      <td>{a.bound}</td>
                      <td className="n">{time(a.minTime)}</td>
                    </>
                  ) : a.status === 'copy' ? (
                    <>
                      <td colSpan={3}>Pure copy, not on the chart</td>
                      <td className="n">{time(a.minTime)}</td>
                    </>
                  ) : (
                    <td colSpan={4}>No {precisionLabel(a.precision)} {a.unit} ceiling on record</td>
                  )}
                  <td>
                    <button type="button" aria-expanded={open} aria-label={`${open ? 'Hide' : 'Show'} working for ${r.name} on ${r.chip.shortName}`} onClick={() => {
                        setOpened(open ? null : key)
                        if (!open) onSelect(r)
                      }}
                    >
                      {open ? 'Hide working' : 'Show working'}
                    </button>
                  </td>
                </tr>
                {open && (
                  <tr className="working">
                    <td colSpan={8}>
                      <Readout result={r} changed={changed} />
                    </td>
                  </tr>
                )}
              </Fragment>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export function ChipSources() {
  return (
    <details className="chip-sources">
      <summary>Every chip number and its source</summary>
      <p>All rates are dense. Several vendor pages print figures that assume sparsity; the note says how each was read.</p>
      <div className="scroll" role="region" aria-label="Chip sources table" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th scope="col">Chip</th>
              <th scope="col">Figure</th>
              <th scope="col" className="n">Value</th>
              <th scope="col">How it was read</th>
              <th scope="col">Source</th>
            </tr>
          </thead>
          <tbody>
            {CHIPS.flatMap((chip) =>
              [
                { figure: 'Memory bandwidth', value: bandwidth(chip.memory.bytesPerSec), s: chip.memory },
                ...chip.ceilings.map((c) => ({ figure: `${precisionLabel(c.precision)} ${c.unit} peak`, value: rate(c.flopsPerSec), s: c })),
              ].map(({ figure, value, s }, i) => (
                <tr key={chip.id + figure} className={i === 0 ? 'first' : ''}>
                  <th scope="row">
                    <span className={i === 0 ? '' : 'sr'}>
                      {chip.shortName} <small>{chip.variant}</small>
                    </span>
                  </th>
                  <td>{figure}</td>
                  <td className="n">{value}</td>
                  <td className="note">{s.note}</td>
                  <td>
                    <a href={s.sourceUrl} target="_blank" rel="noreferrer">
                      {new URL(s.sourceUrl).hostname}
                      <span className="sr">
                        , {chip.shortName} {figure}
                      </span>
                    </a>
                    , {s.retrieved}
                  </td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </div>
    </details>
  )
}
