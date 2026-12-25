import AxeBuilder from '@axe-core/playwright'
import { expect, test as base, type Page } from '@playwright/test'
import { readFile } from 'node:fs/promises'

// Every test also fails on a console error or an uncaught exception.
const test = base.extend<{ page: Page }>({
  page: async ({ page }, run) => {
    const errors: string[] = []
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    page.on('pageerror', (e) => errors.push(e.message))
    await run(page)
    expect(errors).toEqual([])
  },
})

const reading = (page: Page) => page.getByRole('complementary', { name: 'Reading' })
const row = (page: Page, kernel: string, chip: string) =>
  page.getByRole('row').filter({ has: page.getByRole('button', { name: `working for ${kernel} on ${chip}` }) })
const form = (page: Page) => page.locator('form')

test('first load compares three kernels on three chips', async ({ page }) => {
  await page.goto('./')
  await expect(page.locator('svg g.point')).toHaveCount(9)
  await expect(row(page, 'SAXPY', 'H100')).toContainText('558.33 GFLOP/s')
  await expect(row(page, 'SAXPY', 'H100')).toContainText('memory')
  await expect(row(page, 'GEMM', 'MI300X')).toContainText('163.4 TFLOP/s')
  await expect(row(page, 'GEMM', 'MI300X')).toContainText('compute')
  await expect(reading(page)).toContainText('at most 0.83% of peak. Raising OI from 0.17 to 20 would reach the roof.')
  await expect(reading(page).getByRole('link', { name: /memory bandwidth/ })).toHaveAttribute('href', /nvidia\.com/)
})

test('adds a preset with parameters', async ({ page }) => {
  await page.goto('./')
  await form(page).getByRole('combobox', { name: /^Kernel/ }).selectOption('llm')
  await form(page).getByLabel('Batch size B').fill('32')
  await page.getByRole('button', { name: 'Add kernel' }).click()
  await expect(row(page, 'LLM decode step', 'H100')).toContainText('107.2 TFLOP/s')
  await expect(reading(page)).toContainText('Ignores KV cache')
})

test('adds a custom kernel with a measured time, then edits and removes it', async ({ page }) => {
  await page.goto('./')
  const f = form(page)
  await f.getByRole('combobox', { name: /^Kernel/ }).selectOption('custom')
  await f.getByLabel('FLOPs').fill('2e8')
  await f.getByLabel('Bytes moved').fill('1.2e9')
  await f.getByLabel('Measured time').fill('0.71642')
  await f.getByLabel('Name').fill('My kernel')
  await page.getByRole('button', { name: 'Add kernel' }).click()
  await expect(reading(page)).toContainText('50% of attainable')
  // The time was measured on the H100, so it says nothing about the A100.
  await expect(page.locator('svg .measured')).toHaveCount(1)

  await page.getByRole('button', { name: 'Edit My kernel' }).click()
  await f.getByLabel('Measured time').fill('0.1')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(reading(page)).toContainText('efficiency is above 100%')

  await page.getByRole('button', { name: 'Remove My kernel' }).click()
  await expect(page.locator('svg g.point')).toHaveCount(9)
})

test('explains bad input and leaves the chart alone', async ({ page }) => {
  await page.goto('./')
  const f = form(page)
  for (const [value, message] of [
    ['-5', 'Vector length n cannot be negative.'],
    ['abc', 'Vector length n must be a number.'],
    ['1.5', 'Vector length n must be a whole number.'],
    ['1,5', 'Vector length n must be a number.'],
  ] as const) {
    await f.getByLabel('Vector length n').fill(value)
    await page.getByRole('button', { name: 'Add kernel' }).click()
    await expect(f.getByRole('alert')).toHaveText(message)
  }
  await expect(page.locator('svg g.point')).toHaveCount(9)
})

test('a copy and a missing ceiling are explained, not plotted', async ({ page }) => {
  await page.goto('./?c=h100-sxm&k=custom~fp32~flops:0,bytes:1e9~~Copy&k=saxpy~fp16~n:1e6')
  await expect(page.getByText('Copy: Pure copy on H100')).toBeVisible()
  await expect(page.getByText('No ceiling on record for FP16 vector work on H100')).toBeVisible()
  await expect(page.locator('svg g.point')).toHaveCount(0)
})

test('zero bytes is plotted at infinite OI', async ({ page }) => {
  await page.goto('./?c=h100-sxm&k=custom~fp32~flops:1e9,bytes:0&s=0~h100-sxm')
  await expect(reading(page)).toContainText('Compute bound on H100')
  await expect(page.locator('svg g.point')).toHaveCount(1)
})

test('imports a CSV and reports bad rows by line', async ({ page }) => {
  await page.goto('./')
  await page.getByText('Import kernels from a file').click()
  const text = 'name,flops,bytes,precision\nGood one,1e12,1e10,fp32\nBad one,-1,1e10,fp32\nWorse,1,1,int8\n'
  await page.getByLabel('CSV or JSON file').setInputFiles({ name: 'k.csv', mimeType: 'text/csv', buffer: Buffer.from(text) })
  await expect(page.getByText('Kernels added: 1')).toBeVisible()
  await expect(page.getByText('Line 3: FLOPs cannot be negative.')).toBeVisible()
  await expect(page.getByText(/Line 4: Unknown precision "int8"/)).toBeVisible()
  await expect(row(page, 'Good one', 'H100')).toContainText('67 TFLOP/s')
})

