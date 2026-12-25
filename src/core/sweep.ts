/**
 * The input at which a rising OI first reaches a balance point, so the kernel turns compute bound.
 * Null when it never does within lo..hi. Bisects on a log scale, so it needs no second copy of a kernel formula.
 */
export function crossover(oiAt: (x: number) => number, balance: number, lo: number, hi: number): number | null {
  if (oiAt(hi) < balance) return null
  if (oiAt(lo) >= balance) return lo
  let [below, above] = [Math.log(lo), Math.log(hi)]
  for (let i = 0; i < 60; i++) {
    const mid = (below + above) / 2
    if (oiAt(Math.exp(mid)) >= balance) above = mid
    else below = mid
  }
  return Math.exp(above)
}

/** The same for whole numbers: the smallest integer at or past the balance point. */
export function firstWhole(oiAt: (x: number) => number, balance: number, lo: number, hi: number): number | null {
  const x = crossover((v) => oiAt(Math.round(v)), balance, lo, hi)
  return x === null ? null : Math.round(x)
}
