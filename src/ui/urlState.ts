import { isKernelKind, isPrecision, kernelWork, type KernelSpec } from '../core/kernels.ts'
import { InputError, NO_CHANGE, isChanged, type WhatIf } from '../core/roofline.ts'
import { CHIPS } from '../data/chips.ts'
import { STARTER_CHIPS, STARTER_KERNELS } from '../data/presets.ts'

// Query string: c = chips, k = one per kernel (kind~precision~key:value,...~measuredMs@chip~name),
// w = what-if factors (flops,bytes,bandwidth,peak), s = selected point (kernel index~chip).

/** The guided example may add one more, so links accept one above what the form allows. */
export const MAX_KERNELS = 20

export interface ViewState {
  chips: string[]
  kernels: KernelSpec[]
  whatIf: WhatIf
  selected: { kernel: number; chip: string } | null
}

export const STARTER: ViewState = {
  chips: STARTER_CHIPS,
  kernels: STARTER_KERNELS,
  whatIf: NO_CHANGE,
  selected: { kernel: 0, chip: STARTER_CHIPS[0]! },
}

export const encodeKernel = (k: KernelSpec) =>
  [
    k.kind,
    k.precision,
    Object.entries(k.params).map(([key, value]) => `${key}:${value}`).join(','),
    k.measured ? `${k.measured.timeMs}@${k.measured.chip}` : '',
    k.name ?? '',
  ].join('~')

function decodeKernel(text: string): KernelSpec {
  const [kind = '', precision = '', params = '', measured = '', ...name] = text.split('~')
  if (!isKernelKind(kind)) throw new InputError(`unknown kernel "${kind}"`)
  if (!isPrecision(precision)) throw new InputError(`unknown precision "${precision}"`)
  const spec: KernelSpec = { kind, precision, params: {} }
  for (const pair of params.split(',').filter(Boolean)) {
    const [key = '', value = ''] = pair.split(':')
    spec.params[key] = value === '' ? NaN : Number(value)
  }
  if (measured) {
    const [timeMs = '', chip = ''] = measured.split('@')
    if (!CHIPS.some((c) => c.id === chip)) throw new InputError(`its time was measured on an unknown chip "${chip}"`)
    spec.measured = { timeMs: Number(timeMs), chip }
  }
  // A name may itself contain the separator.
  if (name.join('~')) spec.name = name.join('~')
  kernelWork(spec)
  return spec
}

export function encodeState(state: ViewState): string {
  const q = new URLSearchParams()
  q.set('c', state.chips.join(','))
  if (state.kernels.length) state.kernels.forEach((k) => q.append('k', encodeKernel(k)))
  else q.set('k', '')
  const w = state.whatIf
  if (isChanged(w)) q.set('w', [w.flops, w.bytes, w.bandwidth, w.peak].join(','))
  if (state.selected) q.set('s', `${state.selected.kernel}~${state.selected.chip}`)
  return `?${q.toString().replaceAll('%7E', '~').replaceAll('%3A', ':').replaceAll('%2C', ',')}`
}

/** Anything unreadable is skipped and reported, so a damaged link still opens. */
export function decodeState(search: string): { state: ViewState; problems: string[] } {
  const q = new URLSearchParams(search)
  if (!q.has('c') && !q.has('k')) return { state: STARTER, problems: [] }
  const problems: string[] = []

  let chips = STARTER.chips
  if (q.has('c')) {
    const ids = [...new Set(q.get('c')!.split(',').filter(Boolean))]
    chips = CHIPS.map((c) => c.id).filter((id) => ids.includes(id))
    for (const id of ids) if (!chips.includes(id)) problems.push(`Chip "${id}" is not in this version.`)
  }

  let kernels = STARTER.kernels
  if (q.has('k')) {
    kernels = []
    for (const text of q.getAll('k').filter(Boolean)) {
      try {
        if (kernels.length > MAX_KERNELS) throw new InputError(`only ${MAX_KERNELS} kernels fit on one chart`)
        kernels.push(decodeKernel(text))
      } catch (error) {
        if (!(error instanceof InputError)) throw error
        problems.push(`Skipped a kernel: ${error.message}`)
      }
    }
  }

  let whatIf = NO_CHANGE
  if (q.has('w')) {
    const factors = q.get('w')!.split(',').map(Number)
    if (factors.length === 4 && factors.every((f) => f >= 1 / 8 && f <= 8)) {
      const [flops, bytes, bandwidth, peak] = factors as [number, number, number, number]
      whatIf = { flops, bytes, bandwidth, peak }
    } else problems.push('Ignored the what-if settings: each must be between 1/8 and 8.')
  }

  const [index = '', chip = ''] = (q.get('s') ?? '').split('~')
  const kernel = Number(index)
  const selected = index !== '' && kernels[kernel] && chips.includes(chip) ? { kernel, chip } : null
  return { state: { chips, kernels, whatIf, selected }, problems }
}
