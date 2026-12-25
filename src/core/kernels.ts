import { InputError, PRECISIONS, requireNumber, type Precision, type Unit, type Work } from './roofline.ts'

export const BYTES_PER_ELEMENT: Record<Precision, number> = { fp64: 8, fp32: 4, tf32: 4, fp16: 2, bf16: 2 }

type Values = Record<string, number>
export interface Param {
  key: string
  label: string
  /** A number, or the key of an earlier parameter to copy (so `--n 4096` alone means a cube). */
  default: number | string
  /** size: whole number >= 1. amount: any number >= 0. flag: 0 or 1. */
  type: 'size' | 'amount' | 'flag'
}
interface KernelDef {
  label: string
  unit: (v: Values) => Unit
  defaultPrecision: Precision
  params: Param[]
  work: (v: Values, w: number) => { flops: number; bytes: number; assumptions: string[] }
}

const size = (key: string, label: string, def: number | string): Param => ({ key, label, default: def, type: 'size' })
const amount = (key: string, label: string, def: number): Param => ({ key, label, default: def, type: 'amount' })
const flag = (key: string, label: string): Param => ({ key, label, default: 0, type: 'flag' })
const vector = () => 'vector' as const
const matrix = () => 'matrix' as const

const defs = {
  saxpy: {
    label: 'SAXPY',
    unit: vector,
    defaultPrecision: 'fp32',
    params: [size('n', 'Vector length n', 1e8), flag('writeAllocate', 'Count write-allocate traffic')],
    work: ({ n, writeAllocate }: Values, w: number) => ({
      flops: 2 * n!,
      bytes: (writeAllocate ? 4 : 3) * n! * w,
      assumptions: [
        writeAllocate
          ? 'Write-allocate counted: y is read, read again for the store, then written.'
          : 'No write-allocate: x and y are read once, y is written once.',
      ],
    }),
  },
  dot: {
    label: 'Dot product',
    unit: vector,
    defaultPrecision: 'fp32',
    params: [size('n', 'Vector length n', 1e8)],
    work: ({ n }: Values, w: number) => ({
      flops: 2 * n!,
      bytes: 2 * n! * w,
      assumptions: ['x and y are each read once; the scalar result is ignored.'],
    }),
  },
  gemv: {
    label: 'GEMV',
    unit: vector,
    defaultPrecision: 'fp32',
    params: [size('n', 'Columns n', 16384), size('m', 'Rows m', 'n')],
    work: ({ m, n }: Values, w: number) => ({
      flops: 2 * m! * n!,
      bytes: w * (m! * n! + n! + m!),
      assumptions: ['The matrix is read once; x and y are moved once.'],
    }),
  },
  gemm: {
    label: 'GEMM',
    unit: matrix,
    defaultPrecision: 'fp32',
    params: [
      size('n', 'Columns of B and C, n', 4096),
      size('m', 'Rows of A and C, m', 'n'),
      size('k', 'Inner size k', 'n'),
      amount('cache', 'Finite cache S in elements (0 = everything fits)', 0),
    ],
    work: ({ m, n, k, cache }: Values, w: number) => {
      const best = w * (m! * k! + k! * n! + m! * n!)
      return {
        flops: 2 * m! * n! * k!,
        bytes: cache ? Math.max(best, (2 * w * m! * n! * k!) / Math.sqrt(cache)) : best,
        assumptions: [
          cache
            ? 'Finite cache: traffic is a leading-order lower bound for large matrices, 2wmnk / √S, and never below the best case.'
            : 'Best case: everything fits in cache, so each matrix is moved once.',
        ],
      }
    },
  },
  stencil7: {
    label: '7-point stencil',
    unit: vector,
    defaultPrecision: 'fp32',
    params: [size('cells', 'Grid cells N', 512 ** 3), flag('noReuse', 'No cache reuse')],
    work: ({ cells, noReuse }: Values, w: number) => ({
      flops: 8 * cells!,
      bytes: (noReuse ? 8 : 2) * cells! * w,
      assumptions: [
        '6 adds and 2 multiplies per cell.',
        noReuse ? 'No reuse: all 7 neighbours are read again for every cell.' : 'Ideal reuse: each cell is read once and written once.',
      ],
    }),
  },
  spmv: {
    label: 'SpMV (CSR)',
    unit: vector,
    defaultPrecision: 'fp64',
    params: [size('rows', 'Rows', 1e6), size('cols', 'Columns', 'rows'), size('nnz', 'Nonzeros', 1e7)],
    work: ({ rows, cols, nnz }: Values, w: number) => {
      if (nnz! > rows! * cols!) throw new InputError('Nonzeros cannot exceed rows × columns.')
      return {
        flops: 2 * nnz!,
        bytes: nnz! * (w + 4) + 4 * (rows! + 1) + w * (rows! + cols!),
        assumptions: ['4-byte indices.', 'x is read once: ideal caching of the source vector.'],
      }
    },
  },
  fft: {
    label: 'Complex FFT',
    unit: vector,
    defaultPrecision: 'fp32',
    params: [size('n', 'Points N (a power of two)', 2 ** 20), size('passes', 'Passes over memory', 1)],
    work: ({ n, passes }: Values, w: number) => {
      const log = Math.log2(n!)
      if (n! < 2 || !Number.isInteger(log)) throw new InputError('Points N must be a power of two, 2 or larger.')
      return {
        flops: 5 * n! * log,
        bytes: 4 * n! * w * passes!,
        assumptions: ['5N log₂N operations, the usual radix-2 count.', 'Each pass reads and writes every complex point once.'],
      }
    },
  },
  conv2d: {
    label: 'Conv2D',
    unit: matrix,
    defaultPrecision: 'fp32',
    params: [
      size('cin', 'Input channels', 64),
      size('cout', 'Output channels', 'cin'),
      size('kh', 'Kernel height', 3),
      size('kw', 'Kernel width', 'kh'),
      size('hin', 'Input height', 56),
      size('win', 'Input width', 'hin'),
      size('hout', 'Output height', 'hin'),
      size('wout', 'Output width', 'win'),
    ],
    work: (v: Values, w: number) => ({
      flops: 2 * v.cin! * v.cout! * v.kh! * v.kw! * v.hout! * v.wout!,
      bytes: w * (v.cin! * v.hin! * v.win! + v.cin! * v.cout! * v.kh! * v.kw! + v.cout! * v.hout! * v.wout!),
      assumptions: ['groups = 1, no bias, batch of one image.', 'Input, weights and output are each moved once.'],
    }),
  },
  llm: {
    label: 'LLM decode step',
    unit: matrix,
    defaultPrecision: 'fp16',
    params: [size('params', 'Parameters P', 7e9), size('batch', 'Batch size B', 1)],
    work: ({ params, batch }: Values, w: number) => ({
      flops: 2 * params! * batch!,
      bytes: params! * w,
      assumptions: ['All weights are read once per step.', 'Ignores KV cache and attention traffic.'],
    }),
  },
  custom: {
    label: 'Custom kernel',
    unit: ({ matrix }) => (matrix ? 'matrix' : 'vector'),
    defaultPrecision: 'fp32',
    params: [
      amount('flops', 'FLOPs', 1e12),
      amount('bytes', 'Bytes moved to or from memory', 1e11),
      flag('matrix', 'Runs on matrix units'),
    ],
    work: ({ flops, bytes }: Values) => ({
      flops: flops!,
      bytes: bytes!,
      assumptions: ['FLOPs and bytes are your numbers. Bytes must be off-chip traffic, not array size.'],
    }),
  },
} satisfies Record<string, KernelDef>

