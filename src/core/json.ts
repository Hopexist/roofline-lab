import type { ImportResult } from './csv.ts'
import { isKernelKind, isPrecision, KERNEL_KINDS, KERNELS, kernelWork, type KernelSpec } from './kernels.ts'
import { InputError, PRECISIONS } from './roofline.ts'

export const JSON_EXAMPLE = `{
  "kernels": [
    { "kernel": "gemm", "precision": "fp16", "params": { "n": 8192 } },
    { "kernel": "custom", "name": "Particle push",
      "params": { "flops": 4.2e11, "bytes": 9.6e10 },
      "measured": { "timeMs": 41, "chip": "h100-sxm" } }
  ]
}`

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function only(o: Record<string, unknown>, keys: string[], where: string) {
  const extra = Object.keys(o).find((k) => !keys.includes(k))
  if (extra !== undefined) throw new InputError(`Unknown field "${extra}" in ${where}. Use ${keys.join(', ')}.`)
}

function readKernel(item: unknown, chipIds: string[]): KernelSpec {
  if (!isObject(item)) throw new InputError('Must be an object.')
  only(item, ['kernel', 'precision', 'name', 'params', 'measured'], 'the kernel')
  const kind = item.kernel
  if (typeof kind !== 'string' || !isKernelKind(kind)) throw new InputError(`"kernel" must be one of ${KERNEL_KINDS.join(', ')}.`)
  const precision = item.precision ?? KERNELS[kind].defaultPrecision
  if (typeof precision !== 'string' || !isPrecision(precision)) throw new InputError(`"precision" must be one of ${PRECISIONS.join(', ')}.`)

  const params = item.params ?? {}
  if (!isObject(params)) throw new InputError('"params" must be an object.')
  for (const [key, value] of Object.entries(params)) {
    if (typeof value !== 'number') throw new InputError(`"params.${key}" must be a number.`)
  }
  const spec: KernelSpec = { kind, precision, params: params as Record<string, number> }

  if (item.name !== undefined) {
    if (typeof item.name !== 'string') throw new InputError('"name" must be text.')
    spec.name = item.name
  }
  if (item.measured !== undefined) {
    const m = item.measured
    if (!isObject(m) || typeof m.timeMs !== 'number') throw new InputError('"measured" needs "timeMs" as a number and "chip".')
    only(m, ['timeMs', 'chip'], '"measured"')
    if (typeof m.chip !== 'string' || !chipIds.includes(m.chip)) throw new InputError(`"measured.chip" must be one of ${chipIds.join(', ')}.`)
    spec.measured = { timeMs: m.timeMs, chip: m.chip }
  }
  kernelWork(spec)
  return spec
}

/** Reads the format in public/kernels.schema.json. Like CSV, good entries survive bad ones. */
export function parseKernelJson(text: string, chipIds: string[]): ImportResult {
  let data: unknown
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch (error) {
    throw new InputError(`This is not valid JSON: ${(error as Error).message}`)
  }
  if (!isObject(data) || !Array.isArray(data.kernels)) throw new InputError('The file needs a "kernels" list at the top level.')
  only(data, ['$schema', 'kernels'], 'the file')
  if (!data.kernels.length) throw new InputError('The "kernels" list is empty.')

  const result: ImportResult = { kernels: [], errors: [] }
  data.kernels.forEach((item: unknown, i) => {
    try {
      result.kernels.push(readKernel(item, chipIds))
    } catch (error) {
      if (!(error instanceof InputError)) throw error
      result.errors.push({ where: `Kernel ${i + 1}`, message: error.message })
    }
  })
  return result
}
