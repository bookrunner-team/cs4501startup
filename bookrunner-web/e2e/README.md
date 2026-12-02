# End-to-end tests

They run against a real deployment (the live site for the pre-showcase checklist), using real
models, so each AI test uses one note from the account's usage cap.

```bash
npx playwright install chromium          # once
E2E_BASE_URL=https://<live-url> npx playwright test
```

## Signing in
The sign-in page offers Google only: we demo with our own accounts, so the "Try with sample
data" button is gone. Google sign-in can't be automated, so the signed-in tests skip (with
that reason) and the main flow is checked by hand with a team account (see the pre-showcase
checklist). The public tests (site up, Google sign-in offered, no secret in the browser) still run.

The Excel import test is marked `fixme`: the import only shows on an empty account.