export type KernelKind = keyof typeof defs
export const KERNELS: Record<KernelKind, KernelDef> = defs
export const KERNEL_KINDS = Object.keys(KERNELS) as KernelKind[]
export const isKernelKind = (s: string): s is KernelKind => Object.hasOwn(KERNELS, s)
export const isPrecision = (s: string): s is Precision => (PRECISIONS as readonly string[]).includes(s)

export interface KernelSpec {
  kind: KernelKind
  precision: Precision
  params: Values
  name?: string
  /** A time belongs to the one chip it was measured on, so the two are always given together. */
  measured?: { timeMs: number; chip: string }
}
export interface KernelWork extends Work {
  assumptions: string[]
}

/** FLOPs and bytes are counts. The upper limit keeps every later product and ratio finite. */
const MAX_AMOUNT = 1e30
function requireAmount(value: number, label: string) {
  requireNumber(value, label)
  if (value > 0 && value < 1) throw new InputError(`${label} must be 0, or 1 or more.`)
  if (value > MAX_AMOUNT) throw new InputError(`${label} is too large; the limit is ${MAX_AMOUNT.toExponential().replace('+', '')}.`)
}

/** Fills in defaults and checks every parameter. */
export function resolveParams(kind: KernelKind, given: Values): Values {
  const def = KERNELS[kind]
  const unknown = Object.keys(given).find((key) => !def.params.some((p) => p.key === key))
  if (unknown !== undefined) {
    throw new InputError(`${def.label} has no parameter "${unknown}". It takes: ${def.params.map((p) => p.key).join(', ')}.`)
  }
  const values: Values = {}
  for (const p of def.params) {
    const value = given[p.key] ?? (typeof p.default === 'string' ? values[p.default]! : p.default)
    requireNumber(value, p.label, p.type === 'size')
    if (p.type === 'size' && !Number.isInteger(value)) throw new InputError(`${p.label} must be a whole number.`)
    if (p.type === 'flag' && value !== 0 && value !== 1) throw new InputError(`${p.label} must be 0 or 1.`)
    if (p.type === 'amount') requireAmount(value, p.label)
    values[p.key] = value
  }
  return values
}

/** The work of a kernel. Pass the chip id to include a time measured on that chip. */
export function kernelWork(spec: KernelSpec, chipId?: string): KernelWork {
  const def = KERNELS[spec.kind]
  const values = resolveParams(spec.kind, spec.params)
  const work: KernelWork = {
    ...def.work(values, BYTES_PER_ELEMENT[spec.precision]),
    precision: spec.precision,
    unit: def.unit(values),
  }
  requireAmount(work.flops, 'FLOPs')
  requireAmount(work.bytes, 'Bytes')
  if (work.flops === 0 && work.bytes === 0) throw new InputError('FLOPs and bytes are both zero, so there is nothing to analyze.')
  if (spec.measured) {
    const time = requireNumber(spec.measured.timeMs, 'Measured time', true)
    if (work.flops === 0) throw new InputError('A measured time needs FLOPs above zero to give a rate.')
    if (time < 1e-9 || time > 1e12) throw new InputError('Measured time must be between 1e-9 and 1e12 ms.')
    if (!spec.measured.chip) throw new InputError('A measured time needs the chip it was measured on.')
    if (spec.measured.chip === chipId) work.measuredTimeMs = time
  }
  return work
}

/** The user's name for a kernel, or its type. Repeats are told apart by number. */
export function kernelNames(specs: KernelSpec[]): string[] {
  const seen = new Map<string, number>()
  return specs.map((spec) => {
    const name = spec.name || KERNELS[spec.kind].label
    const count = (seen.get(name) ?? 0) + 1
    seen.set(name, count)
    return count === 1 ? name : `${name} (${count})`
  })
}
