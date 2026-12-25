# Plan: roofline-lab

Tick boxes as work lands. A phase is done when its gate passes and it is pushed. Phases 0-5 are the product; Phase 6 is optional.

## Plugins

| Plugin | Use it for |
|---|---|
| `superpowers` | Test-driven development and systematic debugging. Skip its brainstorming and approval steps: this file is the approved design |
| `frontend-design` | Phase 4 visual direction, before writing any styling |
| `playwright` | Opening the app, screenshots, checking the live site |
| `pr-review-toolkit` | Review of the full diff in Phase 5 |

If a plugin is missing or fails twice, do the step without it and note that in `docs/DECISIONS.md`.

## Phase 0: Skeleton and deploy

- [x] Vite + React + strict TypeScript, scripts from `CLAUDE.md`, `.gitignore` (include `.autorun`)
- [x] `vite.config.ts` base path set to `/roofline-lab/`
- [x] GitHub Actions: `npm ci`, `check` and `e2e` on push, then deploy to Pages with the official Pages actions

**Gate:** CI is green and the placeholder page loads at the Pages URL. If only Pages fails, log it and move on.

## Phase 1: Core model

- [x] Write the golden tests first and watch them fail
- [x] `roofline.ts`: OI, attainable, balance, time, bound, efficiency, validation
- [x] `kernels.ts`: every formula in `CLAUDE.md`, each returning FLOPs, bytes and its assumptions
- [x] Property tests: attainable never exceeds peak or OI x bandwidth; `flops / min time` equals attainable; more bandwidth never lowers the result
- [x] Edge cases: zero bytes, zero FLOPs, negative, NaN, very large values

**Gate:** all golden values pass to 5 significant digits (or the digits printed).

## Phase 2: Chip data and CLI

- [x] `chips.json` with a schema test: every number positive, dense and sourced
- [x] H100 SXM, A100 80GB SXM, MI300X first
- [x] Add up to 5 more when a vendor page confirms them. Candidates: H200, MI325X, L40S, RTX 4090, one server CPU
- [x] CLI prints OI, attainable, bound, min time and assumptions; `--json` too

**Gate:** CLI output matches the golden table for all three chips.

## Phase 3: Working app

- [x] SVG roofline: log-log, one roof per selected chip, balance points marked, kernels plotted
- [x] Kernel form: presets with parameters, plus a custom kernel (FLOPs, bytes, precision, optional measured time)
- [x] Result table: chip by kernel with attainable, % of peak, bound, min time
- [x] One plain sentence per result, such as "Memory bound on H100: at most 0.83% of peak. Raising OI from 0.17 to 20 would reach the roof."
- [x] "What if" controls: scale FLOPs, bytes, bandwidth or peak and watch the point move
- [x] URL state, CSV kernel import with row-level errors, CSV and SVG export

**Gate:** e2e covers preset, custom kernel, bad input, CSV import and reload from a shared URL.

## Phase 4: UI/UX

Run `frontend-design` first and write the direction in `docs/DECISIONS.md`. It should feel like a precise lab instrument, not a generic dashboard template.

- [x] The chart is the hero. First load shows a real comparison: SAXPY, stencil and GEMM on H100, A100 and MI300X
- [x] Hover or focus on a point draws its path to the limiting roof and shows the arithmetic
- [x] Short guided example: why SAXPY cannot use an H100's compute
- [x] Labels that do not collide, with leader lines where points crowd
- [x] Light and dark themes, both designed; empty, error and loading states
- [x] Sources and assumptions one click from any number
- [x] Motion only where it explains something, and off under reduced motion

**Gate:** look at real screenshots at 375, 768 and 1440 px in both themes, list the problems found, fix them, and look again. Automated accessibility scan (`@axe-core/playwright`) has no serious issues. No console errors.

## Phase 5: Review and ship

- [x] `pr-review-toolkit` on the full diff; fix real findings, log rejected ones
- [x] Reopen each chip source and compare it with `chips.json`
- [x] `docs/MODEL.md`: derivations, assumptions, and what a roofline leaves out (latency, cache levels, occupancy, communication)
- [x] README: live link, screenshot, one worked example, how to run, limits
- [x] Load the live site and confirm one golden value on screen

**Gate:** `npm run check` and `npm run e2e` pass, CI is green, the live site works, everything is pushed.

## Phase 6: Backlog, in this order

1. [x] Finite-cache GEMM option, with a slider that shows OI falling as cache shrinks
2. [x] LLM view: decode OI against batch size, marking where each chip turns compute bound
3. Skipped: extra memory-level roofs (L2/LLC) where a vendor publishes bandwidth. No vendor page that could be opened gives one, see `docs/DECISIONS.md`
4. [x] Kernel spec import as JSON with a published schema
5. [x] Side-by-side chip comparison page

## Status log

Newest first: time, phase, what landed, what is next.

- 2026-12-25 01:25, phase 6: cache and batch sweeps, JSON import with schema, chip comparison. Cache roofs skipped for lack of a source. Next: nothing planned.
- 2026-12-25 02:00, after phase 6: T4 and MI300X TF32 added, twelve kernels measured on a Colab T4, with efficiencies in the app and README. Next: nothing planned.
- 2026-12-25 01:20, phase 5: review and fixes, all chip sources reopened and matched, MODEL.md, README, live site checked. Next: phase 6 backlog.
- 2026-12-25 01:15, phases 3 and 4: chart, kernel form, results table, what-if, URL state, CSV and SVG, both themes, accessibility scan. Next: docs, review, live check.
- 2026-12-25 01:02, phases 1 and 2: core model, golden and property tests, five sourced chips, CLI. Next: the app.
- 2026-12-25 00:57, phase 0: skeleton, CI and Pages workflow. Next: the core model.
