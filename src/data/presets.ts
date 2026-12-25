import type { KernelSpec } from '../core/kernels.ts'

/** What a first visit shows: one kernel far below the roof, one nearer, one on it. */
export const STARTER_KERNELS: KernelSpec[] = [
  { kind: 'saxpy', precision: 'fp32', params: { n: 1e8 } },
  { kind: 'stencil7', precision: 'fp32', params: { cells: 512 ** 3 } },
  { kind: 'gemm', precision: 'fp32', params: { n: 4096 } },
]
export const STARTER_CHIPS = ['h100-sxm', 'a100-80gb-sxm', 'mi300x']
