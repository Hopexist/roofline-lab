# roofline-lab

A static web app and CLI that take a GPU kernel's work (FLOPs) and memory traffic (bytes), then show where it lands on the roofline of different chips and what limits it. TypeScript, no backend. Read `PLAN.md` for phases and status.

Audience: recruiters and engineers in GPU architecture. Correct numbers with visible sources matter more than feature count.

## Commands

Create these scripts in Phase 0 and keep them working.

| Command | Does |
|---|---|
| `npm run dev` | Vite dev server |
| `npm run check` | typecheck + lint + unit tests + build. Must pass before every push |
| `npm run e2e` | Playwright tests against the production build |
| `npm run cli -- --kernel gemm --n 4096 --precision fp32 --chip h100-sxm` | Same analysis in the terminal |

## Stack

Vite, React, strict TypeScript, Vitest, @playwright/test, ESLint. The chart is hand-written SVG; `d3-scale` is allowed, chart libraries are not. Ask "does this need a dependency?" before adding one.

## Layout

```
src/core/      pure model: roofline, kernels, validation. No React, DOM or I/O
src/data/      chips.json (each number has a source), kernel presets
src/ui/        React components and SVG chart
src/cli/       thin wrapper over src/core
tests/         golden, property and e2e tests
docs/          MODEL.md (derivations, limits), DECISIONS.md
```

The UI and CLI both call `src/core`. Never repeat a formula in either.

## The model

Internal units: FLOP, byte, FLOP/s, byte/s, seconds. Convert only when displaying. All prefixes are decimal (1 GB/s = 1e9 B/s). FLOP = one operation; FLOP/s = rate. Do not mix them in labels.

```
OI            = flops / bytes                       (FLOP/byte)
attainable    = min(peak, OI * bandwidth)           (FLOP/s)
balance point = peak / bandwidth                    (FLOP/byte)
min time      = max(flops / peak, bytes / bandwidth)
bound         = memory if OI < balance, compute if OI > balance, balanced if equal (1e-9 relative)
```

- `bytes` is traffic at the memory level being plotted (off-chip HBM/GDDR), not the size of the arrays.
- An FMA counts as 2 FLOPs.
- `flops > 0, bytes = 0` is valid: OI is infinite and the kernel is compute bound. `flops = 0` is a pure copy: it has a time but no place on a log axis, so say so in the UI. Negative, NaN and infinite inputs are rejected with a clear message.
- Optional `measuredTimeMs` gives achieved FLOP/s and efficiency = achieved / attainable. Efficiency above 1 means wrong inputs: show a warning, do not clamp.

### Ceilings and precision

Each chip lists ceilings as `{ precision, unit: "vector" | "matrix", flopsPerSec }`. Matrix kernels (GEMM, conv, LLM) use the matching matrix ceiling, else the vector ceiling of the same precision. Other kernels use the vector ceiling only. If none exists, show "no ceiling on record" for that chip. Never substitute another precision. NVIDIA TF32 is its own precision, not FP32.

### Kernel formulas

`w` = bytes per element. Assumptions belong next to the result in the UI, not only in docs.

| Kernel | FLOPs | Bytes | Assumption |
|---|---|---|---|
| SAXPY | 2n | 3nw | no write-allocate; a toggle makes it 4nw |
| Dot | 2n | 2nw | |
| GEMV m x n | 2mn | w(mn + n + m) | x and y moved once |
| GEMM m x n x k | 2mnk | w(mk + kn + mn) | everything fits in cache: best case |
| 7-point stencil, N cells | 8N | 2Nw; 8Nw with no reuse | 6 adds + 2 muls; ideal reuse reads each cell once |
| SpMV CSR | 2nnz | nnz(w+4) + 4(rows+1) + w(rows + cols) | 4-byte indices, x read once |
| Complex FFT, N = 2^p | 5N log2 N | 4Nw per pass | w is one real; user sets passes |
| Conv2D | 2 Cin Cout Kh Kw Hout Wout | w(input + weights + output) | groups = 1, no bias |
| LLM decode step | 2 P B | P w | P params, batch B; ignores KV cache and attention traffic |

