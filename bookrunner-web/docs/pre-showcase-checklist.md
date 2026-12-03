# Pre-showcase checklist

Run on the **live app**, the morning of the showcase, after the last merge. Tick each box in a
commit so the history shows when it was checked. Owner: Ausdin (QA), with Sean for anything on Vercel.

Live URL: `https://cs4501startup.vercel.app`

## Keys and money
- [ ] `ANTHROPIC_API_KEY` is set in Vercel (Production) and the Anthropic account has credits
- [ ] The Anthropic account has a monthly spending limit (console.anthropic.com → Billing → Limits)
- [ ] `OPENAI_API_KEY` is set and the OpenAI account has a spending limit (or it's left unset on purpose, so items show "not double-checked")
- [ ] No API key in the repo, in a screenshot, on the poster or in the video (`git grep -n "sk-ant\|sk-proj"` finds nothing)

## The live app does the real thing
- [ ] **Fake mode is off on live:** `LLM_FAKE` is not set to `1` in Vercel Production
- [ ] A typed note gets real suggestions: `coffee w/ Sam Park, Evercore analyst, follow up in 2 wks` → Sam Park, Evercore, Analyst, a follow-up two weeks out
- [ ] A "GS" note asks the Goldman/Guggenheim question: `chat w/ Tyler at GS M&A`
- [ ] Saving shows the person and the task in Today and Everyone
- [ ] Undo works on the latest save
- [ ] A spoken note works on a phone (microphone permission granted)

## The demo
- [ ] Sign in with the team Google account we demo with (no sample-data button any more)
- [ ] **That account is ready:** the people and notes we want to show are there, and nothing private or leftover from rehearsal
- [ ] The account's usage cap won't run out mid-demo (don't burn notes rehearsing right before)
- [ ] All four labelled SAMPLE peer tips show
- [ ] Katie's X01 Excel file imports
- [ ] Backup ready: if the AI is down, `LLM_FAKE=1` in Vercel + redeploy, and demo with the recorded note `coffee w/ Sam Park, Evercore`

## On the day
- [ ] **The QR code opens the live site on a phone** (try on iPhone and Android, on venue Wi-Fi and on cellular)
- [ ] The video loop plays offline and loops cleanly, with no keys or real names on screen
- [ ] Poster has the current architecture diagram and scorecard numbers

## Tests
- [ ] CI is green on `main`: tests, lint, name scan, fake-mode eval, mutation (≥ 80%)
- [ ] **Every end-to-end test passes against the live URL:**
      `E2E_BASE_URL=https://cs4501startup.vercel.app npx playwright test` (see `e2e/README.md` for signing in)
- [ ] **Live accuracy run done** after the last prompt change:
      `npm run eval:accuracy -- --live --runs 3`, results in `eval/results/`, numbers copied into `docs/scorecard.md`
- [ ] Name scan clean: `npm run scan:names`
