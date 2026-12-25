# Decisions

One line each: choice, then reason. Newest last.

- The repo root is this folder, whatever its local name; the GitHub repo is `roofline-lab`. Avoids a nested project.
- Commits use a GitHub noreply address, because the repo is public.
- TypeScript stays on 6.0: `typescript-eslint` 8 does not support TypeScript 7 yet.
- The CLI runs its TypeScript directly on Node (type stripping), so there is no `tsx` dependency. It needs Node 24 or newer.
- Preview and e2e use port 4317, because Vite's default 4173 was taken by another program on the dev machine.
- `gemm --n 4096` means a 4096 cube: sizes left out copy an earlier size. Matches the CLI example in the brief.
- A custom kernel has a "runs on matrix units" switch, off by default, because only the user knows which ceiling applies.
- What-if changes drop a measured time: it belongs to the real run, not the hypothetical one.
- A measured time is tied to the one chip it was run on. Applying it to every chip would invent efficiencies nobody measured.
- NVIDIA H100 and H200 pages print TF32, FP16 and BF16 only "with sparsity", so dense is stored as half the printed figure and `note` says so.
- L40S FP16 is stored as the printed dense 362.05 TFLOP/s, although half of the sparse 733 would be 366.5.
- MI300X numbers come from AMD's ROCm documentation, and are consistent with AMD's product page, which rounds FP16 to 1.3 PFLOPs and lists BF16 only with sparsity. That page timed out for automated fetches but opened in a browser on 2026-12-25.
- MI300X TF32 is stored as a matrix rate, as AMD's product page labels it. The ROCm table calls the same rate a vector one.
- T4 bandwidth is stored as 320 GB/s. NVIDIA's product page and product brief say 320, its datasheet says 300. The clock and bus width in the brief give 320, and the higher figure is the safe one for an upper bound.
- MI325X, RTX 4090 and server CPUs are left out: no vendor page that could be opened confirmed all the numbers needed.
- Memory type (HBM3 and so on) is not stored, because the pages used do not all print it.
- Design direction: log-log chart paper on an instrument bench. The chart sheet is the page's one bold element; the rest is quiet.
  - Each kernel is a vertical cursor, because its OI is the same on every chip. One label per kernel then serves every chip.
  - One typeface, Archivo: wide for the title, condensed for readings. Colour identifies the chip only, and every roof is also labelled with its name.
  - Light is cool enamel and white paper; dark is deep blue-green glass. Both chip palettes pass a colour-blindness and contrast check.
  - Motion does two jobs: drawing the route to the limiting roof, and moving a point when an input changes.
- `d3-scale` is not used: a log scale is one line, so the dependency was not needed.
- The arithmetic sits beside the chart rather than in a tooltip, so it works by touch and keyboard and does not cover the lines.
- The chart holds 20 kernels at most, to keep the labels readable.
- CSV import takes custom kernels only (FLOPs and bytes). Presets have parameters that differ by kernel, which would need a column for each.
- `pr-review-toolkit` was not available, so the Phase 5 review used the `code-review` skill over the whole project.
- FLOPs and bytes must be 0 or between 1 and 1e30, so no later product or ratio can overflow.
- In number fields, commas may only group thousands. `1,5` is an error, not 15.
- L2 and last-level cache roofs were skipped. No vendor page that could be opened gives a cache bandwidth, and secondary reports of AMD's figure disagree with each other.
- The two sweeps use fixed cases (GEMM FP32 4096 cubed, LLM decode FP16 with 7e9 parameters), so they need one slider each. They use published chip values, not the what-if sliders, and their crossings are the earliest possible because traffic is a best case. Other cases can be added as kernels.
- Crossing points are found by bisection on the kernel function itself, so no formula is written twice.
- JSON import takes every kernel with its parameters. A test checks that the published schema matches the code.
- The comparison is a view of the same page, set by the URL, so it needs no router. It uses published peaks and ignores the what-if sliders.
- The measuring notebook writes two files: one the app imports, and one with the GPU, driver, versions and every sample. The import format stays strict that way.
