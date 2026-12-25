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

## Measure it yourself

[`notebooks/measure.ipynb`](https://colab.research.google.com/github/Hopexist/roofline-lab/blob/main/notebooks/measure.ipynb) times SAXPY, dot, GEMV and GEMM on a free Colab T4 and writes a JSON file the app can import. No results from it are included yet.

## Limits

A roofline is an upper bound. It leaves out latency, cache levels, occupancy and communication, so real kernels land on or below the line. Nothing here was measured on a GPU. [docs/MODEL.md](docs/MODEL.md) has the derivations and the full list.

## Code

`src/core` holds the whole model and has no dependencies. The app and the CLI both call it. Golden values worked out separately from the code are in `tests/golden`. Choices made along the way are in [docs/DECISIONS.md](docs/DECISIONS.md).
