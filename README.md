# Bookrunner

Bookrunner helps students organize investment banking networking and recruiting. Paste a coffee-chat note, review suggested contacts, introductions, and follow-ups, then choose what to save. Suggestions point back to the note, and ambiguous names, firms, or dates can trigger a clarification question.

- **Capture** turns notes into reviewable updates and can draft a thank-you email.
- **Board and Today** organize contacts by firm and recruiting stage and show which follow-ups are due.
- **Excel** brings an existing workbook or CSV into the board through a review step. The export library creates a workbook with People, Tasks, and Introductions sheets.
- **Peer tips** use opt-in contributions and show aggregate tips once at least five students contribute.

## Run locally

Use Node.js 20 and npm, matching CI. Run npm commands from `bookrunner-web/`.

```sh
git clone https://github.com/bookrunner-team/cs4501startup.git
cd cs4501startup/bookrunner-web
npm ci
LLM_FAKE=1 npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Fake mode uses fixture responses or recorded replies, depending on the route, and needs no Anthropic or OpenAI API key. The signed-in app uses Google sign-in through Supabase. See the [app README](bookrunner-web/README.md) for sign-in configuration, the local smoke check, test commands, and recorded evaluations.

## How it works

Next.js, React, and TypeScript power the UI and API routes. The capture pipeline uses Claude for structured suggestions, then code checks the response schema, source words, firm matches, and dates. The review step lets the student choose which changes to save. The signed-in flow uses the shared database interface, while the standalone board and Capture routes use a React store with sample data.

## Checks

From `bookrunner-web/`:

```sh
LLM_FAKE=1 npm test
npm run typecheck
npm run lint
```

See the [app README](bookrunner-web/README.md#tests-and-evaluation) for focused tests, coverage, mutation testing, and eval commands.

## Team

| Teammate | Responsibilities |
|---|---|
| Katie | Excel import and export, privacy components and scanner, eval datasets, metrics, and showcase materials |
| Ausdin | AI pipeline, database adapter, Supabase infrastructure, CI, and mutation-score improvements |
| Sean | App UI and placement, sign-in and hosting, accuracy comparison runs, and two-user isolation verification |

Changes to `bookrunner-web/lib/contracts.ts` require team agreement.
