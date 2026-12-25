import { describe, expect, it } from 'vitest'
import { csvCell, CSV_EXAMPLE, parseKernelCsv } from '../../src/core/csv.ts'
import { decades, logScale, placeFlags, spread } from '../../src/ui/layout.ts'
import { decodeState, encodeState, STARTER, type ViewState } from '../../src/ui/urlState.ts'

describe('CSV import', () => {
  it('reads the example it offers', () => {
    const { kernels, errors } = parseKernelCsv(CSV_EXAMPLE, ['h100-sxm'])
    expect(errors).toEqual([])
    expect(kernels).toHaveLength(2)
    expect(kernels[0]).toMatchObject({ name: 'Particle push', params: { flops: 4.2e11, matrix: 0 }, measured: { timeMs: 41, chip: 'h100-sxm' } })
    expect(kernels[1]!.measured).toBeUndefined()
  })
  it('keeps good rows and reports bad ones by line', () => {
    const text = 'name,flops,bytes,precision\r\n"a, ""b""",1,2,FP32\r\n\r\nbad,-1,2,fp32\r\nbad,1,,fp32\r\nbad,1,2,int8\r\n'
    const { kernels, errors } = parseKernelCsv(text, [])
    expect(kernels.map((k) => k.name)).toEqual(['a, "b"'])
    expect(errors.map((e) => e.where)).toEqual(['Line 4', 'Line 5', 'Line 6'])
    expect(errors[0]!.message).toMatch(/negative/)
    expect(errors[2]!.message).toMatch(/int8/)
  })
  it.each([
    ['', /empty/],
    ['name,flops\na,1', /missing: bytes, precision/],
    ['name,flops,bytes,precision', /no kernels/],
    ['name,flops,bytes,precision\n"a,1,2,fp32', /never closed/],
  ])('rejects the whole file %o', (text, message) => {
    expect(() => parseKernelCsv(text, [])).toThrow(message)
  })
  it('needs a known chip for a measured time', () => {
    const text = 'name,flops,bytes,precision,measured_ms,measured_on\na,1,1,fp32,5,\nb,1,1,fp32,5,h100-sxm'
    const { kernels, errors } = parseKernelCsv(text, ['h100-sxm'])
    expect(kernels.map((k) => k.name)).toEqual(['b'])
    expect(errors[0]!.message).toMatch(/measured_on must name the chip/)
  })
  it('escapes cells and makes formulas inert', () => {
    expect(csvCell('a,"b"')).toBe('"a,""b"""')
    expect(csvCell('=HYPERLINK(1)')).toBe("'=HYPERLINK(1)")
    expect(csvCell('x\r=HYPERLINK(1)')).toBe('"x\r=HYPERLINK(1)"')
    expect(csvCell('\r=1')).toBe('"\'\r=1"')
    expect(csvCell(-1)).toBe('-1')
  })
})

describe('URL state', () => {
  it('survives a round trip', () => {
    const state: ViewState = {
      chips: ['h100-sxm', 'l40s'],
      kernels: [
        { kind: 'gemm', precision: 'fp16', params: { n: 512, k: 64 }, measured: { timeMs: 1.5, chip: 'l40s' }, name: 'a~b & c=d,é+' },
        { kind: 'custom', precision: 'fp64', params: { flops: 1e12, bytes: 0, matrix: 1 } },
      ],
      whatIf: { flops: 1, bytes: 0.5, bandwidth: 2, peak: 1 },
      selected: { kernel: 1, chip: 'l40s' },
      explore: { cache: 12.25, batch: 3 },
      compare: ['a100-80gb-sxm', 'l40s'],
    }
    expect(decodeState(encodeState(state))).toEqual({ state, problems: [] })
    const empty = { ...state, chips: [], kernels: [], selected: null }
    expect(decodeState(encodeState(empty)).state).toEqual(empty)
  })
  it('starts with the starter view', () => {
    expect(decodeState('')).toEqual({ state: STARTER, problems: [] })
  })
  it('opens a damaged link and says what it skipped', () => {
    const { state, problems } = decodeState('?c=h100-sxm,nope&k=saxpy~fp32~n:-5&k=zzz&k=dot~fp32&w=9,1,1,1&s=7~h100-sxm&x=99,1&v=h100-sxm,zzz')
    expect(state.kernels).toHaveLength(1)
    expect(state.selected).toBeNull()
    expect(problems).toHaveLength(6)
  })
})

describe('chart layout', () => {
  it('log scale hits both ends', () => {
    const s = logScale(-1, 3, 50, 450)
    expect(s(0.1)).toBeCloseTo(50)
    expect(s(1000)).toBeCloseTo(450)
    expect(decades([0.17, 683, Infinity, 0], [0, 1])).toEqual([-1, 3])
    expect(decades([], [0, 1])).toEqual([0, 1])
  })
  it('flags never overlap each other or a cursor', () => {
    let seed = 7
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (let round = 0; round < 500; round++) {
      const maxX = 300
      const flags = Array.from({ length: 1 + Math.floor(random() * 12) }, () => ({ x: Math.round(random() * maxX), width: 20 + random() * 80 }))
      const placed = placeFlags(flags, maxX)
      const span = (i: number) => {
        const { x, width } = flags[i]!
        return placed[i]!.side === 'right' ? [x + 1, x + 6 + width] as const : [x - 6 - width, x - 1] as const
      }
      for (let i = 0; i < flags.length; i++)
        for (let j = 0; j < flags.length; j++) {
          if (i === j || placed[i]!.row !== placed[j]!.row) continue
          const [a, b] = [span(i), span(j)]
          expect(a[0] < b[1] && b[0] < a[1]).toBe(false)
        }
    }
  })
  it('spreads close labels apart in order', () => {
    expect(spread([10, 11, 50], 14, 0, 100)).toEqual([10, 24, 50])
    const low = spread([98, 99, 100], 14, 0, 100)
    expect(low).toEqual([72, 86, 100])
  })
})
