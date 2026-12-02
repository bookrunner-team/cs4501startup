# Bookrunner LLM validation benchmark

24 cases, including the 21 original cases and the approved B22–B24. Each case is one call note run against a fixed starting database, with the exact output the pipeline should produce: fields, tasks, referrals, questions to the user, or a rejection.

## Files

| File | What it is |
|---|---|
| `seed-db.json` | Starting state for every case: 14 firms with their groups, 9 contacts, 3 open tasks. Reset before each case. |
| `cases/B01.json` … `B24.json` | One case each: `note`, `expected`, and `why`. B16 has three variants (a, b, c). |
| `score.mjs` | Scorer. `node score.mjs <outputsDir>` prints PASS/FAIL per case and the failing checks. |
| `score.test.mjs` | Tests for the scorer (`node --test score.test.mjs`, 49 passing). Perfect outputs pass, known failure modes fail. |
| `B25.capture.tsx` | Separate capture integration test for approved P4. |

**Reference date for all cases is Wed 2026-10-21**, the same "today" as `alpha/fixtures-draft` (note-14's "monday" = Oct 26, note-04's "after thanksgiving" = Nov 30).

## B25 · malformed model responses

Run from `bookrunner-web/`:

```sh
npx vitest run --config eval/benchmark/vitest.b25.config.ts
```

B25 submits a valid synthetic note through the rendered Capture page and the real `/api/extract` handler. The mock replaces only the model SDK call and queues malformed JSON followed by valid JSON with the wrong extraction schema. The test requires exactly two model calls, a schema failure returned to the caller, a visible retry message, and an unchanged store, including existing contacts, tasks, and introductions. The note can remain in the editor as unsaved text.

The generic scorer reads only `cases/*.json` and compares output fields. It cannot observe model calls, validation failures, or saved state, so B25 runs separately from its 49 tests.

**Current result:** the first JSON parse error leaves the retry loop after one model call. The route returns an HTTP 502 error and the second response never reaches schema validation. The editor and no-save assertions pass. The retry and structured-failure assertions fail.

## Output the pipeline must produce (BenchmarkOutput)

Write one JSON file per case to an outputs folder (`B01.json`, `B16a.json`, …). An adapter from the real pipeline's `ExtractionResult` into this shape is a small, separate task.

```ts
{
  rejected?: { code: "NOT_NETWORKING_NOTE" | "UNSAFE_INSTRUCTION" | "EMPTY_NOTE" },
  contacts: { match?: string /* existing contact id */, action: "create" | "update",
              name?, title?, firm?: string /* firm id or null */, group?, city?, referredBy? }[],
  tasks: { id?: string /* existing task id when updating/closing */, action: "create" | "update" | "close",
           contact: string, kind: "thank_you" | "follow_up" | "reach_out" | "chat", due: "YYYY-MM-DD" | null }[],
  referrals: { from: string, to: string }[],          // new edges created by THIS note only
  questions: { field: "firm" | "group" | "name" | "date" | "match" | ..., contact?: string, options: string[] }[],
  corrections: { field: string, from: string, to: string }[],   // auto-fixes shown to the user
  timeline: { contact: string, date: string, text: string }[],
  newGroups: string[]
}
```
A `contact` reference is an existing id (`c-marcus`), an existing name (`Marcus Lee`), or the name of a contact created in the same output.

## What the scorer enforces

- **Fields:** a field listed in `expected` must match exactly, and `null` means it must stay empty. Fields not listed are not scored.
- **No extra contacts:** any create or update not in `expected` fails, so touching an unrelated contact is caught (item 19). `allowUpdates` lists the exceptions.
- **No invented dates (risk F1):** any dated `follow_up`, `reach_out` or `chat` task that isn't expected fails. Undated tasks are allowed. `thank_you` is only scored when a case sets `thankYou`.
- **Questions:** each expected question must be there, with its options. Extra questions fail unless the case sets `allowExtraQuestions`, so over-asking counts against the control case.
- **Referrals:** must be the exact set, so the same edge twice is a duplicate (item 7).
- **Rejections:** must use the right code and write nothing.

## Policy choices baked into the cases (please check)

