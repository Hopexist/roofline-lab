# Decisions

One line each: choice, then reason. Newest last.

- The repo root is this folder, whatever its local name; the GitHub repo is `roofline-lab`. Avoids a nested project.
- Commits use a GitHub noreply address, because the repo is public.
- TypeScript stays on 6.0: `typescript-eslint` 8 does not support TypeScript 7 yet.
- The CLI runs its TypeScript directly on Node (type stripping), so there is no `tsx` dependency. It needs Node 24 or newer.
- Preview and e2e use port 4317, because Vite's default 4173 was taken by another program on the dev machine.
