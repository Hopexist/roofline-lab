import { useId, useRef, useState, type FormEvent } from 'react'
import { CSV_EXAMPLE, parseKernelCsv, type ImportResult } from '../core/csv.ts'
import { precisionLabel } from '../core/format.ts'
import { JSON_EXAMPLE, parseKernelJson } from '../core/json.ts'
import { KERNEL_KINDS, KERNELS, kernelNames, kernelWork, resolveParams, type KernelKind, type KernelSpec } from '../core/kernels.ts'
import { InputError, PRECISIONS, type Precision } from '../core/roofline.ts'
import { CHIPS } from '../data/chips.ts'
import { MAX_KERNELS } from './urlState.ts'

interface Draft {
  kind: KernelKind
  precision: Precision
  name: string
  measured: string
  measuredOn: string
  values: Record<string, string>
}

const newDraft = (kind: KernelKind): Draft => ({ kind, precision: KERNELS[kind].defaultPrecision, name: '', measured: '', measuredOn: CHIPS[0]!.id, values: {} })
const toDraft = (spec: KernelSpec): Draft => ({
  kind: spec.kind,
  precision: spec.precision,
  name: spec.name ?? '',
  measured: spec.measured ? String(spec.measured.timeMs) : '',
  measuredOn: spec.measured?.chip ?? CHIPS[0]!.id,
  values: Object.fromEntries(Object.entries(spec.params).map(([k, v]) => [k, String(v)])),
})

/** Commas may group thousands (1,000,000). Any other comma is unreadable, so 1,5 is never taken as 15. */
const toNumber = (text: string) => Number(/^\s*\d{1,3}(,\d{3})+(\.\d+)?\s*$/.test(text) ? text.replaceAll(',', '') : text)

/** Blank sizes fall back to their defaults; anything else must read as a number. */
function toSpec(draft: Draft): KernelSpec {
  const spec: KernelSpec = { kind: draft.kind, precision: draft.precision, params: {} }
  for (const [key, text] of Object.entries(draft.values)) if (text.trim()) spec.params[key] = toNumber(text)
  if (draft.name.trim()) spec.name = draft.name.trim()
  if (draft.measured.trim()) spec.measured = { timeMs: toNumber(draft.measured), chip: draft.measuredOn }
  kernelWork(spec)
  return spec
}

/** What a blank field will use, given the fields already filled in. */
function placeholders(draft: Draft): Record<string, number> {
  const given: Record<string, number> = {}
  for (const [key, text] of Object.entries(draft.values)) {
    const value = toNumber(text)
    if (text.trim() && Number.isInteger(value) && value > 0) given[key] = value
  }
  try {
    return resolveParams(draft.kind, given)
  } catch {
    return resolveParams(draft.kind, {})
  }
}

interface Props {
  kernels: KernelSpec[]
  onChange: (kernels: KernelSpec[], select?: number) => void
}

