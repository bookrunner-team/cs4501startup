# Poster text

Layout: name and tagline across the top; three columns below. Left: how to use it and the moat. Middle: architecture and AI tools (Ausdin's diagram). Right: scorecard and the Bookrunner vs ChatGPT chart (from `eval/report.md`). QR codes bottom right.

## Header

**Bookrunner**
Your networking notes, turned into follow-ups you can trust.

Sean Curran (app, sign-in, hosting) · Ausdin Rahman (AI checks, database, architecture) · Katie Hutchinson (Excel, accuracy testing, privacy)

## How to use it

1. **Sign in with Google**, or try the demo account.
2. **Type what happened** after a call: "coffee w/ Ben Kim, Centerview M&A, ping him after Thanksgiving."
3. **Check the suggestions.** Each one highlights its words in your note. Answer up to 3 quick questions, then Save.
4. **Open Today** to see who's overdue and who's due now.
5. **Drop in your Excel tracker** to bring everyone in at once.

## Why it gets better with more students

- Anonymous tips from other students, such as "most got into Lazard RX through an introduction", shown only once 5 or more students contribute.
- Every saved note teaches the firm and group list what students actually write ("Evr", "CNR", "rx").
- Your data stays yours: row-level security, "Delete my data", and no real names in our test data.

## Built with

Next.js, React, TypeScript, Supabase (Postgres with row-level security), Vercel, the Claude API. Coding agents wrote most of the code test-first; we wrote the answer keys and the `[manual]` tests by hand.

## Scorecard

Copy from `docs/scorecard.md` after the final `npm run metrics` and `npm run mutate`.

## Chart

One bar chart from `eval/report.md`: invented items, wrong dates, missed duplicates, guessed shorthand, stress and scale scores, Bookrunner (3-run range) next to ChatGPT.

## QR codes

- Live app: _Vercel URL_
- Repo: https://github.com/bookrunner-team/cs4501startup
- Feedback form: _Microsoft Forms link_
