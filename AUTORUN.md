2-hour autorun
1. Set up once
Put `CLAUDE.md`, `PLAN.md` and this file in a new folder called `roofline-lab`, open a terminal there, and run:

```bash
claude update
claude plugin install superpowers@claude-plugins-official
claude plugin install frontend-design@claude-plugins-official
claude plugin install playwright@claude-plugins-official
claude plugin install pr-review-toolkit@claude-plugins-official

git init -b main
git add CLAUDE.md PLAN.md AUTORUN.md
git commit -m "docs: add project brief and plan"
gh repo create roofline-lab --public --source=. --push
gh api --method POST "repos/{owner}/{repo}/pages" -f build_type=workflow
```

This makes a public repo, which free GitHub accounts need for Pages.
2. Start

```bash
claude --permission-mode auto
```

Accept the folder trust prompt. Then paste this as one message:

```text
/goal Build roofline-lab by following CLAUDE.md and PLAN.md in this folder, unattended, for up to 2 hours.

START: if .autorun/start does not exist, create it holding the current Unix time. At the end of every turn, print elapsed minutes from that file, the current phase, the last `npm run check` result, and `git status -sb`.

NO QUESTIONS: I am away. Never ask me anything, wait for approval, or stop to offer options. When something is unclear, choose the simpler option that keeps the numbers right, log it in docs/DECISIONS.md, and continue. PLAN.md is the approved design, so skip any plugin step that asks for sign-off.

WORK: do phases 0 to 5 in order, then Phase 6 with the time left. Use the plugins as PLAN.md says. Write golden tests before the model code. Tick boxes and add to the status log as you go. Do not start long background jobs that nothing is waiting on; stop dev servers you started.

GIT: you may commit and push directly to main of this repo's origin without asking. Push after each phase and at least every 20 minutes when `npm run check` passes. Pushing to main deploys to GitHub Pages; that is approved. Never force-push, rewrite history, commit secrets, touch other repos, or spend money.

WHEN STUCK: after 3 failed attempts at one problem, take a simpler route, log it, and move on. If a command is blocked by permissions, do not work around the block; find an allowed approach or skip it and log it. If push fails, keep committing locally and retry later.

TRUTH: never edit a golden value, weaken a test, invent a chip spec, or claim a measured GPU result. Leave out any chip you cannot confirm from a page you opened.

TIME: at 60 minutes, Phase 3 should be working; if not, cut CSV import, SVG export and extra chips. At 75 minutes, start Phase 4 whatever is left. At 100 minutes, start no new features: finish Phase 5. At 115 minutes, stop work, get main passing and push.

DONE when Claude's own output shows either (a) phases 0 to 5 are complete, the Phase 6 backlog is complete, `npm run check` and `npm run e2e` exit 0, and main is pushed with a clean tree; or (b) at least 115 minutes have elapsed and the latest passing work is pushed, or the push error is shown. Finish with a report: live URL, what works, what was cut, decisions I should review, and anything unverified.
```

3. Before you walk away

* Keep the computer plugged in, awake and online. Sleep stops the run.
* Watch until the first push succeeds, so a login problem does not cost you the 2 hours.
* Use auto mode, not `--dangerously-skip-permissions`.

`/goal` shows progress and `/goal clear` stops it. If the session closes, run `claude --continue` in the folder; the start time is saved in `.autorun/start`. For a fresh 2 hours, delete that file and paste the prompt again.
