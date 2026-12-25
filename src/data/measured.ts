import details from '../../data/measured/measured-t4-details.json' with { type: 'json' }
import times from '../../data/measured/measured-t4.json' with { type: 'json' }
import { parseKernelJson } from '../core/json.ts'
import { kernelWork } from '../core/kernels.ts'
import { analyze, clockAdjustedPeak, NO_CHANGE, scaleChip, type Sourced } from '../core/roofline.ts'
import { CHIPS } from './chips.ts'

export const MEASURED_CHIP = CHIPS.find((c) => c.id === 't4')!
export const MEASURED_KERNELS = parseKernelJson(JSON.stringify(times), CHIPS.map((c) => c.id)).kernels

/** NVIDIA's datasheet disagrees with its product page and product brief, which say 320 GB/s. */
export const DATASHEET_BANDWIDTH: Sourced & { bytesPerSec: number } = {
  bytesPerSec: 300e9,
  sourceUrl: 'https://www.nvidia.com/content/dam/en-zz/Solutions/Data-Center/tesla-t4/t4-tensor-core-datasheet-951643.pdf',
  retrieved: '2026-12-25',
  note: 'Printed as 300 GB/sec.',
}

const SLOWER = scaleChip(MEASURED_CHIP, { ...NO_CHANGE, bandwidth: DATASHEET_BANDWIDTH.bytesPerSec / MEASURED_CHIP.memory.bytesPerSec })
const MAX_CLOCK = parseFloat(details.environment['clocks.max.sm'])

export const MEASURED_RUNS = MEASURED_KERNELS.map((spec, i) => {
  const run = details.results[i]!
  const work = kernelWork(spec, MEASURED_CHIP.id)
  const [point, atDatasheet] = [analyze(MEASURED_CHIP, work), analyze(SLOWER, work)]
  if (run.name !== spec.name || point.status !== 'ok' || atDatasheet.status !== 'ok') throw new Error(`The measured files do not agree on ${run.name}.`)
  const clock = parseFloat(run.under_load['clocks.sm'])
  const adjustedPeak = clockAdjustedPeak(point.peak, clock, MAX_CLOCK)
  return {
    name: run.name,
    bound: point.bound,
    attainable: point.attainable,
    achieved: point.achieved!,
    efficiency: point.efficiency!,
    efficiencyAtDatasheet: atDatasheet.efficiency!,
    clock,
    adjustedPeak,
    shareOfAdjusted: point.achieved! / adjustedPeak,
    medianMs: run.median_ms,
    samplesMs: run.samples_ms,
  }
})
