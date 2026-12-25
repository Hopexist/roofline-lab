// Chart geometry: log scales and label placement. No model math here.

export interface LogScale {
  (value: number): number
  lo: number
  hi: number
}

/** Maps 10^lo..10^hi onto from..to. */
export function logScale(lo: number, hi: number, from: number, to: number): LogScale {
  const scale = (value: number) => from + ((Math.log10(value) - lo) / (hi - lo)) * (to - from)
  return Object.assign(scale, { lo, hi })
}

/** Whole decades that hold every value with some room at both ends. */
export function decades(values: number[], fallback: [number, number]): [number, number] {
  const logs = values.filter((v) => v > 0 && Number.isFinite(v)).map(Math.log10)
  if (!logs.length) return fallback
  const room = 0.12
  return [Math.floor(Math.min(...logs) - room), Math.ceil(Math.max(...logs) + room)]
}

export interface Flag {
  x: number
  width: number
}
export interface PlacedFlag {
  row: number
  side: 'left' | 'right'
}

/**
 * Places a text flag beside the top of each vertical cursor. A cursor runs from the axis up to its own
 * row, so a flag must avoid other flags in its row and every cursor that passes through it.
 */
export function placeFlags(flags: Flag[], maxX: number): PlacedFlag[] {
  const gap = 6
  const placed: { i: number; x: number; from: number; to: number; row: number; side: 'left' | 'right' }[] = []
  const order = flags.map((_, i) => i).sort((a, b) => flags[b]!.x - flags[a]!.x)
  for (const i of order) {
    const { x, width } = flags[i]!
    const side = x + gap + width > maxX ? 'left' : 'right'
    const from = side === 'right' ? x + 1 : x - gap - width
    const to = side === 'right' ? x + gap + width : x - 1
    const blocked = (row: number) =>
      placed.some(
        (p) =>
          (p.row === row && p.from < to + gap && from < p.to + gap) ||
          (p.x > from && p.x < to && p.row >= row) ||
          (x > p.from && x < p.to && row >= p.row),
      )
    const top = Math.max(-1, ...placed.map((p) => p.row)) + 1
    let row = 0
    while (row < top && blocked(row)) row++
    placed.push({ i, x, from, to, row, side })
  }
  return flags.map((_, i) => placed.find((p) => p.i === i)!)
}

/** Moves labels apart to at least `gap`, keeping their order and staying within lo..hi. */
export function spread(targets: number[], gap: number, lo: number, hi: number): number[] {
  const order = targets.map((_, i) => i).sort((a, b) => targets[a]! - targets[b]!)
  const out = [...targets]
  let edge = lo
  for (const i of order) {
    out[i] = Math.max(out[i]!, edge)
    edge = out[i]! + gap
  }
  edge = hi
  for (const i of order.reverse()) {
    out[i] = Math.min(out[i]!, edge)
    edge = out[i]! - gap
  }
  return out
}
