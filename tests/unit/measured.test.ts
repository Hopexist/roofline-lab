import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { MEASURED_RUNS } from '../../src/data/measured.ts'

// Recomputed here from the raw files and the published figures, without the app's own model.
interface Kernel { kernel: string; name: string; params: { n: number }; measured: { timeMs: number; chip: string } }
const read = (path: string) => readFileSync(path, 'utf8')
const { kernels } = JSON.parse(read('data/measured/measured-t4.json')) as { kernels: Kernel[] }
const { environment, results } = JSON.parse(read('data/measured/measured-t4-details.json')) as {
  environment: Record<string, string>
  results: { name: string; median_ms: number; samples_ms: number[]; under_load: Record<string, string> }[]
}
const PEAK = 8.1e12
const flopsOf = ({ kernel, params: { n } }: Kernel) => ({ saxpy: 2 * n, dot: 2 * n, gemv: 2 * n * n, gemm: 2 * n ** 3 })[kernel]!
const bytesOf = ({ kernel, params: { n } }: Kernel) => 4 * { saxpy: 3 * n, dot: 2 * n, gemv: n * n + 2 * n, gemm: 3 * n * n }[kernel]!
const attainable = (k: Kernel, bandwidth: number) => Math.min(PEAK, (flopsOf(k) / bytesOf(k)) * bandwidth)
const achieved = (k: Kernel) => flopsOf(k) / (k.measured.timeMs / 1e3)
const percent = (x: number) => `${(x * 100).toFixed(1)}%`

const section = read('README.md').split('## Measured on T4')[1]!.split('## Limits')[0]!
const rows = (name: string) => section.split('\n').filter((l) => l.startsWith(`| ${name} |`)).map((l) => l.split('|').slice(1, -1).map((c) => c.trim()))
const flops = (cell: string) => {
  const [, value, prefix] = /^([\d.]+) ([GT])FLOP\/s/.exec(cell)!
  return Number(value) * (prefix === 'T' ? 1e12 : 1e9)
}

it('holds twelve T4 kernels with 20 samples each', () => {
  expect(environment.name).toBe('Tesla T4')
  expect(kernels).toHaveLength(12)
  expect(results.map((r) => r.name)).toEqual(kernels.map((k) => k.name))
  for (const [i, { samples_ms, median_ms }] of results.entries()) {
    const sorted = [...samples_ms].sort((a, b) => a - b)
    expect(sorted).toHaveLength(20)
    expect((sorted[9]! + sorted[10]!) / 2).toBeCloseTo(median_ms, 9)
    expect(kernels[i]!.measured).toEqual({ timeMs: median_ms, chip: 't4' })
  }
})

describe.each(kernels)('$name', (k) => {
  const [main] = rows(k.name)
  const app = MEASURED_RUNS.find((r) => r.name === k.name)!

  it('has the README figures that the JSON gives', () => {
    expect(flops(main![1]!) / attainable(k, 320e9)).toBeCloseTo(1, 3)
    expect(flops(main![2]!) / achieved(k)).toBeCloseTo(1, 3)
    expect(main![3]).toBe(percent(achieved(k) / attainable(k, 320e9)))
    expect(main![4]).toBe(k.kernel === 'gemm' ? 'no change' : percent(achieved(k) / attainable(k, 300e9)))
  })
  it('stays under the roof, and the app agrees', () => {
    expect(achieved(k) / attainable(k, 300e9)).toBeLessThan(1)
    expect(app.efficiency).toBeCloseTo(achieved(k) / attainable(k, 320e9), 9)
    expect(app.efficiencyAtDatasheet).toBeCloseTo(achieved(k) / attainable(k, 300e9), 9)
  })
})

it.each(kernels.filter((k) => k.kernel === 'gemm'))('$name has the clock-adjusted estimate that the JSON gives', (k) => {
  const adjusted = rows(k.name)[1]
  const clock = parseFloat(results.find((r) => r.name === k.name)!.under_load['clocks.sm']!)
  const roof = (PEAK * clock) / parseFloat(environment['clocks.max.sm']!)
  expect(adjusted![1]).toBe(`${clock} MHz`)
  expect(flops(adjusted![2]!) / roof).toBeCloseTo(1, 3)
  expect(adjusted![4]).toBe(percent(achieved(k) / roof))
  expect(MEASURED_RUNS.find((r) => r.name === k.name)!.shareOfAdjusted).toBeCloseTo(achieved(k) / roof, 9)
})
