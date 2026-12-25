import { describe, expect, it } from 'vitest'
import { sentence } from '../../src/core/format.ts'
import { KERNEL_KINDS, KERNELS, kernelWork, resolveParams } from '../../src/core/kernels.ts'
import { analyze, findCeiling, NO_CHANGE, scaleChip, scaleWork, type Chip, type Point, type Work } from '../../src/core/roofline.ts'
import { CHIPS } from '../../src/data/chips.ts'

const src = { sourceUrl: 'https://example.com', retrieved: '2026-01-01', note: 'test' }
const makeChip = (peak: number, bytesPerSec: number): Chip => ({
  id: 't', name: 'Test', shortName: 'Test', vendor: 'T', variant: 'T',
  memory: { bytesPerSec, ...src },
  ceilings: [{ precision: 'fp32', unit: 'vector', flopsPerSec: peak, ...src }],
})
const makeWork = (flops: number, bytes: number): Work => ({ flops, bytes, precision: 'fp32', unit: 'vector' })
const point = (chip: Chip, work: Work): Point => {
  const a = analyze(chip, work)
  if (a.status !== 'ok') throw new Error(a.status)
  return a
}
const h100 = CHIPS.find((c) => c.id === 'h100-sxm')!

describe('properties over random inputs', () => {
  // Fixed seed (mulberry32), so a failure repeats.
  let state = 42
  const random = () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
  const log = (lo: number, hi: number) => 10 ** (lo + random() * (hi - lo))
  const cases = Array.from({ length: 2000 }, () => ({ flops: log(0, 24), bytes: log(0, 24), peak: log(9, 18), bw: log(9, 15) }))

  it('attainable never exceeds the peak or OI x bandwidth', () => {
    for (const { flops, bytes, peak, bw } of cases) {
      const p = point(makeChip(peak, bw), makeWork(flops, bytes))
      expect(p.attainable).toBeLessThanOrEqual(peak)
      expect(p.attainable).toBeLessThanOrEqual((flops / bytes) * bw * (1 + 1e-12))
    }
  })
  it('flops / min time equals attainable', () => {
    for (const { flops, bytes, peak, bw } of cases) {
      const p = point(makeChip(peak, bw), makeWork(flops, bytes))
      expect(Math.abs(flops / p.minTime / p.attainable - 1)).toBeLessThan(1e-12)
    }
  })
  it('more bandwidth never lowers attainable', () => {
    for (const { flops, bytes, peak, bw } of cases) {
      const before = point(makeChip(peak, bw), makeWork(flops, bytes))
      const after = point(makeChip(peak, bw * (1 + random() * 9)), makeWork(flops, bytes))
      expect(after.attainable).toBeGreaterThanOrEqual(before.attainable)
    }
  })
})

describe('edge cases', () => {
  const chip = makeChip(100, 10)
  it('zero bytes is compute bound with infinite OI', () => {
    expect(point(chip, makeWork(200, 0))).toMatchObject({ oi: Infinity, bound: 'compute', attainable: 100, minTime: 2 })
  })
  it('zero FLOPs is a copy with a time, even without a ceiling', () => {
    expect(analyze(chip, makeWork(0, 50))).toEqual({ status: 'copy', bandwidth: 10, minTime: 5 })
    expect(analyze(chip, { ...makeWork(0, 50), precision: 'bf16' }).status).toBe('copy')
  })
  it('exactly at the balance point is balanced', () => {
    expect(point(chip, makeWork(10, 1)).bound).toBe('balanced')
    expect(point(chip, makeWork(10 * (1 + 1e-8), 1)).bound).toBe('compute')
    expect(point(chip, makeWork(10 * (1 - 1e-8), 1)).bound).toBe('memory')
  })
  it.each([
    [-1, 1, /FLOPs cannot be negative/],
    [1, -1, /Bytes cannot be negative/],
    [NaN, 1, /FLOPs must be a number/],
    [1, Infinity, /Bytes is too large/],
    [0, 0, /both zero/],
  ])('rejects flops=%s bytes=%s', (flops, bytes, message) => {
    expect(() => analyze(chip, makeWork(flops, bytes))).toThrow(message)
  })
  it('stays finite for very large values', () => {
    expect(point(chip, makeWork(1e300, 1e290)).attainable).toBe(100)
  })
  it('rejects a kernel whose size overflows', () => {
    expect(() => kernelWork({ kind: 'gemm', precision: 'fp32', params: { n: 1e200 } })).toThrow(/too large/)
  })
})

