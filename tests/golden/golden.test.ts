// Expected values come from CLAUDE.md and were computed separately from this project.
// If a test here fails, the code is wrong. Do not edit an expected value.
import { describe, expect, it } from 'vitest'
import { analyze, balancePoint, type Chip, type Precision } from '../../src/core/roofline.ts'
import { kernelWork, type KernelSpec } from '../../src/core/kernels.ts'
import chipsJson from '../../src/data/chips.json' with { type: 'json' }

const chips = chipsJson as Chip[]
const chip = (id: string) => {
  const found = chips.find((c) => c.id === id)
  if (!found) throw new Error(`missing chip ${id}`)
  return found
}
const ids = ['h100-sxm', 'a100-80gb-sxm', 'mi300x'] as const

/** Equal to 5 significant digits, or to the digits printed when fewer are printed. */
function expectPrinted(actual: number, printed: string) {
  const digits = printed.replace(/e.*$/, '').replace('.', '').replace(/^0+/, '').length
  const n = Math.min(5, digits)
  expect(Number(actual.toPrecision(n))).toBe(Number(Number(printed).toPrecision(n)))
}

describe('chip ceilings and balance points', () => {
  const rows = [
    ['h100-sxm', 34e12, 67e12, 989.5e12, 3350e9, '10.149', '20.000', '295.373'],
    ['a100-80gb-sxm', 9.7e12, 19.5e12, 312e12, 2039e9, '4.757', '9.564', '153.016'],
    ['mi300x', 81.7e12, 163.4e12, 1307.4e12, 5300e9, '15.415', '30.830', '246.679'],
  ] as const
  it.each(rows)('%s', (id, fp64, fp32, fp16, bw, b64, b32, b16) => {
    const c = chip(id)
    const peak = (precision: Precision, unit: 'vector' | 'matrix') =>
      c.ceilings.find((x) => x.precision === precision && x.unit === unit)?.flopsPerSec
    expect(peak('fp64', 'vector')).toBe(fp64)
    expect(peak('fp32', 'vector')).toBe(fp32)
    expect(peak('fp16', 'matrix')).toBe(fp16)
    expect(c.memory.bytesPerSec).toBe(bw)
    expect(balancePoint(fp64, bw).toFixed(3)).toBe(b64)
    expect(balancePoint(fp32, bw).toFixed(3)).toBe(b32)
    expect(balancePoint(fp16, bw).toFixed(3)).toBe(b16)
  })
})

type Row = {
  name: string
  spec: KernelSpec
  flops: number
  bytes: number
  oi: string
  gflops: [string, string, string]
  bound: 'memory' | 'compute'
  ms?: [string, string, string]
}
const rows: Row[] = [
  { name: 'SAXPY', spec: { kind: 'saxpy', precision: 'fp32', params: { n: 1e8 } }, flops: 2e8, bytes: 1.2e9, oi: '0.166667', gflops: ['558.33', '339.83', '883.33'], bound: 'memory' },
  { name: 'Dot', spec: { kind: 'dot', precision: 'fp32', params: { n: 1e8 } }, flops: 2e8, bytes: 8e8, oi: '0.25', gflops: ['837.5', '509.75', '1325'], bound: 'memory' },
  { name: 'GEMV', spec: { kind: 'gemv', precision: 'fp32', params: { m: 16384, n: 16384 } }, flops: 536870912, bytes: 1073872896, oi: '0.499939', gflops: ['1674.80', '1019.38', '2649.68'], bound: 'memory' },
  { name: 'GEMM', spec: { kind: 'gemm', precision: 'fp32', params: { m: 4096, n: 4096, k: 4096 } }, flops: 137438953472, bytes: 201326592, oi: '682.6667', gflops: ['67000', '19500', '163400'], bound: 'compute' },
  { name: 'Stencil', spec: { kind: 'stencil7', precision: 'fp32', params: { cells: 512 ** 3 } }, flops: 1073741824, bytes: 1073741824, oi: '1', gflops: ['3350', '2039', '5300'], bound: 'memory' },
  { name: 'SpMV', spec: { kind: 'spmv', precision: 'fp64', params: { rows: 1e6, cols: 1e6, nnz: 1e7 } }, flops: 2e7, bytes: 140000004, oi: '0.142857', gflops: ['478.57', '291.29', '757.14'], bound: 'memory' },
  { name: 'FFT', spec: { kind: 'fft', precision: 'fp32', params: { n: 2 ** 20, passes: 1 } }, flops: 104857600, bytes: 16777216, oi: '6.25', gflops: ['20937.5', '12743.75', '33125'], bound: 'memory' },
  { name: 'Conv2D', spec: { kind: 'conv2d', precision: 'fp32', params: { cin: 64, cout: 64, kh: 3, kw: 3, hin: 56, win: 56, hout: 56, wout: 56 } }, flops: 231211008, bytes: 1753088, oi: '131.88785', gflops: ['67000', '19500', '163400'], bound: 'compute' },
  { name: 'LLM decode B=1', spec: { kind: 'llm', precision: 'fp16', params: { params: 7e9, batch: 1 } }, flops: 1.4e10, bytes: 1.4e10, oi: '1', gflops: ['3350', '2039', '5300'], bound: 'memory', ms: ['4.1791', '6.8661', '2.6415'] },
  { name: 'LLM decode B=32', spec: { kind: 'llm', precision: 'fp16', params: { params: 7e9, batch: 32 } }, flops: 4.48e11, bytes: 1.4e10, oi: '32', gflops: ['107200', '65248', '169600'], bound: 'memory' },
]

describe.each(rows)('$name', (row) => {
  const work = kernelWork(row.spec)
  it('has the expected work and traffic', () => {
    expect(work.flops).toBe(row.flops)
    expect(work.bytes).toBe(row.bytes)
  })
  it.each(ids.map((id, i) => [id, i] as const))('on %s', (id, i) => {
    const r = analyze(chip(id), work)
    if (r.status !== 'ok') throw new Error(`unexpected status ${r.status}`)
    expectPrinted(r.oi, row.oi)
    expectPrinted(r.attainable / 1e9, row.gflops[i]!)
    expect(r.bound).toBe(row.bound)
    if (row.ms) expectPrinted(r.minTime * 1e3, row.ms[i]!)
  })
})
