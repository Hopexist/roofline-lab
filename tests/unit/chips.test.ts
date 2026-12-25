import { describe, expect, it } from 'vitest'
import { PRECISIONS } from '../../src/core/roofline.ts'
import { CHIPS } from '../../src/data/chips.ts'

// Figures vendors print "with sparsity" for these chips. None may be stored for FP16, BF16 or TF32.
const PRINTED_SPARSE = [1979e12, 989e12, 624e12, 733e12, 366e12, 2614.9e12]

it('chip ids are unique', () => {
  expect(new Set(CHIPS.map((c) => c.id)).size).toBe(CHIPS.length)
})

describe.each(CHIPS)('$id', (chip) => {
  it('sources every number', () => {
    for (const x of [chip.memory, ...chip.ceilings]) {
      expect(x.sourceUrl).toMatch(/^https:\/\/([a-z.]+\.)?(nvidia|amd)\.com\//)
      expect(x.retrieved).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(x.note.length).toBeGreaterThan(10)
    }
  })
  it('has positive, plausible numbers', () => {
    expect(chip.memory.bytesPerSec).toBeGreaterThan(1e11)
    expect(chip.memory.bytesPerSec).toBeLessThan(1e14)
    for (const c of chip.ceilings) {
      expect(PRECISIONS).toContain(c.precision)
      expect(c.flopsPerSec).toBeGreaterThan(1e12)
      expect(c.flopsPerSec).toBeLessThan(1e16)
    }
  })
  it('lists each precision and unit once', () => {
    const keys = chip.ceilings.map((c) => `${c.precision}/${c.unit}`)
    expect(new Set(keys).size).toBe(keys.length)
  })
  it('stores dense rates only', () => {
    for (const c of chip.ceilings.filter((c) => c.unit === 'matrix' && c.precision !== 'fp64')) {
      expect(PRINTED_SPARSE).not.toContain(c.flopsPerSec)
    }
    const get = (p: string) => chip.ceilings.find((c) => c.precision === p && c.unit === 'matrix')?.flopsPerSec
    const [tf32, fp16] = [get('tf32'), get('fp16')]
    // Dense FP16 is twice dense TF32 on these parts; a sparse mix-up would show as 1x or 4x.
    if (tf32 && fp16) expect(fp16 / tf32).toBeCloseTo(2, 1)
  })
})
