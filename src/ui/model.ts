import { kernelNames, kernelWork, type KernelSpec, type KernelWork } from '../core/kernels.ts'
import { analyze, scaleChip, scaleWork, type Analysis, type Ceiling, type Chip, type WhatIf } from '../core/roofline.ts'
import { CHIPS } from '../data/chips.ts'

export interface Result {
  kernel: number
  name: string
  spec: KernelSpec
  work: KernelWork
  chip: Chip
  analysis: Analysis
}

export const resultKey = (r: { kernel: number; chip: Chip }) => `${r.kernel}~${r.chip.id}`
export const chipColor = (id: string) => `var(--chip-${CHIPS.findIndex((c) => c.id === id) + 1})`

export function buildResults(chipIds: string[], kernels: KernelSpec[], whatIf: WhatIf): Result[] {
  const names = kernelNames(kernels)
  const chips = CHIPS.filter((c) => chipIds.includes(c.id)).map((c) => scaleChip(c, whatIf))
  return kernels.flatMap((spec, kernel) => {
    return chips.map((chip) => {
      const work = scaleWork(kernelWork(spec, chip.id), whatIf)
      return { kernel, name: names[kernel]!, spec, work, chip, analysis: analyze(chip, work) }
    })
  })
}

export interface Roof {
  chip: Chip
  /** The ceilings that the plotted kernels use on this chip, highest first. */
  ceilings: Ceiling[]
}

/** One roof per chip. With nothing plotted it falls back to FP32 vector so the chart still teaches. */
export function buildRoofs(chipIds: string[], results: Result[], whatIf: WhatIf): Roof[] {
  return CHIPS.filter((c) => chipIds.includes(c.id)).flatMap((c) => {
    const chip = scaleChip(c, whatIf)
    const used = new Map<string, Ceiling>()
    for (const r of results) {
      if (r.chip.id !== chip.id || r.analysis.status !== 'ok') continue
      const { ceiling } = r.analysis
      used.set(`${ceiling.precision}/${ceiling.unit}`, ceiling)
    }
    if (!results.length) used.set('', chip.ceilings.find((x) => x.precision === 'fp32' && x.unit === 'vector')!)
    const ceilings = [...used.values()].sort((a, b) => b.flopsPerSec - a.flopsPerSec)
    return ceilings.length ? [{ chip, ceilings }] : []
  })
}
