import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { sentence } from '../core/format.ts'
import { isChanged, NO_CHANGE, type WhatIf } from '../core/roofline.ts'
import { CHIPS } from '../data/chips.ts'
import { MEASURED_CHIP, MEASURED_KERNELS } from '../data/measured.ts'
import { Chart } from './Chart.tsx'
import { Compare } from './Compare.tsx'
import { Explore } from './Explore.tsx'
import { exportCsv, exportSvg } from './export.ts'
import { KernelPanel } from './KernelPanel.tsx'
import { Measured } from './Measured.tsx'
import { buildResults, buildRoofs, chipColor, resultKey, type Result } from './model.ts'
import { ChipSources, Guide, ResultsTable, WhatIfPanel } from './Panels.tsx'
import { Readout } from './Readout.tsx'
import { decodeState, encodeKernel, encodeState, MAX_KERNELS, STARTER, type ViewState } from './urlState.ts'

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  override render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className="crash">
        <h1>The chart could not be drawn</h1>
        <p>
          The link may hold values this version cannot show. <a href={import.meta.env.BASE_URL}>Open the starting view</a>
        </p>
      </main>
    )
  }
}

const isDark = () => document.documentElement.dataset.theme === 'dark'

function ThemeButton() {
  const [dark, setDark] = useState(isDark)
  return (
    <button
      type="button"
      onClick={() => {
        const theme = dark ? 'light' : 'dark'
        document.documentElement.dataset.theme = theme
        try {
          localStorage.setItem('theme', theme)
        } catch {
          // Storage may be blocked; the theme then lasts until reload.
        }
        setDark(!dark)
      }}
    >
      {dark ? 'Light theme' : 'Dark theme'}
    </button>
  )
}

