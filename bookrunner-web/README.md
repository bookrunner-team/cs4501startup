# bookrunner-web

The Bookrunner app (Next.js 15, React 19, TypeScript, Supabase). See the [main README](../README.md) for what it does, how to run it with `LLM_FAKE=1`, the tests and the accuracy runs.

| Folder | What's there | Owner |
|---|---|---|
| `app/`, `components/`, `lib/ui/`, `lib/demo/` | The one page, sign-in, demo | Sean |
| `lib/ai/`, `lib/llm/`, `lib/firms/`, `lib/dates.ts`, `lib/db/`, `supabase/`, `app/api/` | The AI step and its checks, the database | Ausdin |
| `lib/excel/`, `components/excel/`, `lib/privacy/`, `components/privacy/`, `eval/`, `fixtures/`, `docs/` | Excel, privacy, accuracy runs, scorecard | Katie |
| `lib/contracts.ts` | Shared data formats. All three agree before it changes. | Everyone |
