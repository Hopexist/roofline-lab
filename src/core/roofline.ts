// The roofline model. Units everywhere: FLOP, byte, FLOP/s, byte/s, seconds.

export const PRECISIONS = ['fp64', 'fp32', 'tf32', 'fp16', 'bf16'] as const
export type Precision = (typeof PRECISIONS)[number]
export type Unit = 'vector' | 'matrix'

export interface Sourced {
  sourceUrl: string
  retrieved: string
  note: string
}
export interface Ceiling extends Sourced {
  precision: Precision
  unit: Unit
  flopsPerSec: number
}
export interface Memory extends Sourced {
  bytesPerSec: number
}
export interface Chip {
  id: string
  name: string
  shortName: string
  vendor: string
  variant: string
  memory: Memory
  ceilings: Ceiling[]
}

export interface Work {
  flops: number
  bytes: number
  precision: Precision
  /** Matrix kernels may use the matrix ceiling; all others use the vector ceiling only. */
  unit: Unit
  measuredTimeMs?: number
}

export type Bound = 'memory' | 'compute' | 'balanced'

export interface Point {
  status: 'ok'
  oi: number
  peak: number
  bandwidth: number
  balance: number
  /** OI x bandwidth: what memory alone would allow. */
  memoryLimit: number
  attainable: number
  fractionOfPeak: number
  bound: Bound
  minTime: number
  ceiling: Ceiling
  /** Set only when the user supplied a measured time. */
  achieved?: number
  /** achieved / attainable. Above 1 means the inputs are wrong; it is never clamped. */
  efficiency?: number
}
export type Analysis =
  | Point
  /** flops = 0: a pure copy has a time but no place on a log axis. */
  | { status: 'copy'; bandwidth: number; minTime: number }
  | { status: 'no-ceiling'; oi: number; precision: Precision; unit: Unit }

export class InputError extends Error {}

/** Rejects NaN, infinities and negatives, and zero too when `positive` is set. */
export function requireNumber(value: number, label: string, positive = false): number {
  if (Number.isNaN(value)) throw new InputError(`${label} must be a number.`)
  if (!Number.isFinite(value)) throw new InputError(`${label} is too large; it must be a finite number.`)
  if (value < 0) throw new InputError(`${label} cannot be negative.`)
  if (positive && value === 0) throw new InputError(`${label} must be greater than zero.`)
  return value
}

export const operationalIntensity = (flops: number, bytes: number) => (bytes === 0 ? Infinity : flops / bytes)
export const balancePoint = (peak: number, bandwidth: number) => peak / bandwidth
export const attainableRate = (oi: number, peak: number, bandwidth: number) => Math.min(peak, oi * bandwidth)
export const minTime = (flops: number, bytes: number, peak: number, bandwidth: number) =>
  Math.max(flops / peak, bytes / bandwidth)

export function boundOf(oi: number, balance: number): Bound {
  if (Math.abs(oi - balance) <= 1e-9 * balance) return 'balanced'
  return oi < balance ? 'memory' : 'compute'
}

/** The ceiling this work is limited by, or undefined. Never substitutes another precision. */
export function findCeiling(chip: Chip, precision: Precision, unit: Unit): Ceiling | undefined {
  const match = (u: Unit) => chip.ceilings.find((c) => c.precision === precision && c.unit === u)
  return unit === 'matrix' ? (match('matrix') ?? match('vector')) : match('vector')
}

export function analyze(chip: Chip, work: Work): Analysis {
  const { flops, bytes, precision, unit, measuredTimeMs } = work
  requireNumber(flops, 'FLOPs')
  requireNumber(bytes, 'Bytes')
  if (flops === 0 && bytes === 0) throw new InputError('FLOPs and bytes are both zero, so there is nothing to analyze.')
  if (measuredTimeMs !== undefined) requireNumber(measuredTimeMs, 'Measured time', true)

  const bandwidth = chip.memory.bytesPerSec
  if (flops === 0) return { status: 'copy', bandwidth, minTime: bytes / bandwidth }

  const oi = operationalIntensity(flops, bytes)
  const ceiling = findCeiling(chip, precision, unit)
  if (!ceiling) return { status: 'no-ceiling', oi, precision, unit }

  const peak = ceiling.flopsPerSec
  const balance = balancePoint(peak, bandwidth)
  const attainable = attainableRate(oi, peak, bandwidth)
  const point: Point = {
    status: 'ok',
    oi,
    peak,
    bandwidth,
    balance,
    memoryLimit: oi * bandwidth,
    attainable,
    fractionOfPeak: attainable / peak,
    bound: boundOf(oi, balance),
    minTime: minTime(flops, bytes, peak, bandwidth),
    ceiling,
  }
  if (measuredTimeMs !== undefined) {
    point.achieved = flops / (measuredTimeMs / 1e3)
    point.efficiency = point.achieved / attainable
  }
  return point
}

export interface WhatIf {
  flops: number
  bytes: number
  bandwidth: number
  peak: number
}
export const NO_CHANGE: WhatIf = { flops: 1, bytes: 1, bandwidth: 1, peak: 1 }
export const isChanged = (w: WhatIf) => Object.values(w).some((factor) => factor !== 1)

export const scaleChip = (chip: Chip, w: WhatIf): Chip => ({
  ...chip,
  memory: { ...chip.memory, bytesPerSec: chip.memory.bytesPerSec * w.bandwidth },
  ceilings: chip.ceilings.map((c) => ({ ...c, flopsPerSec: c.flopsPerSec * w.peak })),
})

/** An estimate of the peak at a lower clock. It assumes that the published peak is for the maximum clock. */
export const clockAdjustedPeak = (peak: number, clock: number, maxClock: number) => (peak * clock) / maxClock

/** A measured time belongs to the real run, so a hypothetical change drops it. */
export function scaleWork<T extends Work>(work: T, w: WhatIf): T {
  const scaled = { ...work, flops: work.flops * w.flops, bytes: work.bytes * w.bytes }
  if (isChanged(w)) delete scaled.measuredTimeMs
  return scaled
}