describe('measured time', () => {
  it('gives achieved rate and efficiency, and does not clamp above 1', () => {
    const chip = makeChip(100, 10)
    expect(point(chip, { ...makeWork(100, 100), measuredTimeMs: 20000 })).toMatchObject({ achieved: 5, efficiency: 0.5 })
    expect(point(chip, { ...makeWork(100, 100), measuredTimeMs: 5000 }).efficiency).toBe(2)
    expect(() => analyze(chip, { ...makeWork(1, 1), measuredTimeMs: 0 })).toThrow(/greater than zero/)
  })
  it('counts only on the chip it was measured on', () => {
    const spec = { kind: 'saxpy', precision: 'fp32', params: {}, measured: { timeMs: 1, chip: 'h100-sxm' } } as const
    expect(kernelWork(spec, 'h100-sxm').measuredTimeMs).toBe(1)
    expect(kernelWork(spec, 'mi300x').measuredTimeMs).toBeUndefined()
    expect(() => kernelWork({ ...spec, measured: { timeMs: -1, chip: 'h100-sxm' } })).toThrow(/negative/)
  })
  it('is dropped under a what-if change', () => {
    const work = { ...makeWork(1, 1), measuredTimeMs: 1 }
    expect(scaleWork(work, NO_CHANGE).measuredTimeMs).toBe(1)
    expect(scaleWork(work, { ...NO_CHANGE, bandwidth: 2 }).measuredTimeMs).toBeUndefined()
  })
})

describe('ceilings', () => {
  it('matrix work falls back to the vector ceiling of the same precision', () => {
    expect(findCeiling(h100, 'fp32', 'matrix')).toMatchObject({ precision: 'fp32', unit: 'vector' })
    expect(findCeiling(h100, 'fp64', 'matrix')).toMatchObject({ unit: 'matrix', flopsPerSec: 67e12 })
  })
  it('vector work never uses a matrix ceiling or another precision', () => {
    expect(findCeiling(h100, 'fp16', 'vector')).toBeUndefined()
    expect(analyze(h100, { ...makeWork(1, 1), precision: 'tf32' }).status).toBe('no-ceiling')
  })
  it('what-if scales bandwidth and peak', () => {
    const scaled = scaleChip(h100, { ...NO_CHANGE, bandwidth: 2, peak: 3 })
    expect(scaled.memory.bytesPerSec).toBe(6.7e12)
    expect(scaled.ceilings[0]!.flopsPerSec).toBe(102e12)
  })
})

describe('kernels', () => {
  it.each(KERNEL_KINDS)('%s has working defaults and assumptions', (kind) => {
    const work = kernelWork({ kind, precision: KERNELS[kind].defaultPrecision, params: {} })
    expect(work.flops).toBeGreaterThan(0)
    expect(work.assumptions.length).toBeGreaterThan(0)
  })
  it('options change the traffic', () => {
    const bytes = (kind: 'saxpy' | 'stencil7' | 'gemm', params: Record<string, number>) =>
      kernelWork({ kind, precision: 'fp32', params }).bytes
    expect(bytes('saxpy', { n: 10, writeAllocate: 1 })).toBe(160)
    expect(bytes('stencil7', { cells: 10, noReuse: 1 })).toBe(320)
    expect(bytes('gemm', { n: 100, cache: 100 })).toBe((2 * 4 * 1e6) / 10)
    expect(bytes('gemm', { n: 100, cache: 1e12 })).toBe(3 * 4 * 1e4)
  })
  it('one size makes a cube', () => {
    expect(resolveParams('gemm', { n: 7 })).toMatchObject({ m: 7, n: 7, k: 7 })
  })
  it.each([
    ['fft', { n: 1000 }, /power of two/],
    ['spmv', { rows: 2, cols: 2, nnz: 5 }, /cannot exceed/],
    ['saxpy', { n: 1.5 }, /whole number/],
    ['saxpy', { n: 0 }, /greater than zero/],
    ['saxpy', { z: 1 }, /no parameter "z"/],
    ['custom', { flops: 1e308 }, /limit is 1e30/],
    ['custom', { flops: 1e-300 }, /0, or 1 or more/],
  ] as const)('%s rejects %o', (kind, params, message) => {
    expect(() => kernelWork({ kind, precision: 'fp32', params: { ...params } })).toThrow(message)
  })
})

it('writes the plain sentence', () => {
  const saxpy = kernelWork({ kind: 'saxpy', precision: 'fp32', params: { n: 1e8 } })
  expect(sentence(analyze(h100, saxpy), 'H100')).toBe(
    'Memory bound on H100: at most 0.83% of peak. Raising OI from 0.17 to 20 would reach the roof.',
  )
})