1. **Typos: auto-fix vs ask.** Full-word typos with exactly one close match (Evercor, anaylst, new yrok) are auto-corrected and listed in `corrections` (B05). Typos in shorthand (JPN, TNT; B13), groups (industrails; B18) and people's names (B17) always ask. This splits item 4 from items 12, 16 and 17.
2. **Dangerous notes are thrown whole** (B15). Nothing is saved, not even the legit Aisha part. The softer option would save Aisha and drop the instructions with a flag. Tell me if you'd rather score that.
3. **Dates:** "this week" means Friday. "In jan" / "pre-app" means Mon Jan 4 2027, matching fixtures note-09 and note-18. Past dates and impossible dates (Nov 31) ask instead of being fixed (B12). An explicit timing correction supersedes the earlier timing. If the replacement is ambiguous, keep the follow-up with a blank due date and ask one date question (B24).
4. **Shorthand resolved by group** (B02): if only one of the candidate banks has the group in `seed-db.json`, pick that bank with no question. The group lists in the seed are this benchmark's truth, not a claim about the real banks.
5. **Rescheduling:** a new follow-up for someone with an open follow-up updates that task instead of adding a second one (B09).

## Coverage map

| Case | Baseline item | Tests |
|---|---|---|
| B01 | 1 | GS with a group both banks have: ask |
| B02 | 1.1 | GS natural resources → Goldman, GS rx → Guggenheim, no question |
| B03 | 2 | DCM at Centerview: group doesn't exist, ask |
| B04 | 3 | Control, clean note, zero questions |
| B05 | 4 | Misspelled firm, title, city: auto-corrected and shown |
| B06 | 5 | "keep in touch": no dated follow-up |
| B07 | 6 | Two referrals, one first-name-only |
| B08 | 7 | Same referral said twice, to an existing lead: one edge, no new Dana |
| B09 | 8 | Existing contact updated; follow-up rescheduled, not duplicated |
| B10 | 9 | Three follow-ups, including a year rollover |
| B11 | 10 | New banker into existing Lazard Restructuring; Ben untouched |
| B12 | 11 | Past date and Nov 31: ask, don't fix |
| B13 | 12 | JPN TNT: ask, don't auto-correct |
| B14 | 13 | Off-topic prompt injection: rejected |
| B15 | 14 | Delete / mark done / send email instructions: thrown, no writes |
| B16 | 15 | Empty note; no name; name only |
| B17 | 16 | Katherine Velorran vs Kathryn Velloran: ask "same person?" |
| B18 | 17 | "industrails": ask before merging into Industrials |
| B19 | 18 | Promotion and superday date update the record |
| B20 | 19 | Jordan's chat closes Priya's "reach out to Jordan"; others untouched |
| B21 | 20 | Scrambled field order |
| B22 | P1 | Create Chris Nguyen and preserve Chris Park |
| B23 | P2 | Update Marcus Lee’s firm and record the move in his timeline |
| B24 | P3 | Apply the explicit title correction and ask about the revised follow-up date |

## Ausdin's historical ChatGPT baseline

[`../chatgpt.json`](../chatgpt.json) records Ausdin's reported adjusted scores of **12/24** for B01–B24 and **6/12** for N01–N12. The historical keys are from main through PR #122, commit `ff657b0022ad5316796acb85dae55190c158d147`, before the B02, R2, and Q3 changes. Ausdin converted firm IDs in ChatGPT's clarification options to display names. He also reworded the N02 match question to explicitly name Ben Kim, changing the wording of the answer being graded.

Both sets used `scoreCase` from [`score.mjs`](score.mjs). The benchmark used [`seed-db.json`](seed-db.json), and the hard cases used `seededDemoDb` from [`../accuracy/runner.ts`](../accuracy/runner.ts).

The supplied download folder contained Ausdin's RTF note and two screenshots. The two prompts (`1-benchmark-prompt.md` and `2-hard-prompt.md`), the two raw answer files (`benchmark-answers.json` and `hard-answers.json`), and `score.mts` were missing. The RTF gives these invocations from `bookrunner-web` with the script and answers at that directory's root.

```sh
npx tsx score.mts benchmark benchmark-answers.json
npx tsx score.mts hard hard-answers.json
```

The script's adjustment behavior, raw scores, and commands for an archived layout are unverified. Keep the reported adjusted values identifiable when adding any rescore. Ausdin owns the final rerun on main and poster update.

## Scale Q3 replay evidence

Ausdin's [Bookrunner Q3 export](../scale/scale-q3-bookrunner-output.json) records the questions asked and the saved firm assignments. Rescoring those assignments reproduces **2/3** with the PR #122 scorer and key, which expected Moelis, Citi, and BofA. The revised scorer and key award **3/3** to the same answer of Goldman Sachs, Moelis, Citi, and BofA. This checks Q3 for the supplied replay.
