# Bookrunner web app

This directory contains the Next.js application, tests, and evaluation datasets. See the [root README](../README.md) for the product overview and team roles.

## Local development

Use Node.js 20 and npm. Run the commands below from `bookrunner-web/`.

```sh
npm ci
LLM_FAKE=1 npm run dev
```

Open [http://localhost:3000](http://localhost:3000). With `LLM_FAKE=1`, the extraction and AI routes use fixture responses or recorded replies without model API keys. A recorded route may have no reply for a new note.

The board branch's standalone Capture page was smoke-tested at `/capture` with neither model nor Supabase keys set. On team main, the home page routes signed-out visitors to Google sign-in. To use that flow, set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in `bookrunner-web/.env.local` for a project configured for Google sign-in, then restart the server. You can keep `LLM_FAKE=1` while testing signed-in flows. For live model calls, configure `ANTHROPIC_API_KEY` on the server and omit `LLM_FAKE=1`. The optional OpenAI second opinion uses `OPENAI_API_KEY`. Keep local environment files and credentials out of Git.

For a production-mode check:

```sh
npm run build
LLM_FAKE=1 npm run start
```

## Tests and evaluation

```sh
LLM_FAKE=1 npm test
LLM_FAKE=1 npm test -- app/board/page.test.tsx
npm run typecheck
npm run lint
LLM_FAKE=1 npm run coverage
LLM_FAKE=1 npm run mutate
npm run metrics
```

Vitest runs unit and component tests. Coverage reports go to `coverage/`. If this Mac checkout has an x64 esbuild installation, run npm under Rosetta, for example:

```sh
LLM_FAKE=1 arch -x86_64 npm test -- app/board/page.test.tsx
```

Run the dataset checks, scorer tests, and recorded accuracy report:

```sh
LLM_FAKE=1 npm test -- eval/accuracy/accuracy.test.ts
node --test eval/benchmark/score.test.mjs eval/hard/*.test.mjs
npm run eval:accuracy
npm run eval:report
```

`npm run eval:accuracy` defaults to recorded mode and needs no model API keys. It writes replay results under `eval/results/`. Replay coverage depends on the available recordings. The live comparison uses `npm run eval:accuracy -- --live --runs 3` and requires an Anthropic API key. The legacy `npm run eval` also calls Claude and requires a key.

## Project layout

| Path | Contents |
|---|---|
| `app/`, `components/` | Capture, board, Today, sign-in, and API routes |
| `lib/ai/`, `lib/llm/`, `lib/pipeline/`, `lib/firms/` | Model integration, grounding, retries, and firm resolution |
| `lib/db/`, `lib/fakes/` | Database interface and test stand-ins |
| `lib/excel/`, `components/excel/`, `fixtures/excel/` | Excel import, export, and workbook fixtures |
| `eval/`, `scripts/`, `docs/` | Evaluation data and runners, metrics, privacy scanner, and showcase materials |
