# Test scorecard

Numbers as of Dec 1, 2026, on `main` plus Katie's open PRs (#94–#98) and this change. Refresh before printing: `npx vitest run --reporter=json --outputFile=test-results.json && npm run coverage && npm run metrics`.

## Tests

| Type | Count |
|---|---|
| Unit (lib, scripts) | 464 |
| Component (React Testing Library) | 32 |
| Eval and answer-key tests | 47 |
| **Total** | **543 passing**, 0 failing |

Plus the scorer's own tests (`node --test eval/benchmark/score.test.mjs eval/hard/*.test.mjs`) and the database tests, which run real Postgres with our row-level security.

## Who wrote them

| | Hand-written `[manual]` | Target |
|---|---|---|
| Ausdin | 6 | ≥ 5 ✅ |
| Katie | 2 | ≥ 5 |
| Sean | 5 | ≥ 5 ✅ |
| **Team** | **13** | **≥ 15** |

Everything else was written by coding agents, test first, and reviewed by us. `npm run metrics` counts `[manual]` tests by git author.

## Coverage (lines)

| Area | Coverage |
|---|---|
| Overall | 90.1% |
| `lib/ai/` (the AI step and its checks) | 86.6% |
| `lib/db/` | 90.6% |
| `lib/excel/` | 97.0% |

## Mutation score (AI step)

| | Score |
|---|---|
| Alpha (Nov 5) | 73.4% (456 / 621 mutants killed) |
| Beta target | ≥ 80%; `npm run mutate` fails the run below 80 |
| Beta | _run `npm run mutate` and fill in_ |

## Accuracy (see `eval/report.md`)

| Measure | Target | Bookrunner | ChatGPT |
|---|---|---|---|
| Invented items saved without a flag | 0 | _live runs pending_ | 3 |
| Stress set, one note at a time | ≥ 40 / 42 | _pending_ | 41 / 42 |
| Scale set | ≥ 16 / 17 | _pending_ | 16 / 17 |
| False overdue on Today | 0 | _pending_ | 0 |
| Guessed bank shorthand | 0 | _pending_ | 2 |
