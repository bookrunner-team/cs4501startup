# Bookrunner

**Type what happened on a networking call. Bookrunner turns it into people, follow-ups and introductions, checks the AI's work against your own words, and asks before it guesses.**

Built for students recruiting for investment banking, who keep their networking in a spreadsheet that goes stale within weeks (6 of 8 spreadsheet users in our survey).

## What it does

1. **Capture.** Type or say a note ("coffee w/ Ben Kim, Centerview M&A. ping him after Thanksgiving"), or log a call in three taps.
2. **Review before saving.** Each suggestion shows the words it came from. Up to 3 quick questions ("Did GS mean Goldman Sachs?", "Monday, Nov 30?"). Nothing is saved until you tap Save, and Undo is always there.
3. **Today.** What's overdue and due today, with finished tasks closed by later notes.
4. **Everyone.** One table of people, with "via" tags for who introduced whom and the full chain in the side panel.
5. **Bring your tracker.** Drop an Excel or CSV file, check the preview, and import. Download everything as Excel at any time.

## How the AI step is checked

The model never writes to the database. Every value it suggests carries the exact words from the note that back it, and code checks those words are really there. Dates are worked out in code from the phrase ("after Thanksgiving" → Mon Nov 30), never by the model. Firm shorthand that could mean two banks ("GS") becomes a question. Notes that try to give the app instructions are rejected whole.

## Run it (no API key needed)

```bash
cd bookrunner-web
npm ci
LLM_FAKE=1 npm run dev        # replays recorded AI answers; open http://localhost:3000
```

Fake mode only knows the notes in `lib/ai/recorded/`. The live AI key is used only on the deployed app.

## Tests

```bash
npm test                      # unit, component, database and eval tests
npm run typecheck
npm run coverage
npm run metrics               # test counts, [manual] tests by person, coverage
npm run mutate                # Stryker mutation testing on the AI step (fails under 80%)
```

The database tests run real Postgres with our Supabase migrations and row-level security, in Node (PGlite), so no Docker is needed.

## Accuracy runs

```bash
npm run eval:accuracy                       # replays recordings (free; only recorded notes run)
npm run eval:accuracy -- --live --runs 3    # the real model, 3 runs (needs the API key)
npm run eval:report                         # writes eval/report.md: Bookrunner vs ChatGPT
```

Data sets live in `eval/`: the benchmark (B01–B24), hard cases (N01–N12), the 30-note stress set and the 10-note scale set, each fed one note at a time with default answers, the way a hurried student would. See `eval/report.md` for the latest numbers.

## Who built what

| | |
|---|---|
| **Sean Curran** | The one page: capture, review step, Today, Everyone, side panel, phone layout, Google sign-in, hosting, demo account |
| **Ausdin Rahman** | The AI step and its checks, dates, firm and name matching, the database with row-level security, fake mode, architecture |
| **Katie Hutchinson** | Excel import and export, test data and answer keys, accuracy runs, privacy (delete my data, name scan, two-user test), import boundaries, scorecard and poster |

All names in this repo's test data are invented.