GEMM option "finite cache": bytes = max(best case, 2wmnk / sqrt(S)), S = cache size in elements. This is a leading-order lower bound for large matrices. Label it that way.

### Golden values

Put these in `tests/golden` exactly. They were computed separately from this project. If a test disagrees, the code is wrong; do not edit the expected value.

Chips, dense (no sparsity):

| Chip | FP64 vec | FP32 vec | FP16 matrix | Bandwidth | Balance FP64 / FP32 / FP16 |
|---|---|---|---|---|---|
| NVIDIA H100 SXM | 34 TFLOP/s | 67 | 989.5 | 3350 GB/s | 10.149 / 20.000 / 295.373 |
| NVIDIA A100 80GB SXM | 9.7 | 19.5 | 312 | 2039 GB/s | 4.757 / 9.564 / 153.016 |
| AMD MI300X | 81.7 | 163.4 | 1307.4 | 5300 GB/s | 15.415 / 30.830 / 246.679 |

| Case | FLOPs | Bytes | OI | H100 GFLOP/s | A100 | MI300X |
|---|---|---|---|---|---|---|
| SAXPY FP32 n=1e8 | 2e8 | 1.2e9 | 0.166667 | 558.33 | 339.83 | 883.33 |
| Dot FP32 n=1e8 | 2e8 | 8e8 | 0.25 | 837.5 | 509.75 | 1325 |
| GEMV FP32 16384² | 536870912 | 1073872896 | 0.499939 | 1674.80 | 1019.38 | 2649.68 |
| GEMM FP32 4096³ | 137438953472 | 201326592 | 682.6667 | 67000 (compute) | 19500 (compute) | 163400 (compute) |
| Stencil FP32 512³, ideal reuse | 1073741824 | 1073741824 | 1 | 3350 | 2039 | 5300 |
| SpMV FP64, 1e6 rows and cols, 1e7 nnz | 2e7 | 140000004 | 0.142857 | 478.57 | 291.29 | 757.14 |
| FFT FP32 N=2^20, 1 pass | 104857600 | 16777216 | 6.25 | 20937.5 | 12743.75 | 33125 |
| Conv FP32 64 to 64, 3x3, 56x56 same | 231211008 | 1753088 | 131.88785 | 67000 (compute) | 19500 (compute) | 163400 (compute) |
| LLM decode FP16, 7e9 params, B=1 | 1.4e10 | 1.4e10 | 1 | 3350 (4.1791 ms) | 2039 (6.8661 ms) | 5300 (2.6415 ms) |
| LLM decode FP16, 7e9 params, B=32 | 4.48e11 | 1.4e10 | 32 | 107200 | 65248 | 169600 |

Rows without a note are memory bound on all three chips.

## Chip data rules

- Every number in `chips.json` has `sourceUrl`, `retrieved` date and `note`. Prefer the vendor datasheet.
- Vendor tables often print sparse numbers. NVIDIA's H100 page lists FP16 as 1,979 TFLOP/s *with sparsity*; dense is half. Store dense only and explain it in `note`.
- Record the exact variant (SXM or PCIe, memory size). Variants differ in bandwidth.
- If a number cannot be confirmed from a page you opened, leave the chip out. Never fill it from memory.

## Honesty rules

- A roofline is an upper bound. Write "attainable" or "at best", never "will run at".
- Claim measured GPU results only for the runs in `data/measured` (NVIDIA T4). Every other chip is theoretical unless a user types a time in.
- README claims must match what the code does today.

## UI rules

- Log-log axes with real tick labels. Text states the bound; color never carries it alone.
- Keyboard usable, visible focus, WCAG AA contrast, `prefers-reduced-motion` respected, works at 375 px wide.
- State lives in the URL so any view can be shared.

## Git

- Small conventional commits (`feat:`, `fix:`, `test:`, `docs:`). Push to `main` after each phase and whenever `npm run check` passes on useful work.
- Never force-push, rewrite history, skip hooks, or weaken or delete a test to go green.
- Never commit secrets, `.env`, `node_modules`, `dist` or `.autorun`.

## Decisions

When something is unclear, pick the simpler option that keeps the numbers right, add one line to `docs/DECISIONS.md` (choice, reason), and continue.