test('a shared URL restores the view after reload', async ({ page }) => {
  await page.goto('./')
  await page.getByRole('checkbox', { name: 'A100' }).uncheck()
  await page.getByRole('slider', { name: /Bandwidth/ }).fill('1')
  await page.getByRole('button', { name: 'Show working for GEMM on MI300X' }).click()
  await expect(page).toHaveURL(/w=1,1,2,1.*s=2~mi300x/)
  await page.reload()
  await expect(page.locator('svg g.point')).toHaveCount(6)
  await expect(reading(page).getByRole('heading', { level: 2 })).toHaveText('GEMM on MI300X')
  await expect(row(page, 'SAXPY', 'H100')).toContainText('1.1167 TFLOP/s')
})

test('a damaged link opens and says what was skipped', async ({ page }) => {
  await page.goto('./?c=h100-sxm,gone&k=saxpy~fp32~n:-1&k=dot~fp32')
  await expect(page.getByText('Chip "gone" is not in this version.')).toBeVisible()
  await expect(page.getByText(/Skipped a kernel: Vector length n cannot be negative/)).toBeVisible()
  await expect(page.locator('svg g.point')).toHaveCount(1)
})

test('the guided example shows that only bandwidth helps SAXPY', async ({ page }) => {
  await page.goto('./')
  await page.getByRole('button', { name: 'Double the peak' }).click()
  await expect(row(page, 'SAXPY', 'H100')).toContainText('558.33 GFLOP/s')
  await page.getByRole('button', { name: 'Double the bandwidth' }).click()
  await expect(row(page, 'SAXPY', 'H100')).toContainText('1.1167 TFLOP/s')
  // A source must be quoted with the figure it printed, not the what-if figure.
  await expect(reading(page).getByRole('link', { name: /memory bandwidth, 3.35 TB/ })).toBeVisible()
})

test('the guided example keeps the kernels already on the chart', async ({ page }) => {
  await page.goto('./?c=mi300x&k=dot~fp32~n:1e6~~Mine')
  await page.getByRole('button', { name: 'Double the bandwidth' }).click()
  await expect(row(page, 'Mine', 'MI300X')).toBeVisible()
  await expect(row(page, 'SAXPY', 'H100')).toContainText('1.1167 TFLOP/s')
})

test('a point can be activated without a pointer', async ({ page }) => {
  await page.goto('./')
  await page.locator('[data-key="2~a100-80gb-sxm"]').dispatchEvent('click')
  await expect(reading(page).getByRole('heading', { level: 2 })).toHaveText('GEMM on A100')
})

test('the chart works from the keyboard', async ({ page }) => {
  await page.goto('./')
  await page.getByRole('button', { name: /^SAXPY\. Memory bound on H100/ }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(reading(page).getByRole('heading', { level: 2 })).toHaveText('7-point stencil on H100')
  await page.keyboard.press('ArrowUp')
  await expect(reading(page).getByRole('heading', { level: 2 })).toHaveText('7-point stencil on MI300X')
  await expect(page.locator('svg g.point:focus')).toHaveCount(1)
})

test('hovering a point reads it out, and leaving restores the selection', async ({ page }) => {
  await page.goto('./')
  await page.locator('[data-key="2~a100-80gb-sxm"] .dot').hover()
  await expect(reading(page).getByRole('heading', { level: 2 })).toHaveText('GEMM on A100')
  await page.getByRole('heading', { level: 1 }).hover()
  await expect(reading(page).getByRole('heading', { level: 2 })).toHaveText('SAXPY on H100')
})

test('exports CSV and SVG', async ({ page }) => {
  await page.goto('./')
  const save = async (name: string) => {
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name }).click()])
    return readFile(await file.path(), 'utf8')
  }
  const csv = (await save('Save CSV')).trim().split('\n')
  expect(csv).toHaveLength(10)
  expect(csv[1]).toContain('SAXPY,NVIDIA H100 SXM,fp32,ok,200000000,1200000000,')
  const svg = await save('Save SVG')
  expect(svg).toContain('MI300X')
  expect(svg).not.toContain('var(')
  expect(svg.match(/transform="translate\([\d.]+, [\d.]+\)"/g)).toHaveLength(9)
  expect(await page.evaluate((s) => new DOMParser().parseFromString(s, 'image/svg+xml').querySelector('parsererror'), svg)).toBeNull()
})

test('imports JSON with parameters and a measured time', async ({ page }) => {
  await page.goto('./')
  await page.getByText('Import kernels from a file').click()
  const example = await page.locator('.csv pre').last().innerText()
  await page.getByLabel('CSV or JSON file').setInputFiles({ name: 'k.json', mimeType: 'application/json', buffer: Buffer.from(example) })
  await expect(page.getByText('Kernels added: 2')).toBeVisible()
  await expect(row(page, 'Particle push', 'H100')).toBeVisible()
  await expect(page.locator('svg .measured')).toHaveCount(1)
  const schema = await page.request.get('./kernels.schema.json')
  expect(schema.ok()).toBe(true)
})