export function KernelPanel({ kernels, onChange }: Props) {
  const id = useId()
  const [draft, setDraft] = useState(() => newDraft('saxpy'))
  const [editing, setEditing] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [csv, setCsv] = useState<(ImportResult & { fatal?: string }) | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const names = kernelNames(kernels)
  const def = KERNELS[draft.kind]
  const hints = placeholders(draft)
  const full = kernels.length >= MAX_KERNELS

  const setValue = (key: string, value: string) => setDraft({ ...draft, values: { ...draft.values, [key]: value } })
  const reset = (kind: KernelKind) => {
    setDraft(newDraft(kind))
    setEditing(null)
    setError('')
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    try {
      const spec = toSpec(draft)
      if (editing !== null) onChange(kernels.map((k, i) => (i === editing ? spec : k)), editing)
      else if (full) throw new InputError(`The chart holds ${MAX_KERNELS} kernels. Remove one first.`)
      else onChange([...kernels, spec], kernels.length)
      reset(draft.kind)
    } catch (err) {
      if (!(err instanceof InputError)) throw err
      setError(err.message)
    }
  }

  async function importFile(file: File) {
    try {
      const parse = file.name.toLowerCase().endsWith('.json') ? parseKernelJson : parseKernelCsv
      const result = parse(await file.text(), CHIPS.map((c) => c.id))
      const room = Math.max(0, MAX_KERNELS - kernels.length)
      const kept = result.kernels.slice(0, room)
      const errors = [...result.errors]
      if (kept.length < result.kernels.length) {
        errors.push({ where: 'Chart full', message: `${result.kernels.length - kept.length} more were left out: the chart holds ${MAX_KERNELS} kernels.` })
      }
      setCsv({ kernels: kept, errors })
      if (kept.length) onChange([...kernels, ...kept], kernels.length)
    } catch (err) {
      if (!(err instanceof InputError)) throw err
      setCsv({ kernels: [], errors: [], fatal: err.message })
    }
  }

  return (
    <section className="panel" aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>Kernels</h2>
      {kernels.length === 0 ? (
        <p>No kernels yet. Add one below to see where it lands.</p>
      ) : (
        <ul className="kernel-list">
          {names.map((name, i) => (
            <li key={i} className={editing === i ? 'on' : ''}>
              <span>
                <b>{name}</b> {precisionLabel(kernels[i]!.precision)}
              </span>
              <button
                type="button"
                aria-label={`Edit ${name}`}
                onClick={() => {
                  setDraft(toDraft(kernels[i]!))
                  setEditing(i)
                  setError('')
                  heading.current?.focus()
                }}
              >
                Edit
              </button>
              <button
                type="button"
                aria-label={`Remove ${name}`}
                onClick={() => {
                  if (editing !== null) reset('saxpy')
                  onChange(kernels.filter((_, j) => j !== i))
                }}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={submit} noValidate>
        <h3 ref={heading} tabIndex={-1}>
          {editing === null ? 'Add a kernel' : `Edit ${names[editing]}`}
        </h3>
        <div className="pair">
          <label>
            Kernel
            <select value={draft.kind} onChange={(e) => reset(e.target.value as KernelKind)} disabled={editing !== null}>
              {KERNEL_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {KERNELS[kind].label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Precision
            <select value={draft.precision} onChange={(e) => setDraft({ ...draft, precision: e.target.value as Precision })}>
              {PRECISIONS.map((p) => (
                <option key={p} value={p}>
                  {precisionLabel(p)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="pair">
          {def.params.map((p) =>
            p.type === 'flag' ? (
              <label key={p.key} className="check">
                <input type="checkbox" checked={draft.values[p.key] === '1'} onChange={(e) => setValue(p.key, e.target.checked ? '1' : '0')} />
                {p.label}
              </label>
            ) : (
              <label key={p.key}>
                {p.label}
                <input
                  inputMode="decimal"
                  autoComplete="off"
                  value={draft.values[p.key] ?? ''}
                  placeholder={String(hints[p.key])}
                  onChange={(e) => setValue(p.key, e.target.value)}
                  aria-describedby={error ? `${id}-error` : undefined}
                />
              </label>
            ),
          )}
          <label>
            Measured time in ms (optional)
            <input inputMode="decimal" autoComplete="off" value={draft.measured} onChange={(e) => setDraft({ ...draft, measured: e.target.value })} />
          </label>
          {draft.measured.trim() && (
            <label>
              Measured on
              <select value={draft.measuredOn} onChange={(e) => setDraft({ ...draft, measuredOn: e.target.value })}>
                {CHIPS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.shortName}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Name (optional)
            <input autoComplete="off" maxLength={60} value={draft.name} placeholder={def.label} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          </label>
        </div>
        <p className="hint">Blank fields use the grey value. You can type 1e8.</p>
        {error && (
          <p className="error" role="alert" id={`${id}-error`}>
            {error}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="primary">
            {editing === null ? 'Add kernel' : 'Save changes'}
          </button>
          {editing !== null && (
            <button type="button" onClick={() => reset('saxpy')}>
              Cancel
            </button>
          )}
        </div>
      </form>

      <details className="csv">
        <summary>Import kernels from a file</summary>
        <p>CSV: one custom kernel per row. unit, measured_ms and measured_on may be left out.</p>
        <pre tabIndex={0}>{CSV_EXAMPLE}</pre>
        <p>
          JSON: any kernel with its parameters. The format is published as a{' '}
          <a href={`${import.meta.env.BASE_URL}kernels.schema.json`}>JSON Schema</a>.
        </p>
        <pre tabIndex={0}>{JSON_EXAMPLE}</pre>
        <label>
          CSV or JSON file
          <input
            type="file"
            accept=".csv,.json,text/csv,application/json"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void importFile(file)
              e.target.value = ''
            }}
          />
        </label>
        {csv && (
          <div role="status">
            {csv.fatal ? <p className="error">{csv.fatal}</p> : <p>Kernels added: {csv.kernels.length}</p>}
            {csv.errors.length > 0 && (
              <ul className="error">
                {csv.errors.map((e, i) => (
                  <li key={i}>
                    {e.where}: {e.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </details>
    </section>
  )
}
