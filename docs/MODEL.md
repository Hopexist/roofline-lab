# The model

A roofline gives an upper bound on how fast a kernel can run on a chip. It needs two facts about the kernel (FLOPs and bytes moved to or from memory) and two about the chip (peak rate and memory bandwidth).

## Units

FLOP, byte, FLOP/s, byte/s and seconds, everywhere in the code. Prefixes are decimal: 1 GB/s is 1e9 B/s. Conversion happens only when a number is shown. A fused multiply-add counts as 2 FLOPs.

## Derivation

A chip that computes and moves data at the same time needs at least

```
min time = max(flops / peak, bytes / bandwidth)
```

because neither part can finish sooner than its own full-speed time. Divide the FLOPs by that time and write OI for `flops / bytes`, the operational intensity:

```
attainable = flops / min time = min(peak, OI × bandwidth)
```

On log-log axes `OI × bandwidth` is a line of slope 1 and `peak` is a flat line. They meet at the balance point, `peak / bandwidth`. Below it memory is the limit, above it compute is. Within one part in 1e9 of it, the kernel is called balanced.

`bytes` is traffic at the level being plotted, here off-chip memory. It is not the size of the arrays: data that stays in cache costs nothing, and data read twice counts twice.

### Special cases

| Input | Result |
|---|---|
| bytes = 0 | OI is infinite and the kernel is compute bound. It is drawn at the right edge and marked ∞ |
| FLOPs = 0 | A pure copy. It has a minimum time but no place on a log axis, so it is listed under the chart |
| both 0, negative, NaN or infinite | Rejected with a message |

## Ceilings

Each chip lists a peak per precision, for its vector units and, where published, its matrix units. GEMM, convolution and LLM kernels use the matrix peak, or the vector peak of the same precision if there is no matrix one. Every other kernel uses the vector peak only. If there is neither, the app says "no ceiling on record". It never borrows another precision. NVIDIA's TF32 is a 19-bit format stored in 32 bits, so it is a precision of its own.

All stored peaks are dense. Several vendor pages print figures that assume sparsity; the `note` beside each number says how it was read.

## Kernel formulas

`w` is bytes per element.

| Kernel | FLOPs | Bytes | Why |
|---|---|---|---|
| SAXPY | 2n | 3nw | One multiply and one add per element. Read x, read y, write y. Write-allocate adds a fourth transfer |
| Dot | 2n | 2nw | Read x and y |
| GEMV, m × n | 2mn | w(mn + n + m) | The matrix once, x and y once |
| GEMM, m × n × k | 2mnk | w(mk + kn + mn) | Each matrix once. Best case: everything fits in cache |
| GEMM, finite cache | 2mnk | max(best case, 2wmnk / √S) | S is cache size in elements. A leading-order lower bound for large matrices |
| 7-point stencil, N cells | 8N | 2Nw, or 8Nw without reuse | 6 adds and 2 multiplies. Ideal reuse reads and writes each cell once |
| SpMV, CSR | 2 nnz | nnz(w + 4) + 4(rows + 1) + w(rows + cols) | Values and 4-byte column indices, row pointers, both vectors once |
| Complex FFT, N points | 5N log₂N | 4Nw per pass | A complex point is 2 reals, read and written each pass |
| Conv2D | 2 Cin Cout Kh Kw Hout Wout | w(input + weights + output) | groups = 1, no bias, one image |
| LLM decode step | 2PB | Pw | Every weight is read once and used for a multiply and an add per sequence. Ignores KV cache and attention |

## Measured time

A measured time gives achieved FLOP/s, and efficiency = achieved / attainable. It applies only to the chip it was measured on. Efficiency above 100% breaks the bound, so an input must be wrong. The app warns and does not clamp it. A what-if change drops the measured time, because the run did not happen on that hypothetical chip.

### Clock-adjusted roof

For the T4 runs the app also shows peak × recorded SM clock ÷ maximum SM clock. It assumes that the published peak is for the maximum clock and that compute scales with the clock. It is an estimate: each clock is one reading from a separate pass, not from the timed runs. It never replaces the published roof, and efficiency always uses the published one.

## What a roofline leaves out

- **Latency.** Pointer chasing and small transfers never reach the published bandwidth.
- **Cache levels.** Only off-chip memory is plotted. A kernel can be limited by L2 or by shared memory first.
- **Occupancy and scheduling.** Too few threads in flight leaves units idle.
- **Instruction mix.** The peak assumes nothing but fused multiply-adds. A kernel of plain adds can reach half of it at best.
- **Communication.** Traffic between GPUs or with the host is not counted.
- **Clocks and power.** Vendor peaks assume boost clocks that a heavy load may not hold.
- **Achievable bandwidth.** Published bandwidth is theoretical. Real streams reach less.

Each of these moves a real kernel down from the line, never above it.
