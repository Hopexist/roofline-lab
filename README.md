# roofline-lab

See where a GPU kernel lands on the roofline of different chips, and what limits it: memory or compute.

**[Open the app](https://hopexist.github.io/roofline-lab/)**

![Log-log roofline chart. SAXPY and a 7-point stencil sit on the sloped, memory-bound part of the H100, A100 and MI300X rooflines. GEMM sits on the flat, compute-bound part.](docs/screenshot.png)

You give it a kernel's work (FLOPs) and memory traffic (bytes). It shows the best rate the chip could reach, which limit applies, the least time it could take, and the arithmetic, assumptions and vendor source behind each number.

## Worked example

SAXPY (`y = a*x + y`) in FP32 does 2 FLOPs per element. It reads `x`, reads `y` and writes `y`, which is 12 bytes.

```
OI            = 2 / 12              = 0.167 FLOP/byte
memory allows = 0.167 × 3.35 TB/s   = 558 GFLOP/s     (H100 SXM)
compute allows                      = 67 TFLOP/s
attainable    = the smaller         = 558 GFLOP/s, 0.83% of peak
```

So SAXPY is memory bound on an H100. Doubling the chip's compute changes nothing; doubling its bandwidth doubles the limit. The app has buttons that show both.

## What it does

- Draws a log-log roofline for up to six chips, with up to 20 kernels.
- Has nine kernel presets (SAXPY, dot, GEMV, GEMM, 7-point stencil, SpMV, FFT, Conv2D, LLM decode), plus custom kernels.
- Includes twelve runs measured on a T4, with the efficiency of each.
- Compares a time you measured with the limit, on the chip you measured it on.
- Scales FLOPs, bytes, bandwidth or peak to answer "what if".
- Shows the earliest point where GEMM can turn compute bound as its cache grows, and LLM decode as its batch grows.
- Compares two chips side by side: bandwidth, peaks, balance points and your kernels.
- Imports kernels from CSV, or from JSON with a [published schema](public/kernels.schema.json), and says which entry has an error. Exports results as CSV and the chart as SVG.
- Keeps the whole view in the URL, so a link reopens it.

## Chips

NVIDIA H100 SXM, H200 SXM, A100 80GB SXM, L40S and T4, and AMD MI300X. Every number in [`chips.json`](src/data/chips.json) has the page it came from, the date it was read and a note on how. All rates are dense: where a vendor prints only a figure with sparsity, the note says so.

## Run it

Needs Node 24 or newer.

```bash
npm install
npm run dev      # the app
npm run check    # typecheck, lint, unit tests, build
npm run e2e      # browser tests; first run: npx playwright install chromium
```

The same model in a terminal:

```bash
npm run cli -- --kernel gemm --n 4096 --precision fp32 --chip h100-sxm
npm run cli -- --kernel llm --batch 32 --json
npm run cli -- --help
```

## Measured on T4

Twelve FP32 runs on a free Colab T4, taken on 2026-12-25 with driver 580.82.07 and PyTorch 2.14.1 (CUDA 13.0). Each time is the median of 20 runs. The raw files are in [`data/measured`](data/measured). Only the T4 has measurements; every other chip here is theoretical.

| Kernel | Attainable, at best | Measured | Efficiency | Efficiency at 300 GB/s |
|---|---|---|---|---|
| SAXPY n=5e7 | 53.33 GFLOP/s | 40.82 GFLOP/s | 76.5% | 81.6% |
| SAXPY n=1e8 | 53.33 GFLOP/s | 39.96 GFLOP/s | 74.9% | 79.9% |
| SAXPY n=2e8 | 53.33 GFLOP/s | 40.14 GFLOP/s | 75.3% | 80.3% |
| Dot n=5e7 | 80 GFLOP/s | 64.78 GFLOP/s | 81.0% | 86.4% |
| Dot n=1e8 | 80 GFLOP/s | 64 GFLOP/s | 80.0% | 85.3% |
| Dot n=2e8 | 80 GFLOP/s | 63.97 GFLOP/s | 80.0% | 85.3% |
| GEMV 8192 | 160 GFLOP/s | 132.1 GFLOP/s | 82.6% | 88.1% |
| GEMV 16384 | 160 GFLOP/s | 134.7 GFLOP/s | 84.2% | 89.8% |
| GEMV 24576 | 160 GFLOP/s | 135.1 GFLOP/s | 84.5% | 90.1% |
| GEMM 2048 | 8.1 TFLOP/s | 3.611 TFLOP/s (throttled state) | 44.6% | no change |
| GEMM 4096 | 8.1 TFLOP/s | 3.963 TFLOP/s | 48.9% | no change |
| GEMM 8192 | 8.1 TFLOP/s | 3.788 TFLOP/s | 46.8% | no change |

**320 or 300 GB/s?** NVIDIA's documents disagree. The [product page](https://www.nvidia.com/en-us/data-center/tesla-t4/) prints 320+ GB/s, the product brief says up to 320, and the [datasheet](https://www.nvidia.com/content/dam/en-zz/Solutions/Data-Center/tesla-t4/t4-tensor-core-datasheet-951643.pdf) prints 300. The app uses 320, so the efficiencies above may be low. The last column uses 300. GEMM is limited by compute, so bandwidth does not change its result.

### Why each kernel falls short

Clocks, power and throttle reasons are single readings from a separate pass that ran each kernel for about 1.5 seconds. They were not taken during the timed runs.

**SAXPY, dot and GEMV: 75% to 85% of the limit.**

- Recorded: memory ran at 5000 MHz of a possible 5001, so a slow memory clock is unlikely to explain the gap. ECC was on.
- Likely cause of part of the gap: ECC, because its check data also has to be stored and moved. There is no run with ECC off, so this is not proven.
- Likely cause of the rest: memory overheads such as refresh and switching between reads and writes, which the published bandwidth leaves out. SAXPY is the only one of the three that writes a large array, and it is the lowest. These runs do not separate those effects.
- The power cap was active in eight of these nine readings. The data does not show whether it slowed them.

**GEMM: 45% to 49% of the limit.**

- Recorded: the GPU drew 67 to 70 W against a 70 W limit, and reported its software power cap as the throttle reason (`0x4`). The SM clock read 765 to 810 MHz, about half of the 1590 MHz maximum.
- Estimate: scaling the published peak by the recorded clock gives a lower, clock-adjusted roof. GEMM reaches 91% to 97% of it, so the lower clock is the likely cause of most of the gap. This is an estimate, because each clock is one reading from the separate pass.

| Kernel | SM clock reading | Clock-adjusted roof (estimate) | Measured | Share of that roof |
|---|---|---|---|---|
| GEMM 2048 | 780 MHz | 3.974 TFLOP/s | 3.611 TFLOP/s | 90.9% |
| GEMM 4096 | 810 MHz | 4.126 TFLOP/s | 3.963 TFLOP/s | 96.0% |
| GEMM 8192 | 765 MHz | 3.897 TFLOP/s | 3.788 TFLOP/s | 97.2% |

- The cause of the last 3% to 9% is unknown.

### Runs to read with care

- **GEMM 2048** slowed down while it was being timed, from 2.85 ms in the first run to about 4.8 ms from the ninth on. Its median describes the throttled state. The power cap is the likely cause, but no clock was recorded for each run. A check of the maximum against the median misses this, because the median is already slow. The app plots all 20 runs.
- **Dot n=5e7** took about 2.0 ms in its first three runs, then 1.54 ms. The cause is unknown. The median is not affected.
- **SAXPY n=5e7** has a clock reading of 615 MHz with no throttle reason, which does not fit the other runs. No conclusion is drawn from it.

### Measure it yourself

[`notebooks/measure.ipynb`](https://colab.research.google.com/github/Hopexist/roofline-lab/blob/main/notebooks/measure.ipynb) made these files. It runs on a free Colab T4 and writes JSON that the app can import.

## Limits

A roofline is an upper bound. It leaves out latency, cache levels, occupancy and communication, so real kernels land on or below the line. Only the T4 results above were measured on a GPU. [docs/MODEL.md](docs/MODEL.md) has the derivations and the full list.

## Code

`src/core` holds the whole model and has no dependencies. The app and the CLI both call it. Golden values worked out separately from the code are in `tests/golden`. Choices made along the way are in [docs/DECISIONS.md](docs/DECISIONS.md).
