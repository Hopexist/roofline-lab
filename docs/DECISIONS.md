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
- NVIDIA H100 and H200 pages print TF32, FP16 and BF16 only "with sparsity", so dense is stored as half the printed figure and `note` says so.
- L40S FP16 is stored as the printed dense 362.05 TFLOP/s, although half of the sparse 733 would be 366.5.
- MI300X numbers come from AMD's ROCm documentation: AMD's product pages and datasheets timed out in every attempt on 2026-12-25.
- MI300X TF32 is left out: the ROCm table calls it a vector rate, which conflicts with how the other matrix rows are listed.
- MI325X, RTX 4090 and server CPUs are left out: no vendor page that could be opened confirmed all the numbers needed.
- Memory type (HBM3 and so on) is not stored, because the pages used do not all print it.
