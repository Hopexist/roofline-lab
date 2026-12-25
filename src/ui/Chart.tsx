import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react'
import { num, precisionLabel, sentence, si } from '../core/format.ts'
import { attainableRate, balancePoint, type Point } from '../core/roofline.ts'
import { decades, logScale, placeFlags, spread, type LogScale } from './layout.ts'
import { chipColor, resultKey, type Result, type Roof } from './model.ts'

interface Props {
  svgRef: RefObject<SVGSVGElement | null>
  results: Result[]
  /** The unchanged results, shown faintly while a what-if is active. */
  baseline: Result[] | null
  roofs: Roof[]
  baseRoofs: Roof[] | null
  active: Result | undefined
  onHover: (r: Result | null) => void
  onSelect: (r: Result) => void
}

type Plotted = Result & { analysis: Point }
const isPlotted = (r: Result): r is Plotted => r.analysis.status === 'ok'
const textWidth = (s: string) => s.length * 7.2
const shorten = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s)
const range = (lo: number, hi: number) => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i)

export function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current!
    setWidth(el.clientWidth)
    const observer = new ResizeObserver(() => setWidth(el.clientWidth))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return [ref, width] as const
}

export function Chart(props: Props) {
  const [ref, width] = useWidth()
  return (
    <div className="chart" ref={ref}>
      {width > 0 && <Plot {...props} width={width} />}
    </div>
  )
}

