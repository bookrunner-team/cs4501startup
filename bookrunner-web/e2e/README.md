# End-to-end tests

They run against a real deployment (the live site for the pre-showcase checklist), using real
models, so each AI test uses one note from the account's usage cap.

```bash
npx playwright install chromium          # once
E2E_BASE_URL=https://<live-url> npx playwright test
```

## Signing in
The signed-in tests use **"Try with sample data"**: the shared demo account, reset to the 7
sample people each time, so no Google login or saved session is needed. The site needs
`DEMO_USER_EMAIL` and `DEMO_PASSWORD` set on Vercel; without them those tests are skipped
(with that reason).

Each AI test uses one of the demo account's 5 notes an hour: a full run uses 5.

The Excel import test is marked `fixme`: the import only shows on an empty account.
