// Display conversion only. Prefixes are decimal: 1 GB/s = 1e9 B/s.
import type { Analysis, Precision } from './roofline.ts'

const PREFIXES = [
  [1e18, 'E'],
  [1e15, 'P'],
  [1e12, 'T'],
  [1e9, 'G'],
  [1e6, 'M'],
  [1e3, 'k'],
] as const

export function num(value: number, digits = 5): string {
  if (!Number.isFinite(value)) return '∞'
  const rounded = Number(value.toPrecision(digits))
  const size = Math.abs(rounded)
  return size !== 0 && (size < 1e-4 || size >= 1e7) ? rounded.toExponential().replace('e+', 'e') : String(rounded)
}

export function si(value: number, unit: string, digits = 5): string {
  const [scale, prefix] = PREFIXES.find(([s]) => value >= s) ?? [1, '']
  return `${num(value / scale, digits)} ${prefix}${unit}`
}

export const rate = (flopsPerSec: number, digits?: number) => si(flopsPerSec, 'FLOP/s', digits)
export const bandwidth = (bytesPerSec: number, digits?: number) => si(bytesPerSec, 'B/s', digits)

export function time(seconds: number, digits = 5): string {
  if (seconds >= 1) return `${num(seconds, digits)} s`
  if (seconds >= 1e-3) return `${num(seconds * 1e3, digits)} ms`
  if (seconds >= 1e-6) return `${num(seconds * 1e6, digits)} µs`
  return `${num(seconds * 1e9, digits)} ns`
}

export const percent = (fraction: number, digits = 3) => `${num(fraction * 100, digits)}%`
export const precisionLabel = (p: Precision) => p.toUpperCase()

/** One plain sentence per result. A roofline is an upper bound, so it only says "at most" or "at best". */
export function sentence(a: Analysis, chipName: string): string {
  if (a.status === 'copy') {
    return `Pure copy on ${chipName}: no FLOPs, so it has no place on the chart. Moving the bytes takes at least ${time(a.minTime, 3)}.`
  }
  if (a.status === 'no-ceiling') {
    return `No ceiling on record for ${precisionLabel(a.precision)} ${a.unit} work on ${chipName}, so no limit is shown.`
  }
  const oi = num(a.oi, 2)
  const balance = num(a.balance, 3)
  if (a.bound === 'memory') {
    return `Memory bound on ${chipName}: at most ${percent(a.fractionOfPeak, 2)} of peak. Raising OI from ${oi} to ${balance} would reach the roof.`
  }
  const peak = `${rate(a.peak, 4)}, the ${precisionLabel(a.ceiling.precision)} ${a.ceiling.unit} peak`
  if (a.bound === 'balanced') return `Balanced on ${chipName}: at best ${peak}. Memory and compute limit it equally.`
  return `Compute bound on ${chipName}: at best ${peak}. OI ${num(a.oi, 3)} is past the balance point of ${balance}, so less memory traffic would not raise this limit.`
}
