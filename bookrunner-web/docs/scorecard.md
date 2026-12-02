# Test scorecard

Numbers as of Dec 1, 2026, on `main`. Refresh before printing: `npx vitest run --reporter=json --outputFile=test-results.json && npm run coverage && npm run metrics`.

## Tests

| Type | Count |
|---|---|
| Unit (lib, scripts, server actions and routes) | 759 |
| Component (React Testing Library) | 131 |
| Eval and answer-key tests | 47 |
| **Total** | **937 passing**, 0 failing (1 todo) |

The database tests above run real Postgres (PGlite) with our row-level security. Plus the scorer's own tests (`node --test eval/benchmark/score.test.mjs eval/hard/*.test.mjs`).

## Who wrote them

| | Hand-written `[manual]` | Target |
|---|---|---|
| Ausdin | 6 | ≥ 5 ✅ |
| Sean | 5 | ≥ 5 ✅ |
| Katie | 5 | ≥ 5 ✅ |
| **Team** | **16** | **≥ 15** ✅ |

Everything else was written by coding agents, test first, and reviewed by us. `npm run metrics` counts `[manual]` tests by git author.

## Coverage (lines)

| Area | Coverage |
|---|---|
| Overall (`lib/` and `app/`, as set in `vitest.config.ts`) | 92.4% |
| `lib/ai/` (the AI step and its checks) | 87.6% |
| `lib/db/` | 96.1% |
| `lib/excel/` | 97.7% |

## Mutation score (AI step)

| | Score |
|---|---|
| Alpha (Nov 5) | 73.4% (456 / 621 mutants killed) |
| Beta target | ≥ 80%; `npm run mutate` fails the run below 80 |
| Beta | 89.0% (1907 / 2152 mutants killed, Dec 1, PR #109) |

Second opinion and peer tips merged after this run, so rerun `npm run mutate` before printing.

## Accuracy (see `eval/report.md`)

| Measure | Target | Bookrunner | ChatGPT |
|---|---|---|---|
| Invented items saved without a flag | 0 | _live runs pending_ | 3 |
| Stress set, one note at a time | ≥ 40 / 42 | _pending_ | 40 / 42 |
| Scale set | ≥ 16 / 17 | _pending_ | 15 / 17 |
| False overdue on Today | 0 | _pending_ | 0 |
| Guessed bank shorthand | 0 | _pending_ | 2 |

The ChatGPT stress and scale totals include the R2 and Q3 hand rescore documented in [eval/chatgpt.json](../eval/chatgpt.json).
