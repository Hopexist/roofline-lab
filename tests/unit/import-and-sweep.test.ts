import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { JSON_EXAMPLE, parseKernelJson } from '../../src/core/json.ts'
import { KERNEL_KINDS, KERNELS, kernelWork } from '../../src/core/kernels.ts'
import { balancePoint, findCeiling, PRECISIONS } from '../../src/core/roofline.ts'
import { crossover, firstWhole } from '../../src/core/sweep.ts'
import { CHIPS } from '../../src/data/chips.ts'

const ids = CHIPS.map((c) => c.id)

describe('JSON import', () => {
  it('reads the example it offers', () => {
    const { kernels, errors } = parseKernelJson(JSON_EXAMPLE, ids)
    expect(errors).toEqual([])
    expect(kernels).toHaveLength(2)
    expect(kernels[1]!.measured).toEqual({ timeMs: 41, chip: 'h100-sxm' })
  })
  it('keeps good entries and names the bad ones', () => {
    const text = JSON.stringify({
      kernels: [
        { kernel: 'dot' },
        { kernel: 'nope' },
        { kernel: 'dot', params: { n: '5' } },
        { kernel: 'dot', params: { m: 5 } },
        { kernel: 'dot', sparsity: true },
        { kernel: 'dot', measured: { timeMs: 1, chip: 'gpu' } },
        7,
      ],
    })
    const { kernels, errors } = parseKernelJson(text, ids)
    expect(kernels).toHaveLength(1)
    expect(errors.map((e) => e.where)).toEqual([2, 3, 4, 5, 6, 7].map((n) => `Kernel ${n}`))
  })
  it.each([['{', /not valid JSON/], ['[]', /"kernels" list/], ['{"kernels":[]}', /empty/]])('rejects %s', (text, message) => {
    expect(() => parseKernelJson(text, ids)).toThrow(message)
  })
  it('publishes a schema that matches the code', () => {
    const item = JSON.parse(readFileSync('public/kernels.schema.json', 'utf8')).properties.kernels.items
    expect(item.properties.kernel.enum).toEqual(KERNEL_KINDS)
    expect(item.properties.precision.enum).toEqual([...PRECISIONS])
    expect(item.properties.measured.properties.chip.enum).toEqual(ids)
    for (const [i, kind] of KERNEL_KINDS.entries()) {
      expect(item.oneOf[i].properties.kernel.const).toBe(kind)
      expect(Object.keys(item.oneOf[i].properties.params.properties)).toEqual(KERNELS[kind].params.map((p) => p.key))
    }
  })
})

describe('crossover', () => {
  const oi = (kind: 'llm' | 'gemm', params: Record<string, number>) => {
    const w = kernelWork({ kind, precision: kind === 'llm' ? 'fp16' : 'fp32', params })
    return w.flops / w.bytes
  }
  // At FP16 decode OI equals the batch size, so the answer is the golden balance point rounded up.
  it.each([['h100-sxm', 296], ['a100-80gb-sxm', 154], ['mi300x', 247]])('LLM decode on %s turns compute bound at batch %i', (id, batch) => {
    const chip = CHIPS.find((c) => c.id === id)!
    const balance = balancePoint(findCeiling(chip, 'fp16', 'matrix')!.flopsPerSec, chip.memory.bytesPerSec)
    expect(firstWhole((b) => oi('llm', { batch: b }), balance, 1, 1024)).toBe(batch)
  })
  // OI = sqrt(S) / w, so S = (20 × 4)² = 6400 elements for the H100 at FP32.
  it('GEMM on the H100 needs a cache of 6400 elements', () => {
    expect(crossover((s) => oi('gemm', { n: 4096, cache: s }), 20, 64, 2 ** 26)).toBeCloseTo(6400, 3)
  })
  it('handles never and always', () => {
    expect(crossover((x) => x, 100, 1, 50)).toBeNull()
    expect(crossover((x) => x, 0.5, 1, 50)).toBe(1)
  })
})
