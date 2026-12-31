import { parseArgs } from 'node:util'
import { bandwidth, num, precisionLabel, percent, rate, sentence, si, time } from '../core/format.ts'
import { isKernelKind, isPrecision, KERNEL_KINDS, KERNELS, kernelWork, type KernelSpec } from '../core/kernels.ts'
import { analyze, InputError, PRECISIONS } from '../core/roofline.ts'
import { CHIPS } from '../data/chips.ts'

const paramKeys = new Set(KERNEL_KINDS.flatMap((kind) => KERNELS[kind].params.map((p) => p.key)))

const HELP = `Usage: npm run cli -- --kernel <name> [--precision <p>] [--chip <id>]... [parameters] [--measured-ms <t>] [--json]

Kernels and parameters (defaults apply when omitted):
${KERNEL_KINDS.map((kind) => `  ${kind.padEnd(9)} ${KERNELS[kind].params.map((p) => `--${p.key}`).join(' ')}`).join('\n')}

Precisions: ${PRECISIONS.join(', ')}
Chips:      ${CHIPS.map((c) => c.id).join(', ')} (default: all)`

function main() {
  const { values } = parseArgs({
    options: {
      kernel: { type: 'string' },
      precision: { type: 'string' },
      chip: { type: 'string', multiple: true },
      'measured-ms': { type: 'string' },
      json: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      ...Object.fromEntries([...paramKeys].map((key) => [key, { type: 'string' as const }])),
    },
  })
  const text = values as Record<string, string | undefined>
  if (values.help) {
    console.log(HELP)
    return
  }
  if (!values.kernel) throw new InputError(`--kernel is required.\n\n${HELP}`)

  const kind = values.kernel as string
  if (!isKernelKind(kind)) throw new InputError(`Unknown kernel "${kind}". Choose from: ${KERNEL_KINDS.join(', ')}.`)
  const precision = (values.precision as string | undefined) ?? KERNELS[kind].defaultPrecision
  if (!isPrecision(precision)) throw new InputError(`Unknown precision "${precision}". Choose from: ${PRECISIONS.join(', ')}.`)

  const toNumber = (s: string) => (s.trim() === '' ? NaN : Number(s))
  const spec: KernelSpec = { kind, precision, params: {} }
  for (const key of paramKeys) if (text[key] !== undefined) spec.params[key] = toNumber(text[key])

  const ids = values.chip as string[] | undefined
  const chips = ids
    ? ids.map((id) => {
        const chip = CHIPS.find((c) => c.id === id)
        if (!chip) throw new InputError(`Unknown chip "${id}". Choose from: ${CHIPS.map((c) => c.id).join(', ')}.`)
        return chip
      })
    : CHIPS

  if (text['measured-ms'] !== undefined) {
    if (chips.length !== 1) throw new InputError('--measured-ms needs exactly one --chip: the chip it was measured on.')
    spec.measured = { timeMs: toNumber(text['measured-ms']), chip: chips[0]!.id }
  }
  const work = kernelWork(spec)
  const results = chips.map((chip) => ({ chip, analysis: analyze(chip, kernelWork(spec, chip.id)) }))

  if (values.json) {
    // JSON has no Infinity, so an infinite OI (zero bytes) is written as the string "Infinity".
    const out = { kernel: spec, work, results: results.map(({ chip, analysis }) => ({ chip: chip.id, ...analysis })) }
    console.log(JSON.stringify(out, (_, v) => (v === Infinity ? 'Infinity' : v), 2))
    return
  }

  console.log(`${KERNELS[kind].label}, ${precisionLabel(precision)}`)
  console.log(`  work     ${si(work.flops, 'FLOP')}`)
  console.log(`  traffic  ${si(work.bytes, 'B')}`)
  for (const line of work.assumptions) console.log(`  assumes  ${line}`)
  for (const { chip, analysis: a } of results) {
    console.log(`\n${chip.name} (${bandwidth(chip.memory.bytesPerSec)})`)
    if (a.status === 'ok') {
      console.log(`  OI          ${num(a.oi, 6)} FLOP/byte (balance point ${num(a.balance)})`)
      console.log(`  attainable  ${rate(a.attainable)} at best, ${percent(a.fractionOfPeak)} of peak`)
      console.log(`  bound       ${a.bound}`)
      console.log(`  min time    ${time(a.minTime)}`)
      if (a.efficiency !== undefined) {
        console.log(`  achieved    ${rate(a.achieved!)}, efficiency ${percent(a.efficiency)}`)
        if (a.efficiency > 1) console.log('  warning     Efficiency is above 100%, so an input is wrong. Check FLOPs, bytes and time.')
      }
    }
    console.log(`  ${sentence(a, chip.shortName)}`)
  }
}

try {
  main()
} catch (error) {
  const known = error instanceof InputError || (error as { code?: string }).code?.startsWith('ERR_PARSE_ARGS')
  if (!known) throw error
  console.error(`Error: ${(error as Error).message}`)
  process.exitCode = 1
}