test('the sweeps say where each chip turns compute bound', async ({ page }) => {
  await page.goto('./')
  const explore = page.getByRole('region', { name: 'When does a kernel turn compute bound?' })
  await expect(explore).toContainText('H100 balances at 295 FLOP/byte for FP16. This kernel can turn compute bound from batch 296 at the earliest.')
  await expect(explore).toContainText('H100 balances at 20 FLOP/byte for FP32. This kernel can turn compute bound once the cache holds at least 25.6 kB.')
  await explore.getByRole('slider', { name: /Cache size/ }).fill('10')
  await expect(explore).toContainText('OI 8 FLOP/byte')
  await expect(page).toHaveURL(/x=10,5/)
  await explore.getByRole('button', { name: 'Add this point to the chart' }).first().click()
  await expect(reading(page)).toContainText('Memory bound on H100')
  await expect(reading(page)).toContainText('leading-order lower bound')
})

test('compares two chips and shares the comparison', async ({ page }) => {
  await page.goto('./')
  await page.getByRole('button', { name: 'Compare two chips' }).click()
  await page.getByLabel('Second chip').selectOption('l40s')
  const line = (name: string) => page.getByRole('row').filter({ has: page.getByRole('rowheader', { name, exact: true }) })
  await expect(line('Bandwidth')).toContainText('864 GB/s')
  await expect(line('FP64 vector').first()).toContainText('not on record')
  await expect(line('SAXPY, FP32')).toContainText('558.33 GFLOP/s')
  await expect(page).toHaveURL(/v=h100-sxm,l40s/)
  await page.reload()
  await expect(line('Bandwidth')).toContainText('864 GB/s')
  const { violations } = await new AxeBuilder({ page }).analyze()
  expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([])
  await page.getByRole('button', { name: 'Back to the chart' }).click()
  await expect(page.locator('svg g.point')).toHaveCount(9)
})

test('empty states tell the user what to do', async ({ page }) => {
  await page.goto('./?c=&k=')
  await expect(page.getByText('Pick a chip above to draw its roofline.')).toBeVisible()
  await expect(page.getByText('No kernels yet.')).toBeVisible()
  await page.getByRole('checkbox', { name: 'H100' }).check()
  await expect(page.locator('.chart:not(.sweep) svg path.roof')).toHaveCount(1)
})

for (const colorScheme of ['light', 'dark'] as const) {
  for (const width of [375, 1440]) {
    test(`no serious accessibility issues, ${colorScheme} at ${width}px`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
      await page.setViewportSize({ width, height: 900 })
      await page.goto('./?c=h100-sxm,mi300x&k=saxpy~fp32~~5@h100-sxm&k=gemm~fp16&k=saxpy~fp16&k=bad&w=1,2,1,1&s=0~h100-sxm')
      await page.getByRole('button', { name: 'Show working for GEMM on H100' }).click()
      for (const summary of await page.locator('summary').all()) await summary.click()
      await page.getByLabel('Vector length n').fill('-1')
      await page.getByRole('button', { name: 'Add kernel' }).click()
      const { violations } = await new AxeBuilder({ page }).analyze()
      expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([])
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    })
  }
}

test('charts shrink with the window, so the page never scrolls sideways', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 900 })
  await page.goto('./')
  const chart = page.locator('.sweep svg').first()
  await expect(chart).toBeVisible()
  await page.setViewportSize({ width: 375, height: 900 })
  await expect.poll(() => chart.evaluate((el) => el.getBoundingClientRect().width)).toBeLessThan(375)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
})

test('shows the T4 runs with their efficiency and loads them on the chart', async ({ page }) => {
  await page.goto('./')
  const measured = page.getByRole('region', { name: 'Measured on T4', exact: true })
  const line = (name: string) => measured.getByRole('row').filter({ has: page.getByRole('rowheader', { name, exact: true }) })
  await expect(line('SAXPY n=1e8')).toContainText('74.9%')
  await expect(line('SAXPY n=1e8')).toContainText('79.9%')
  await expect(line('GEMM 2048')).toContainText('throttled state')
  await expect(measured).toContainText('780 MHz, 90.9% of the clock-adjusted roof, 44.6% of the published one.')
  await expect(measured.getByRole('img', { name: /20 timed runs of GEMM 2048/ }).locator('circle')).toHaveCount(20)

  await measured.getByRole('button', { name: 'Replace the chart with these runs' }).click()
  await expect(page.locator('svg g.point')).toHaveCount(12)
  await expect(page.locator('svg .measured')).toHaveCount(12)
  await expect(reading(page)).toContainText('76.5% of attainable')
  await expect(page).toHaveURL(/c=t4/)
  await page.reload()
  await expect(page.locator('svg .measured')).toHaveCount(12)
})