function Plot({ svgRef, results, baseline, roofs, baseRoofs, active, onHover, onSelect, width }: Props & { width: number }) {
  const plotted = results.filter(isPlotted)
  const narrow = width < 560
  const allRoofs = [...roofs, ...(baseRoofs ?? [])]
  const allPoints = [...plotted, ...(baseline ?? []).filter(isPlotted)].map((r) => r.analysis)

  // One label per flat line: the chip, plus the precision or unit only where that tells two lines apart.
  const precisions = new Set(roofs.flatMap((r) => r.ceilings.map((c) => c.precision)))
  const roofLabels = roofs.flatMap(({ chip, ceilings }) =>
    [...new Set(ceilings.map((c) => c.flopsPerSec))].map((peak) => {
      const here = ceilings.filter((c) => c.flopsPerSec === peak)
      const names = here.map((c) => {
        const split = ceilings.some((o) => o.precision === c.precision && o.flopsPerSec !== peak)
        return (precisions.size > 1 ? ` ${precisionLabel(c.precision)}` : '') + (split ? ` ${c.unit}` : '')
      })
      return { chip, peak, text: chip.shortName + [...new Set(names)].join(',') }
    }),
  )

  const left = narrow ? 42 : 58
  const right = Math.min(170, Math.max(24, ...roofLabels.map((l) => textWidth(l.text) + 24)))
  const x0 = left
  const x1 = Math.max(left + 60, width - right)

  const balances = allRoofs.flatMap((r) => r.ceilings.map((c) => balancePoint(c.flopsPerSec, r.chip.memory.bytesPerSec)))
  const [xLo, xHi] = decades([...allPoints.map((p) => p.oi), ...balances], [-2, 3])
  const x = logScale(xLo, xHi, x0, x1)
  const px = (oi: number) => (oi === Infinity ? x1 : x(oi))

  const cursors = [...new Map(plotted.map((r) => [r.kernel, { kernel: r.kernel, name: r.name, oi: r.analysis.oi }])).values()]
  const flagText = cursors.map((c) => shorten(c.name, narrow ? 15 : 28) + (c.oi === Infinity ? ' (∞)' : ''))
  const flags = placeFlags(cursors.map((c, i) => ({ x: px(c.oi), width: textWidth(flagText[i]!) })), width)
  const rows = Math.max(0, ...flags.map((f) => f.row)) + 1

  const top = 10 + rows * 17
  const bottom = 46
  const height = Math.round(Math.min(620, Math.max(narrow ? 330 : 400, width * 0.56))) + rows * 17
  const y0 = height - bottom
  const [yLo, yHi] = decades(
    [...allPoints.flatMap((p) => [p.attainable, p.achieved ?? p.attainable]), ...allRoofs.flatMap((r) => r.ceilings.map((c) => c.flopsPerSec))],
    [11, 15],
  )
  const y = logScale(yLo, yHi, y0, top)
  const at = (p: Point) => [px(p.oi), y(p.attainable)] as const

  const spots = spread(roofLabels.map((l) => y(l.peak)), 15, top + 4, y0 - 4)

  function nearest(e: PointerEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    const [mx, my] = [e.clientX - box.left, e.clientY - box.top]
    let best: Plotted | null = null
    let bestDistance = 32
    for (const r of plotted) {
      const [cx, cy] = at(r.analysis)
      const d = Math.hypot(cx - mx, cy - my)
      if (d < bestDistance) [best, bestDistance] = [r, d]
    }
    return best
  }

  // One tab stop for the whole chart: arrows move between chips (up, down) and kernels (left, right).
  const tabStop = plotted.find((r) => active && resultKey(r) === resultKey(active)) ?? plotted[0]
  function onKeyDown(e: KeyboardEvent, from: Plotted) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onSelect(from)
      return
    }
    const vertical = e.key === 'ArrowUp' || e.key === 'ArrowDown'
    const sign = e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 1
    if (!vertical && e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    const group = plotted.filter((r) => (vertical ? r.kernel === from.kernel : r.chip.id === from.chip.id))
    const place = (r: Plotted) => at(r.analysis)[vertical ? 1 : 0]
    const order = group.sort((a, b) => place(a) - place(b) || a.kernel - b.kernel)
    const next = order[order.findIndex((r) => resultKey(r) === resultKey(from)) + sign]
    if (!next) return
    onSelect(next)
    svgRef.current?.querySelector<SVGGElement>(`[data-key="${resultKey(next)}"]`)?.focus()
  }

  return (
    <svg
      ref={svgRef}
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="group"
      aria-label="Roofline chart. Horizontal axis: operational intensity in FLOP per byte. Vertical axis: attainable rate in FLOP per second. Both are logarithmic. Use the arrow keys to move between points."
      onPointerMove={(e) => onHover(nearest(e))}
      onPointerLeave={() => onHover(null)}
      onClick={(e) => {
        const hit = nearest(e as unknown as PointerEvent<SVGSVGElement>)
        if (hit) onSelect(hit)
      }}
    >
      <defs>
        <clipPath id="plot">
          <rect x={x0} y={top} width={x1 - x0} height={y0 - top} />
        </clipPath>
      </defs>
      <rect className="sheet" x={x0} y={top} width={x1 - x0} height={y0 - top} />
      <Grid x={x} y={y} x0={x0} x1={x1} y0={y0} top={top} />

      {cursors.map((c, i) => {
        const cx = px(c.oi)
        const flag = flags[i]!
        const fy = top - 6 - flag.row * 17
        return (
          <g key={c.kernel} className={`cursor${active?.kernel === c.kernel ? ' on' : ''}`}>
            <line x1={cx} x2={cx} y1={y0} y2={fy - 9} />
            <text x={flag.side === 'right' ? cx + 6 : cx - 6} y={fy} textAnchor={flag.side === 'right' ? 'start' : 'end'}>
              {flagText[i]}
            </text>
          </g>
        )
      })}

      <g clipPath="url(#plot)">
        {baseRoofs?.map((r) => <RoofLines key={r.chip.id} roof={r} x={x} y={y} x1={x1} className="roof ghost" />)}
        {roofs.map((r) => <RoofLines key={r.chip.id} roof={r} x={x} y={y} x1={x1} className="roof" />)}
      </g>
      {roofs.flatMap(({ chip, ceilings }) =>
        ceilings.map((c) => {
          const oi = balancePoint(c.flopsPerSec, chip.memory.bytesPerSec)
          return (
            <rect
              key={`${chip.id}${c.precision}${c.unit}`}
              className="knee"
              x={x(oi) - 4}
              y={y(c.flopsPerSec) - 4}
              width={8}
              height={8}
              transform={`rotate(45 ${x(oi)} ${y(c.flopsPerSec)})`}
              style={{ stroke: chipColor(chip.id) }}
            >
              <title>{`${chip.shortName} balance point: ${num(oi, 4)} FLOP/byte`}</title>
            </rect>
          )
        }),
      )}
      {roofLabels.map((l, i) => {
        const ly = y(l.peak)
        return (
          <g key={`${l.text}${i}`} className="roof-label">
            <path d={`M${x1} ${ly}L${x1 + 12} ${spots[i]}`} style={{ stroke: chipColor(l.chip.id) }} />
            <text x={x1 + 16} y={spots[i]! + 4}>
              {l.text}
            </text>
          </g>
        )
      })}

      {active && isPlotted(active) && <Reading r={active} x={px} y={y} x0={x0} y0={y0} narrow={narrow} />}

      {baseline?.filter(isPlotted).map((r) => {
        const [cx, cy] = at(r.analysis)
        return <circle key={resultKey(r)} className="point ghost" cx={cx} cy={cy} r={4} style={{ stroke: chipColor(r.chip.id) }} />
      })}
      {plotted.map((r) => {
        const [cx, cy] = at(r.analysis)
        const on = active !== undefined && resultKey(r) === resultKey(active)
        const { achieved } = r.analysis
        const my = achieved === undefined ? cy : y(achieved)
        return (
          <g
            key={resultKey(r)}
            data-key={resultKey(r)}
            className={`point${on ? ' on' : ''}`}
            role="button"
            tabIndex={r === tabStop ? 0 : -1}
            aria-pressed={on}
            aria-label={`${r.name}. ${sentence(r.analysis, r.chip.shortName)}`}
            onKeyDown={(e) => onKeyDown(e, r)}
            // Assistive technology clicks without a pointer, so the coordinates mean nothing.
            onClick={(e) => e.detail === 0 && onSelect(r)}
            style={{ color: chipColor(r.chip.id) }}
          >
            {achieved !== undefined && (
              <g className="measured">
                <line x1={cx} x2={cx} y1={cy} y2={my} />
                <path d={`M${cx - 5} ${my}h10M${cx} ${my - 5}v10`} />
              </g>
            )}
            <g className="mover" style={{ transform: `translate(${cx}px, ${cy}px)` }}>
              <circle className="ring" r={11} />
              <circle className="dot" r={5.5} />
            </g>
          </g>
        )
      })}
    </svg>
  )
}

