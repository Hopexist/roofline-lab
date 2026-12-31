import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'

const cli = (...args: string[]) => spawnSync(process.execPath, ['src/cli/main.ts', ...args], { encoding: 'utf8' })

describe('CLI', () => {
  it('prints a golden value with its bound, time and assumption', () => {
    const { stdout, status } = cli('--kernel', 'saxpy', '--n', '1e8', '--precision', 'fp32', '--chip', 'h100-sxm')
    expect(status).toBe(0)
    for (const part of ['558.33 GFLOP/s', 'memory', '358.21 µs', 'No write-allocate']) expect(stdout).toContain(part)
  })
  it('treats --n alone as a cube for GEMM', () => {
    const { stdout } = cli('--kernel', 'gemm', '--n', '4096', '--precision', 'fp32', '--chip', 'h100-sxm', '--json')
    const out = JSON.parse(stdout)
    expect(out.work.flops).toBe(137438953472)
    expect(out.results).toHaveLength(1)
    expect(out.results[0]).toMatchObject({ chip: 'h100-sxm', bound: 'compute', attainable: 67e12 })
  })
  it('matches the LLM golden row on all three chips', () => {
    const { stdout } = cli('--kernel', 'llm', '--chip', 'h100-sxm', '--chip', 'a100-80gb-sxm', '--chip', 'mi300x')
    for (const part of ['4.1791 ms', '6.8661 ms', '2.6415 ms']) expect(stdout).toContain(part)
  })
  it.each([
    [['--chip', 'h100-sxm', '--json'], /--kernel is required/],
    [['--kernel', 'nope'], /Unknown kernel/],
    [['--kernel', 'saxpy', '--n', 'abc'], /must be a number/],
    [['--kernel', 'saxpy', '--chip', 'x'], /Unknown chip/],
    [['--kernel', 'saxpy', '--bogus', '1'], /Unknown option/],
    [['--kernel', 'saxpy', '--measured-ms', '1'], /exactly one --chip/],
  ])('explains bad input %o', (args, message) => {
    const { stdout, stderr, status } = cli(...args)
    expect(status).toBe(1)
    expect(stderr).toMatch(message)
    expect(stdout).toBe('')
    expect(stderr).not.toContain('at main')
  })
})