export function App() {
  const [initial] = useState(() => decodeState(location.search))
  const [state, setState] = useState(initial.state)
  const [problems, setProblems] = useState(initial.problems)
  const [hover, setHover] = useState<Result | null>(null)
  const [copied, setCopied] = useState('')
  const svg = useRef<SVGSVGElement>(null)
  const chart = useRef<HTMLElement>(null)

  const { chips, kernels, whatIf, selected } = state
  const changed = isChanged(whatIf)
  const results = useMemo(() => buildResults(chips, kernels, whatIf), [chips, kernels, whatIf])
  const roofs = useMemo(() => buildRoofs(chips, results, whatIf), [chips, results, whatIf])
  const baseline = useMemo(() => (changed ? buildResults(chips, kernels, NO_CHANGE) : null), [changed, chips, kernels])
  const baseRoofs = useMemo(() => (baseline ? buildRoofs(chips, baseline, NO_CHANGE) : null), [baseline, chips])

  useEffect(() => {
    if (state === initial.state) return
    // Sliders fire quickly, and browsers limit how often history may change.
    const timer = setTimeout(() => history.replaceState(null, '', encodeState(state)), 150)
    return () => clearTimeout(timer)
  }, [state, initial.state])

  const patch = (change: Partial<ViewState>) => {
    setHover(null)
    setState((s) => ({ ...s, ...change }))
  }
  const select = (r: Result) => patch({ selected: { kernel: r.kernel, chip: r.chip.id } })

  const selectedKey = selected && `${selected.kernel}~${selected.chip}`
  const find = (key: string | null) => results.find((r) => resultKey(r) === key)
  const active = (hover && find(resultKey(hover))) ?? find(selectedKey)
  const unplotted = results.filter((r) => r.analysis.status !== 'ok')

  async function share() {
    const url = location.origin + location.pathname + encodeState(state)
    try {
      await navigator.clipboard.writeText(url)
      setCopied('Link copied')
    } catch {
      history.replaceState(null, '', encodeState(state))
      setCopied('Copy the address bar')
    }
    setTimeout(() => setCopied(''), 2500)
  }

  function showChart() {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    chart.current?.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' })
  }

  function tryWhatIf(next: WhatIf) {
    setHover(null)
    // Keep the user's view; add the SAXPY and chip that the guide talks about only if they are missing.
    setState((s) => {
      const [saxpy, chip] = [STARTER.kernels[0]!, STARTER.chips[0]!]
      const at = s.kernels.findIndex((k) => encodeKernel({ ...k, name: undefined, measured: undefined }) === encodeKernel(saxpy))
      return {
        ...s,
        chips: s.chips.includes(chip) ? s.chips : [chip, ...s.chips],
        kernels: at === -1 ? [...s.kernels, saxpy] : s.kernels,
        whatIf: next,
        selected: { kernel: at === -1 ? s.kernels.length : at, chip },
      }
    })
    showChart()
  }

  return (
    <>
      <header>
        <h1>roofline-lab</h1>
        <p>Where a GPU kernel lands on each chip, and what limits it.</p>
        <nav aria-label="Page">
          <button type="button" onClick={() => patch({ compare: state.compare ? null : ['h100-sxm', 'mi300x'] })}>
            {state.compare ? 'Back to the chart' : 'Compare two chips'}
          </button>
          <button type="button" onClick={share}>
            {copied || 'Copy link'}
          </button>
          <ThemeButton />
          <a href="https://github.com/Hopexist/roofline-lab">Source code</a>
        </nav>
        <span className="sr" role="status">
          {copied}
        </span>
      </header>
      <main>
        {problems.length > 0 && (
          <div className="notice" role="status">
            <p>Part of this link could not be read, so the chart may differ from the one shared.</p>
            <ul>
              {problems.map((p, i) => (
                <li key={i}>{p}</li>
              ))}
            </ul>
            <button type="button" onClick={() => setProblems([])}>
              Dismiss
            </button>
          </div>
        )}

        {state.compare ? (
          <Compare pair={state.compare} kernels={kernels} onPair={(compare) => patch({ compare })} />
        ) : (
          <>
            <section className="bench" aria-label="Roofline" ref={chart}>
              <div className="stage">
                <div className="stage-bar">
                  <fieldset>
                    <legend className="sr">Chips on the chart</legend>
                    {CHIPS.map((c) => (
                      <label key={c.id} className="chip" title={`${c.name}, ${c.variant}`}>
                        <input
                          type="checkbox"
                          checked={chips.includes(c.id)}
                          onChange={(e) => {
                            const next = CHIPS.map((x) => x.id).filter((id) => (id === c.id ? e.target.checked : chips.includes(id)))
                            patch({ chips: next, selected: selected && next.includes(selected.chip) ? selected : null })
                          }}
                        />
                        <i className="swatch" style={{ background: chipColor(c.id) }} />
                        {c.shortName}
                      </label>
                    ))}
                  </fieldset>
                  <span className="actions">
                    <button type="button" onClick={() => svg.current && exportSvg(svg.current)} disabled={!roofs.length}>
                      Save SVG
                    </button>
                    <button type="button" onClick={() => exportCsv(results)} disabled={!results.length}>
                      Save CSV
                    </button>
                  </span>
                </div>
                {roofs.length ? (
                  <Chart
                    svgRef={svg}
                    results={results}
                    baseline={baseline}
                    roofs={roofs}
                    baseRoofs={baseRoofs}
                    active={active}
                    onHover={setHover}
                    onSelect={select}
                  />
                ) : (
                  <p className="empty">
                    {chips.length ? 'None of the chosen chips has a ceiling on record for these kernels. Pick another precision or chip.' : 'Pick a chip above to draw its roofline.'}
                  </p>
                )}
                {unplotted.length > 0 && (
                  <ul className="unplotted">
                    {[...new Set(unplotted.map((r) => `${r.name}: ${sentence(r.analysis, r.chip.shortName)}`))].map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                )}
                <WhatIfPanel value={whatIf} onChange={(w) => patch({ whatIf: w })} />
              </div>
              <aside aria-label="Reading">
                {active ? (
                  <>
                    <h2>
                      {active.name} on {active.chip.shortName}
                    </h2>
                    <Readout result={active} changed={changed} />
                  </>
                ) : (
                  <>
                    <h2>No point selected</h2>
                    <p>Choose a point on the chart, or a row in the table, to see its arithmetic and sources.</p>
                  </>
                )}
              </aside>
            </section>

            <Guide onTry={tryWhatIf} />

            <div className="desk">
              <KernelPanel
                kernels={kernels}
                onChange={(next, index) => {
                  const chip = selected?.chip ?? chips[0]
                  patch({ kernels: next, selected: index !== undefined && chip ? { kernel: index, chip } : null })
                }}
              />
              <section aria-labelledby="results">
                <h2 id="results">Results</h2>
                {results.length ? (
                  <ResultsTable key={kernels.length} results={results} selected={selectedKey} changed={changed} onSelect={select} />
                ) : (
                  <p>Results appear here once there is a kernel and a chip.</p>
                )}
                <ChipSources />
              </section>
            </div>

            <Measured
              onLoad={() => {
                patch({ chips: [MEASURED_CHIP.id], kernels: MEASURED_KERNELS, whatIf: NO_CHANGE, selected: { kernel: 0, chip: MEASURED_CHIP.id } })
                showChart()
              }}
            />

            <Explore
              view={state}
              full={kernels.length >= MAX_KERNELS}
              onChange={(explore) => patch({ explore })}
              onAdd={(kernel) => {
                const chip = selected?.chip ?? chips[0]
                patch({ kernels: [...kernels, kernel], selected: chip ? { kernel: kernels.length, chip } : null })
                showChart()
              }}
            />
          </>
        )}
      </main>
      <footer>
        <p>
          A roofline is an upper bound. It leaves out latency, cache levels, occupancy and communication, so real kernels land on or below these lines. Only the T4 example was measured on a GPU. Every other chip is theoretical.{' '}
          <a href="https://github.com/Hopexist/roofline-lab/blob/main/docs/MODEL.md">How the model works</a>
        </p>
      </footer>
    </>
  )
}