function Grid({ x, y, x0, x1, y0, top }: { x: LogScale; y: LogScale; x0: number; x1: number; y0: number; top: number }) {
  const minors = [2, 3, 4, 5, 6, 7, 8, 9]
  const xs = range(x.lo, x.hi)
  const ys = range(y.lo, y.hi)
  // Drop the fine lines and thin the labels when decades get too small to read.
  const xStep = Math.ceil(44 / ((x1 - x0) / (x.hi - x.lo)))
  const yStep = Math.ceil(18 / ((y0 - top) / (y.hi - y.lo)))
  const fine = (scale: LogScale, decadesShown: number[], step: number) =>
    step > 1 ? [] : decadesShown.slice(0, -1).flatMap((d) => minors.map((m) => scale(m * 10 ** d)))
  const tick = (d: number) => (d >= -3 && d < 5 ? num(10 ** d) : `1e${d}`)
  return (
    <g className="grid">
      <path className="fine" d={fine(x, xs, xStep).map((v) => `M${v} ${top}V${y0}`).join('') + fine(y, ys, yStep).map((v) => `M${x0} ${v}H${x1}`).join('')} />
      <path className="major" d={xs.map((d) => `M${x(10 ** d)} ${top}V${y0}`).join('') + ys.map((d) => `M${x0} ${y(10 ** d)}H${x1}`).join('')} />
      {xs.map((d, i) => i % xStep === 0 && <text key={d} x={x(10 ** d)} y={y0 + 16} textAnchor="middle">{tick(d)}</text>)}
      {ys.map((d, i) => i % yStep === 0 && <text key={d} x={x0 - 7} y={y(10 ** d) + 4} textAnchor="end">{si(10 ** d, '').trim()}</text>)}
      <text className="axis" x={x0} y={y0 + 36}>
        {x1 - x0 > 430 ? 'Across: operational intensity, FLOP/byte. Up: attainable FLOP/s.' : 'Operational intensity, FLOP/byte'}
      </text>
      <text className="axis" x={2} y={top - 13}>
        FLOP/s
      </text>
    </g>
  )
}

function RoofLines({ roof: { chip, ceilings }, x, y, x1, className }: { roof: Roof; x: LogScale; y: LogScale; x1: number; className: string }) {
  const bw = chip.memory.bytesPerSec
  const start = 10 ** x.lo
  const highest = ceilings[0]!.flopsPerSec
  const flats = ceilings.map((c) => `M${x(balancePoint(c.flopsPerSec, bw))} ${y(c.flopsPerSec)}H${x1}`).join('')
  return (
    <path className={className} style={{ stroke: chipColor(chip.id) }} d={`M${x(start)} ${y(attainableRate(start, highest, bw))}L${x(balancePoint(highest, bw))} ${y(highest)}${flats}`} />
  )
}

/** The path from the axis, up the cursor, to the roof that limits the point, with the values read off both axes. */
function Reading({ r, x, y, x0, y0, narrow }: { r: Plotted; x: (v: number) => number; y: LogScale; x0: number; y0: number; narrow: boolean }) {
  const p = r.analysis
  const [cx, cy] = [x(p.oi), y(p.attainable)]
  const [kx, ky] = [x(p.balance), y(p.peak)]
  const xTag = p.oi === Infinity ? '∞' : num(p.oi, 3)
  const yTag = si(p.attainable, '', narrow ? 2 : 3)
  const w = textWidth(xTag) + 12
  const color = chipColor(r.chip.id)
  const memory = p.bound === 'memory'
  return (
    <g className="reading" key={resultKey(r)}>
      <path className="lead" pathLength={1} d={`M${cx} ${y0}V${cy}`} />
      <path className="lead" pathLength={1} d={`M${cx} ${cy}H${x0}`} />
      <path className="limit" pathLength={1} style={{ stroke: color }} d={memory ? `M${cx} ${cy}L${kx} ${ky}` : `M${cx} ${cy}H${kx}`} />
      <rect className="tag" x={cx - w / 2} y={y0 + 3} width={w} height={18} />
      <text className="tag-text" x={cx} y={y0 + 16} textAnchor="middle">
        {xTag}
      </text>
      <rect className="tag" x={0} y={cy - 9} width={x0 - 2} height={18} />
      <text className="tag-text" x={x0 - 7} y={cy + 4} textAnchor="end">
        {yTag}
      </text>
    </g>
  )
}
