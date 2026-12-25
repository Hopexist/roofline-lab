import { isPrecision, kernelWork, type KernelSpec } from './kernels.ts'
import { InputError, PRECISIONS } from './roofline.ts'

export const CSV_COLUMNS = ['name', 'flops', 'bytes', 'precision', 'unit', 'measured_ms', 'measured_on'] as const
const REQUIRED = ['name', 'flops', 'bytes', 'precision'] as const
export const CSV_EXAMPLE = `name,flops,bytes,precision,unit,measured_ms,measured_on
Particle push,4.2e11,9.6e10,fp32,vector,41,h100-sxm
Attention block,8e12,3e10,fp16,matrix,,`

export interface ImportResult {
  kernels: KernelSpec[]
  /** `where` names the line (the header is line 1) or the entry. */
  errors: { where: string; message: string }[]
}

/** Splits CSV text into rows, with quoted fields, doubled quotes and CRLF handled. */
function splitRows(text: string): { line: number; cells: string[] }[] {
  const rows: { line: number; cells: string[] }[] = []
  let cells: string[] = []
  let cell = ''
  let quoted = false
  let line = 1
  let start = 1
  const endRow = () => {
    cells.push(cell.trim())
    if (cells.some((c) => c !== '')) rows.push({ line: start, cells })
    cells = []
    cell = ''
  }
  const src = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!
    if (ch === '\n') line++
    if (quoted) {
      if (ch !== '"') cell += ch
      else if (src[i + 1] === '"') cell += src[++i]
      else quoted = false
    } else if (ch === '"' && cell.trim() === '') {
      quoted = true
      cell = ''
    } else if (ch === ',') {
      cells.push(cell.trim())
      cell = ''
    } else if (ch === '\n') {
      endRow()
      start = line
    } else cell += ch
  }
  if (quoted) throw new InputError(`Line ${start}: a quoted field is never closed.`)
  endRow()
  return rows
}

/** Good rows are returned even when others fail, so one typo does not lose the file. */
export function parseKernelCsv(text: string, chipIds: string[]): ImportResult {
  const [head, ...body] = splitRows(text)
  if (!head) throw new InputError('The file is empty.')
  const header = head.cells.map((c) => c.toLowerCase())
  const missing = REQUIRED.filter((c) => !header.includes(c))
  if (missing.length) throw new InputError(`The header row is missing: ${missing.join(', ')}.`)

  const kernels: KernelSpec[] = []
  const errors: ImportResult['errors'] = []
  for (const { line, cells } of body) {
    const get = (column: (typeof CSV_COLUMNS)[number]) => cells[header.indexOf(column)] ?? ''
    const number = (column: 'flops' | 'bytes' | 'measured_ms') => (get(column) === '' ? NaN : Number(get(column)))
    try {
      if (cells.length > header.length) throw new InputError(`Has ${cells.length} fields, but the header has ${header.length}.`)
      if (!get('name')) throw new InputError('The name is empty.')
      const precision = get('precision').toLowerCase()
      if (!isPrecision(precision)) throw new InputError(`Unknown precision "${precision}". Use ${PRECISIONS.join(', ')}.`)
      const unit = get('unit').toLowerCase() || 'vector'
      if (unit !== 'vector' && unit !== 'matrix') throw new InputError(`Unknown unit "${unit}". Use vector or matrix.`)
      const spec: KernelSpec = {
        kind: 'custom',
        name: get('name'),
        precision,
        params: { flops: number('flops'), bytes: number('bytes'), matrix: unit === 'matrix' ? 1 : 0 },
      }
      if (get('measured_ms') !== '') {
        const chip = get('measured_on').toLowerCase()
        if (!chipIds.includes(chip)) throw new InputError(`measured_on must name the chip: ${chipIds.join(', ')}.`)
        spec.measured = { timeMs: number('measured_ms'), chip }
      }
      kernelWork(spec)
      kernels.push(spec)
    } catch (error) {
      if (!(error instanceof InputError)) throw error
      errors.push({ where: `Line ${line}`, message: error.message })
    }
  }
  if (!body.length) throw new InputError('The file has a header but no kernels.')
  return { kernels, errors }
}

/** Quotes a cell when needed. Text that a spreadsheet would run as a formula is made inert. */
export function csvCell(value: string | number): string {
  const text = typeof value === 'string' && /^[=+\-@\t\r]/.test(value) ? `'${value}` : String(value)
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}
